// Коннекторы импорта турниров, составов и рассадок: Shiffer.info API, MafiaUniverse (URL + закрытый HTML/текст GamesList), Таблицы
const { stripEmojiAndNoise } = require('./nickMatcher');

function decodeHtmlEntities(str) {
  if (!str) return '';
  return String(str)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'shiffer.info',
  'www.shiffer.info',
  'app.shiffer.info',
  'mafiauniverse.org',
  'www.mafiauniverse.org'
]);
const MAX_EXTERNAL_BYTES = 4 * 1024 * 1024;

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const parsedUrl = new URL(url);
  if (parsedUrl.protocol !== 'https:' || !ALLOWED_EXTERNAL_HOSTS.has(parsedUrl.hostname.toLowerCase())) {
    throw new Error('Запрещённый внешний хост импорта');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(parsedUrl.toString(), {
      ...options,
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'MafLegend-Connector/2.0',
        'Accept': 'application/json, text/html;q=0.9, */*;q=0.8',
        ...(options.headers || {})
      }
    });
    if (!resp.ok) {
      throw new Error(`Внешний сервер вернул HTTP ${resp.status}`);
    }
    const finalHost = new URL(resp.url || parsedUrl.toString()).hostname.toLowerCase();
    if (!ALLOWED_EXTERNAL_HOSTS.has(finalHost)) {
      throw new Error('Внешний редирект на неразрешённый хост отклонён');
    }
    const cl = parseInt(resp.headers.get('content-length') || '0', 10);
    if (cl > MAX_EXTERNAL_BYTES) {
      throw new Error('Ответ внешнего сервера превышает допустимый лимит (4 МБ)');
    }
    return resp;
  } finally {
    clearTimeout(timer);
  }
}

function detectSource(input) {
  const s = String(input || '').trim();

  // Если вставлен HTML-исходник закрытой страницы MafiaUniverse GamesList
  if (s.includes('box_game_res') || (s.includes('MafiaUniverse') && s.includes('/Games/Details/'))) {
    return { type: 'mafiauniverse_html', raw: s };
  }

  // Если вставлена только ссылка или короткий идентификатор (одна строка без переносов)
  if (!/[\r\n]/.test(s)) {
    const shortShiffer = s.match(/^shiffer:(\d+)$/i);
    if (shortShiffer) return { type: 'shiffer', id: shortShiffer[1] };
    const shortMu = s.match(/^mu:(\d+)$/i);
    if (shortMu) return { type: 'mafiauniverse', id: shortMu[1] };

    if (/^https?:\/\//i.test(s)) {
      try {
        const u = new URL(s);
        const host = u.hostname.toLowerCase();
        const fullHref = u.pathname + u.hash;
        if (host === 'shiffer.info' || host === 'www.shiffer.info' || host === 'app.shiffer.info') {
          const m = fullHref.match(/(?:#\/Turnir\/|\/api\/club\/)(\d+)/i);
          if (m) return { type: 'shiffer', id: m[1] };
        }
        if (host === 'mafiauniverse.org' || host === 'www.mafiauniverse.org') {
          const m = u.pathname.match(/^\/Tournaments?\/(?:Details\/|Players\/|Results\/|GamesList\/)?(\d+)/i);
          if (m) return { type: 'mafiauniverse', id: m[1] };
        }
      } catch (_) {}
    }
  }

  return { type: 'text', raw: s };
}

/**
 * 1. Полный API-импорт из Shiffer.info
 */
async function importFromShiffer(clubId) {
  const [metaResp, gamesResp] = await Promise.all([
    fetchWithTimeout(`https://shiffer.info/api/club/${encodeURIComponent(clubId)}/show`),
    fetchWithTimeout(`https://shiffer.info/api/tgame?club=${encodeURIComponent(clubId)}&game_number=&table_number=`)
  ]);

  const meta = await metaResp.json();
  const gamesRaw = await gamesResp.json();
  if (!meta || !meta.id) {
    throw new Error(`Турнир Shiffer #${clubId} не найден`);
  }

  const typeName = String(meta.TypescoreName || meta?.typescore?.name || '').toLowerCase();
  const scoringSystem = (typeName.includes('мсл') || typeName.includes('msl') || typeName.includes('левш')) ? 'msl' : 'bmf';

  const playersMap = new Map();
  const games = [];
  let maxTable = 1;
  let maxGameNum = Number(meta.games) || 1;

  if (Array.isArray(gamesRaw)) {
    for (const g of gamesRaw) {
      const tableNum = Math.max(1, parseInt(g.table, 10) || 1);
      const gameNum = Math.max(1, parseInt(g.number, 10) || 1);
      if (tableNum > maxTable) maxTable = tableNum;
      if (gameNum > maxGameNum) maxGameNum = gameNum;

      const seats = [];
      if (Array.isArray(g.gameplayer)) {
        for (const gp of g.gameplayer) {
          const rawNick = stripEmojiAndNoise(gp.PlayerName || '');
          if (!rawNick) continue;
          const extKey = gp.player_id ? `shiffer_${gp.player_id}` : `nick_${rawNick.toLowerCase()}`;
          if (!playersMap.has(extKey)) {
            playersMap.set(extKey, {
              external_key: extKey,
              nickname: rawNick,
              remote_photo_url: null,
              team_name: null
            });
          }
          const pos = parseInt(gp.boxNumber, 10);
          if (pos >= 1 && pos <= 10) {
            seats.push({ position: pos, external_key: extKey, nickname: rawNick });
          }
        }
      }
      if (seats.length > 0) {
        seats.sort((a, b) => a.position - b.position);
        games.push({ game_number: gameNum, table_number: tableNum, seats });
      }
    }
  }

  const seriesPrefix = meta.TurnirseriesName ? `${meta.TurnirseriesName} — ` : '';
  const fullTitle = meta.name && meta.TurnirseriesName && !String(meta.name).includes(meta.TurnirseriesName)
    ? `${seriesPrefix}${meta.name}`
    : (meta.name || `Турнир Shiffer #${clubId}`);

  return {
    source: 'shiffer',
    external_id: String(clubId),
    notice: null,
    tournament: {
      name: fullTitle,
      scoring_system: scoringSystem,
      total_games: maxGameNum,
      total_tables: maxTable
    },
    players: Array.from(playersMap.values()),
    seating_games: games
  };
}

/**
 * Вспомогательная загрузка публичных аватарок и команд с /Tournaments/Players/:id на MafiaUniverse
 */
async function fetchMafiaUniversePublicRoster(tournId) {
  const [infoResp, playersResp] = await Promise.all([
    fetchWithTimeout(`https://mafiauniverse.org/Tournament/${encodeURIComponent(tournId)}`).catch(() => null),
    fetchWithTimeout(`https://mafiauniverse.org/Tournaments/Players/${encodeURIComponent(tournId)}`)
  ]);

  const infoHtml = infoResp ? await infoResp.text() : '';
  const playersHtml = await playersResp.text();

  let title = '';
  const h4Match = playersHtml.match(/<h4[^>]*>\s*Участники\s+([^<]+)<\/h4>/i);
  if (h4Match) title = decodeHtmlEntities(h4Match[1]);
  if (!title && infoHtml) {
    const tMatch = infoHtml.match(/<title>([^<]+)-\s*MafiaUniverse<\/title>/i);
    if (tMatch) title = decodeHtmlEntities(tMatch[1]);
  }

  const rosterByCleanNick = new Map();
  const playersList = [];
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch;
  while ((rowMatch = rowRegex.exec(playersHtml)) !== null) {
    const rowHtml = rowMatch[1];
    const linkMatch = rowHtml.match(/href="\/Player\/(\d+)"[^>]*>\s*(?:<b>)?([\s\S]*?)(?:<\/b>)?\s*<\/a>/i);
    if (!linkMatch) continue;

    const muPlayerId = linkMatch[1];
    const rawNick = stripEmojiAndNoise(decodeHtmlEntities(linkMatch[2].replace(/<[^>]+>/g, '')));
    if (!rawNick) continue;

    let remotePhoto = null;
    const imgMatch = rowHtml.match(/src="(\/Images\/GetImage\?imageId=(\d+)[^"]*)"/i);
    if (imgMatch && imgMatch[2] !== '0') {
      remotePhoto = 'https://mafiauniverse.org' + decodeHtmlEntities(imgMatch[1]).replace(/resizeWith=\d+/i, 'resizeWith=400');
    }

    let teamName = null;
    const tds = Array.from(rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map(m => m[1]);
    if (tds.length >= 6) {
      const candidateTeam = decodeHtmlEntities(tds[2].replace(/<[^>]+>/g, '')).trim();
      if (candidateTeam && !/^\d{2}-\d{2}-\d{4}/.test(candidateTeam)) {
        teamName = candidateTeam;
      }
    }

    const item = {
      external_key: `mu_${muPlayerId}`,
      nickname: rawNick,
      remote_photo_url: remotePhoto,
      team_name: teamName
    };
    if (!rosterByCleanNick.has(rawNick.toLowerCase())) {
      rosterByCleanNick.set(rawNick.toLowerCase(), item);
      playersList.push(item);
    }
  }
  return { title, playersList, rosterByCleanNick };
}

/**
 * 2А. Импорт по публичной ссылке MafiaUniverse (/Tournament/12337)
 */
async function importFromMafiaUniverse(tournId) {
  const { title, playersList } = await fetchMafiaUniversePublicRoster(tournId);
  if (playersList.length === 0) {
    throw new Error('Не удалось найти список участников на странице MafiaUniverse (проверьте номер турнира)');
  }

  const finalTitle = title || `Турнир MafiaUniverse #${tournId}`;
  const inferredTables = Math.max(1, Math.floor(playersList.length / 10));
  return {
    source: 'mafiauniverse',
    external_id: String(tournId),
    notice: 'MafiaUniverse закрывает вкладку «Игры» капчей. Чтобы подтянуть рассадку всех туров и столов, откройте вкладку «Игры» в браузере, выделите всё (Ctrl+A -> Ctrl+C) или загрузите сохранённый HTML-файл страницы игр прямо в это окно.',
    tournament: {
      name: finalTitle,
      scoring_system: finalTitle.toLowerCase().includes('мсл') ? 'msl' : 'bmf',
      total_games: 10,
      total_tables: inferredTables
    },
    players: playersList,
    seating_games: []
  };
}

/**
 * 2Б. Полный парсер закрытой HTML-страницы «Игры» MafiaUniverse (.box_game_res -> все туры, все столы, все слоты 1..10)
 * Также автоматически дотягивает аватарки и команды с публичной страницы /Tournaments/Players/:id, если в HTML найден TournamentId!
 */
async function importFromMafiaUniverseGamesHtml(rawHtml) {
  const idMatch = rawHtml.match(/name="TournamentId"\s+value="(\d+)"/i)
    || rawHtml.match(/\/Tournaments\/(?:GamesList|Players|Results)\/(\d+)/i);
  const tournId = idMatch ? idMatch[1] : null;

  let publicRoster = { title: '', playersList: [], rosterByCleanNick: new Map() };
  if (tournId) {
    try {
      publicRoster = await fetchMafiaUniversePublicRoster(tournId);
    } catch (_) {}
  }

  let title = publicRoster.title;
  if (!title) {
    const h4Match = rawHtml.match(/<h4[^>]*>([\s\S]*?)<\/h4>/i);
    if (h4Match) {
      title = decodeHtmlEntities(h4Match[1].replace(/<[^>]+>/g, ''))
        .replace(/^Результаты\s+игр\s+/i, '')
        .trim();
    }
  }
  if (!title) title = tournId ? `Турнир MafiaUniverse #${tournId}` : 'Турнир MafiaUniverse';

  const playersMap = new Map(); // extKey -> player
  // Сначала закладываем публичный ростер (с аватарками и командами), если он загрузился
  for (const rp of publicRoster.playersList) {
    playersMap.set(rp.external_key, rp);
  }

  const seatingGames = [];
  let maxGame = 1;
  let maxTable = 1;

  // Разбиваем по карточкам игр .box_game_res
  const blocks = rawHtml.split(/<div\s+class="[^"]*\bbox_game_res\b[^"]*"/i).slice(1);
  for (const block of blocks) {
    const linkMatch = block.match(/href="\/Games\/Details\/[^"]+"[^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    const headerText = decodeHtmlEntities(linkMatch[1].replace(/<[^>]+>/g, ''));

    const gMatch = headerText.match(/(?:(?:тур|игра|раунд|game|round)\s*[№#]?\s*(\d+)|\b(\d+)(?:-?й)?\s+(?:тур|раунд|игра)\b)/i);
    const tMatch = headerText.match(/(?:(?:стол|table)\s*[№#]?\s*(\d+)|\b(\d+)\s+стол\b)/i);
    const gameNum = gMatch ? parseInt(gMatch[1] || gMatch[2], 10) : (seatingGames.length + 1);
    const tableNum = tMatch ? parseInt(tMatch[1] || tMatch[2], 10) : 1;
    if (gameNum > maxGame) maxGame = gameNum;
    if (tableNum > maxTable) maxTable = tableNum;

    const tbodyMatch = block.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
    if (!tbodyMatch) continue;

    const seats = [];
    const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let trMatch;
    while ((trMatch = trRegex.exec(tbodyMatch[1])) !== null) {
      const tds = Array.from(trMatch[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map(m => m[1]);
      if (tds.length < 2) continue;
      const pos = parseInt(tds[0].replace(/<[^>]+>/g, '').trim(), 10);
      const rawNick = stripEmojiAndNoise(decodeHtmlEntities(tds[1].replace(/<[^>]+>/g, '')));
      if (!(pos >= 1 && pos <= 10) || !rawNick) continue;

      const rosterHit = publicRoster.rosterByCleanNick.get(rawNick.toLowerCase());
      const extKey = rosterHit ? rosterHit.external_key : `nick_${rawNick.toLowerCase()}`;
      if (!playersMap.has(extKey)) {
        playersMap.set(extKey, {
          external_key: extKey,
          nickname: rawNick,
          remote_photo_url: null,
          team_name: null
        });
      }
      seats.push({ position: pos, external_key: extKey, nickname: rawNick });
    }

    if (seats.length > 0) {
      seats.sort((a, b) => a.position - b.position);
      seatingGames.push({ game_number: gameNum, table_number: tableNum, seats });
    }
  }

  if (seatingGames.length === 0) {
    throw new Error('В HTML-файле не найдено ни одной карточки игры MafiaUniverse');
  }

  return {
    source: 'mafiauniverse',
    external_id: tournId,
    notice: null,
    tournament: {
      name: title,
      scoring_system: title.toLowerCase().includes('мсл') ? 'msl' : 'bmf',
      total_games: maxGame,
      total_tables: maxTable
    },
    players: Array.from(playersMap.values()),
    seating_games: seatingGames
  };
}

/**
 * 3. Умный парсер текста (Ctrl+A -> Ctrl+C со страницы MafiaUniverse ИЛИ таблица Excel/Telegram)
 */
function parsePastedText(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    throw new Error('Вставьте ссылку на турнир, HTML страницы игр или список рассадки');
  }

  const flatPlayersMap = new Map();
  const seatedPlayersMap = new Map();
  const gamesMap = new Map();
  let detectedTitle = '';
  let curGame = null;
  let curTable = 1;
  let maxGame = 0;
  let maxTable = 1;

  const STOP_LINES = /^(?:mafiauniverse|игроки|клубы|турниры|серии\/лиги|рейтинги|федерации|магазин|результаты игр|турнирные таблицы|игры|общая информация|участники|без группировки по турам|поиск игрока|сменить тему|переключить тему|профиль игрока|мой клуб|мои заказы|выход|войти|регистрация|оферта|политика конфиденциальности|договор оферты|пользовательское соглашение|контакты|назад|закрыть|× закрыть|финал|отбор|подтвержден|игрок|команда|слот|место|роли|баллы|доп|штраф|сумма)$/i;
  const JUNK_CONTAINS_RX = /(?:^ип\s+[а-яёa-z]|^инн\s*:|^огрнип|^огрн|^унп\s*:|@mafiauniverse|https?:\/\/|оставаясь на сайте|использованием cookies|без них ничего не работает|подпиской mu\+|трансляции по столам|статистика побед|даты проведения|стоимость участия|система оценки|адрес проведения|количество игроков|адрес в соц)/i;
  const ROLE_HEADER_SKIP_NEXT = /^(?:клуб организатор|организатор турнира|главный судья|главный судья турнира|судья стола|ведущий)$/i;
  const headerGameRx = /(?:(?:игра|тур|раунд|game|round)\s*[№#]?\s*(\d+)|\b(\d+)(?:-?й)?\s+(?:тур|раунд|игра)\b)/i;
  const headerTableRx = /(?:(?:стол|table)\s*[№#]?\s*(\d+)|\b(\d+)\s+стол\b)/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/^[×x]\s+/i, '').trim();
    if (!line || STOP_LINES.test(line)) continue;
    if (JUNK_CONTAINS_RX.test(line)) continue;
    if (/^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/i.test(line)) continue;
    if (ROLE_HEADER_SKIP_NEXT.test(line)) { i += 1; continue; }
    if (/^©\s*\d{4}/i.test(line)) continue;
    if (/^\d{2}[.-]\d{2}[.-]\d{4}(?:\s+\d{2}:\d{2})?$/.test(line)) continue;

    const titleMatch = line.match(/^(?:результаты\s+игр|участники)\s+(.+)$/i);
    if (titleMatch && !detectedTitle) {
      detectedTitle = stripEmojiAndNoise(titleMatch[1]);
      continue;
    }

    const gMatch = line.match(headerGameRx);
    const tMatch = line.match(headerTableRx);

    // Заголовок вида "Тур 1 стол 1", "1 тур", "Игра #2 Стол 3"
    if ((gMatch || tMatch) && line.length < 64 && !/^\d+[.)\t]\s*\S+/.test(line)) {
      const gNum = gMatch ? parseInt(gMatch[1] || gMatch[2], 10) : null;
      const tNum = tMatch ? parseInt(tMatch[1] || tMatch[2], 10) : null;
      if (gNum) curGame = gNum;
      else if (tNum && curGame === null) curGame = 1;
      if (tNum) curTable = tNum;
      if (curGame > maxGame) maxGame = curGame;
      if (curTable > maxTable) maxTable = curTable;
      continue;
    }

    // Вариант А: в одной строке "1\tИнтерактив Минск\t1,9" или "1. Бендер"
    const slotMatch = line.match(/^(\d{1,2})(?:[.):\-]|\s+|\t)\s*(.+)$/);
    if (curGame !== null && slotMatch) {
      const pos = parseInt(slotMatch[1], 10);
      let candidate = slotMatch[2].split(/\t|\s{2,}/)[0];
      // Убираем хвостовой балл, если скопировалось через пробел (напр. "Интерактив Минск 1,9")
      candidate = candidate.replace(/\s+-?\d+(?:[.,]\d+)?\s*$/, '');
      const nick = stripEmojiAndNoise(candidate);
      if (pos >= 1 && pos <= 10 && nick && !/^-?\d+(?:[.,]\d+)?$/.test(nick)) {
        const extKey = `nick_${nick.toLowerCase()}`;
        if (!seatedPlayersMap.has(extKey)) {
          seatedPlayersMap.set(extKey, { external_key: extKey, nickname: nick, remote_photo_url: null, team_name: null });
        }
        const gk = `${curGame}|${curTable}`;
        if (!gamesMap.has(gk)) gamesMap.set(gk, new Map());
        gamesMap.get(gk).set(pos, { position: pos, external_key: extKey, nickname: nick });
        continue;
      }
    }

    // Вариант Б: при Ctrl+A номер слота "1..10" стоит на отдельной строке, а ник — на следующей
    if (curGame !== null && /^(?:[1-9]|10)$/.test(line) && i + 1 < lines.length) {
      const pos = parseInt(line, 10);
      const nextLine = stripEmojiAndNoise(lines[i + 1].split(/\t|\s{2,}/)[0].replace(/\s+-?\d+(?:[.,]\d+)?\s*$/, ''));
      if (nextLine && !STOP_LINES.test(nextLine) && !headerGameRx.test(nextLine) && !/^-?\d+(?:[.,]\d+)?$/.test(nextLine)) {
        const gk = `${curGame}|${curTable}`;
        if (!gamesMap.has(gk)) gamesMap.set(gk, new Map());
        if (!gamesMap.get(gk).has(pos)) {
          const extKey = `nick_${nextLine.toLowerCase()}`;
          if (!seatedPlayersMap.has(extKey)) {
            seatedPlayersMap.set(extKey, { external_key: extKey, nickname: nextLine, remote_photo_url: null, team_name: null });
          }
          gamesMap.get(gk).set(pos, { position: pos, external_key: extKey, nickname: nextLine });
          i += 1;
          continue;
        }
      }
    }

    // Обычный плоский список игроков (используется ТОЛЬКО если в тексте вообще нет блоков игр/рассадки)
    if (curGame === null && !/^\d+$/.test(line)) {
      const cleanedLine = slotMatch ? slotMatch[2] : line;
      const nickOnly = stripEmojiAndNoise(cleanedLine.split(/\t|;|\s{2,}/)[0]);
      if (nickOnly && nickOnly.length >= 2 && nickOnly.length <= 45 && !/^\d+$/.test(nickOnly)) {
        const extKey = `nick_${nickOnly.toLowerCase()}`;
        if (!flatPlayersMap.has(extKey)) {
          flatPlayersMap.set(extKey, { external_key: extKey, nickname: nickOnly, remote_photo_url: null, team_name: null });
        }
      }
    }
  }

  const seatingGames = [];
  for (const [gk, seatMap] of gamesMap.entries()) {
    const [gStr, tStr] = gk.split('|');
    const seats = Array.from(seatMap.values()).sort((a, b) => a.position - b.position);
    if (seats.length > 0) {
      seatingGames.push({
        game_number: parseInt(gStr, 10),
        table_number: parseInt(tStr, 10),
        seats
      });
    }
  }

  const finalPlayers = seatingGames.length > 0
    ? Array.from(seatedPlayersMap.values())
    : Array.from(flatPlayersMap.values());
  const finalTitle = detectedTitle || 'Импортированный турнир';

  return {
    source: 'text',
    external_id: null,
    notice: null,
    tournament: {
      name: finalTitle,
      scoring_system: finalTitle.toLowerCase().includes('мсл') ? 'msl' : 'bmf',
      total_games: Math.max(1, maxGame || 5),
      total_tables: Math.max(1, maxTable || Math.floor(finalPlayers.length / 10) || 1)
    },
    players: finalPlayers,
    seating_games: seatingGames
  };
}

async function parseExternalTournamentInput(input) {
  const detected = detectSource(input);
  if (detected.type === 'shiffer') return importFromShiffer(detected.id);
  if (detected.type === 'mafiauniverse') return importFromMafiaUniverse(detected.id);
  if (detected.type === 'mafiauniverse_html') return importFromMafiaUniverseGamesHtml(detected.raw);
  return parsePastedText(detected.raw);
}

module.exports = {
  detectSource,
  parseExternalTournamentInput
};
