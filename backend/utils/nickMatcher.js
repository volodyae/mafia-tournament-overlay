// Фонетический, морфологический и раскладочный (RU QWERTY <-> EN ЙЦУКЕН) сопоставитель ников

const EN_KEYS = "\x60qwertyuiop[]asdfghjkl;'zxcvbnm,./~QWERTYUIOP{}ASDFGHJKL:\"ZXCVBNM<>?";
const RU_KEYS = "ёйцукенгшщзхъфывапролджэячсмитьбю.ЁЙЦУКЕНГШЩЗХЪФЫВАПРОЛДЖЭЯЧСМИТЬБЮ,";

const EN_TO_RU_LAYOUT = new Map();
const RU_TO_EN_LAYOUT = new Map();
for (let i = 0; i < EN_KEYS.length; i++) {
  EN_TO_RU_LAYOUT.set(EN_KEYS[i], RU_KEYS[i]);
  RU_TO_EN_LAYOUT.set(RU_KEYS[i], EN_KEYS[i]);
}

function swapKeyboardLayout(str) {
  const s = String(str || '');
  let toRu = '';
  let toEn = '';
  for (const ch of s) {
    toRu += EN_TO_RU_LAYOUT.has(ch) ? EN_TO_RU_LAYOUT.get(ch) : ch;
    toEn += RU_TO_EN_LAYOUT.has(ch) ? RU_TO_EN_LAYOUT.get(ch) : ch;
  }
  return { toRu, toEn };
}

function stripEmojiAndNoise(raw) {
  if (!raw) return '';
  return String(raw)
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeExact(str) {
  return stripEmojiAndNoise(str)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\s_\-.,'"~!?()\[\]{}:;|/\\]+/g, '');
}

const LAT_TO_CYR_HOMOGLYPHS = {
  'a': 'а', 'b': 'в', 'c': 'с', 'e': 'е', 'g': 'д', 'h': 'н', 'k': 'к',
  'm': 'м', 'o': 'о', 'p': 'р', 't': 'т', 'u': 'и', 'x': 'х', 'y': 'у'
};
function toCyrHomoglyphKey(str) {
  const clean = normalizeExact(str);
  let out = '';
  for (const ch of clean) out += LAT_TO_CYR_HOMOGLYPHS[ch] || ch;
  return out;
}

const EN_WORD_EXCEPTIONS = [
  [/phoenix/g, 'феникс'],
  [/infinity/g, 'инфинити'],
  [/bender/g, 'бендер'],
  [/joker/g, 'джокер'],
  [/toxic/g, 'токсик'],
  [/stitch/g, 'стич'],
  [/coach/g, 'коуч'],
  [/black/g, 'блэк'],
  [/white/g, 'вайт'],
  [/light/g, 'лайт'],
  [/night/g, 'найт'],
  [/knight/g, 'найт'],
  [/ghost/g, 'гост'],
  [/doctor/g, 'доктор'],
  [/angel/g, 'ангел'],
  [/mayor/g, 'мэр'],
  [/queen/g, 'квин'],
  [/king/g, 'кинг'],
  [/jack/g, 'джек'],
  [/john/g, 'джон'],
  [/jazz/g, 'джаз'],
  [/juice/g, 'джус'],
  [/young/g, 'янг'],
  [/space/g, 'спейс'],
  [/snake/g, 'снейк'],
  [/blade/g, 'блейд'],
  [/flame/g, 'флейм'],
  [/flash/g, 'флэш'],
  [/shadow/g, 'шэдоу'],
  [/lucky/g, 'лаки'],
  [/happy/g, 'хэппи'],
  [/crazy/g, 'крейзи'],
  [/blood/g, 'блад'],
  [/storm/g, 'шторм'],
  [/frost/g, 'фрост'],
  [/viper/g, 'вайпер'],
  [/sniper/g, 'снайпер'],
  [/tiger/g, 'тайгер'],
  [/cyber/g, 'сайбер'],
  [/tokyo/g, 'токио'],
  [/koeln|koln|kёln/g, 'кельн']
];

const RU_TO_PHONETIC = {
  'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e',
  'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'i', 'к': 'k', 'л': 'l', 'м': 'm',
  'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
  'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sh', 'ъ': '',
  'ы': 'i', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya'
};

function toPhoneticSkeleton(raw) {
  let s = stripEmojiAndNoise(raw).toLowerCase().replace(/ё/g, 'е');
  for (const [rx, rep] of EN_WORD_EXCEPTIONS) {
    s = s.replace(rx, rep);
  }
  s = s
    .replace(/tch/g, 'ch')
    .replace(/shch/g, 'sh')
    .replace(/sch/g, 'sh')
    .replace(/sh/g, 'ш')
    .replace(/ch/g, 'ч')
    .replace(/th/g, 'т')
    .replace(/ph/g, 'ф')
    .replace(/kh/g, 'х')
    .replace(/zh/g, 'ж')
    .replace(/ts|tz/g, 'ц')
    .replace(/ck/g, 'к')
    .replace(/qu/g, 'кв')
    .replace(/oo/g, 'у')
    .replace(/ee|ea/g, 'и')
    .replace(/you|yu/g, 'ю')
    .replace(/ya|ja/g, 'я')
    .replace(/yo|jo/g, 'е')
    .replace(/je/g, 'дже')
    .replace(/ji/g, 'джи')
    .replace(/ce/g, 'се')
    .replace(/ci/g, 'си')
    .replace(/cy/g, 'си')
    .replace(/x/g, 'кс')
    .replace(/w/g, 'в')
    .replace(/q/g, 'к')
    .replace(/c/g, 'к')
    .replace(/y/g, 'и')
    .replace(/j/g, 'дж');

  let out = '';
  for (const ch of s) {
    if (RU_TO_PHONETIC[ch] !== undefined) {
      out += RU_TO_PHONETIC[ch];
    } else if (/[a-z0-9]/.test(ch)) {
      out += ch;
    }
  }
  out = out
    .replace(/([a-z])\1+/g, '$1')
    .replace(/iy|yi|ii/g, 'i')
    .replace(/ey|ei/g, 'e');
  return out;
}

function smartMatchScore(nickname, query) {
  const qRaw = String(query || '').trim();
  if (!qRaw) return 1;
  const nickLow = String(nickname || '').toLowerCase().replace(/ё/g, 'е');
  const qLow = qRaw.toLowerCase().replace(/ё/g, 'е');
  if (nickLow === qLow) return 100;
  if (nickLow.startsWith(qLow)) return 95;
  if (nickLow.includes(qLow)) return 90;

  const swapped = swapKeyboardLayout(qRaw);
  const qRu = swapped.toRu.toLowerCase().replace(/ё/g, 'е');
  const qEn = swapped.toEn.toLowerCase();

  if (qRu && nickLow.startsWith(qRu)) return 88;
  if (qEn && nickLow.startsWith(qEn)) return 88;
  if (qRu && nickLow.includes(qRu)) return 84;
  if (qEn && nickLow.includes(qEn)) return 84;

  const nickPh = toPhoneticSkeleton(nickname);
  if (!nickPh) return 0;
  const candidatesPh = [
    toPhoneticSkeleton(qRaw),
    toPhoneticSkeleton(swapped.toRu),
    toPhoneticSkeleton(swapped.toEn)
  ].filter(Boolean);

  for (const cPh of candidatesPh) {
    if (cPh.length >= 1 && nickPh === cPh) return 82;
    if (cPh.length >= 2 && nickPh.startsWith(cPh)) return 78;
    if (cPh.length >= 2 && nickPh.includes(cPh)) return 72;
  }
  return 0;
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

function matchImportedPlayers(importedEntries, dbPlayers, dbAliases = []) {
  const byId = new Map(dbPlayers.map(p => [p.id, p]));
  const exactMap = new Map();
  const homoglyphMap = new Map();
  const aliasMap = new Map();
  const phoneticBuckets = new Map();

  for (const p of dbPlayers) {
    const ex = normalizeExact(p.nickname);
    if (ex && !exactMap.has(ex)) exactMap.set(ex, p);
    const hg = toCyrHomoglyphKey(p.nickname);
    if (hg && !homoglyphMap.has(hg)) homoglyphMap.set(hg, p);
    const ph = toPhoneticSkeleton(p.nickname);
    if (ph) {
      if (!phoneticBuckets.has(ph)) phoneticBuckets.set(ph, []);
      phoneticBuckets.get(ph).push(p);
    }
  }

  for (const al of dbAliases) {
    const target = byId.get(al.player_id);
    if (target && al.alias_norm) aliasMap.set(al.alias_norm, target);
  }

  const usedIds = new Set();
  return importedEntries.map(entry => {
    const cleanNick = stripEmojiAndNoise(entry.nickname);
    const ex = normalizeExact(cleanNick);
    const ph = toPhoneticSkeleton(cleanNick);

    if (ex && exactMap.has(ex)) {
      const m = exactMap.get(ex);
      usedIds.add(m.id);
      return { ...entry, clean_nickname: cleanNick, match_type: 'exact', confidence: 1.0, matched_player: { id: m.id, nickname: m.nickname, photo_url: m.photo_url } };
    }
    if (ex && aliasMap.has(ex)) {
      const m = aliasMap.get(ex);
      usedIds.add(m.id);
      return { ...entry, clean_nickname: cleanNick, match_type: 'alias', confidence: 0.99, matched_player: { id: m.id, nickname: m.nickname, photo_url: m.photo_url } };
    }
    const hg = toCyrHomoglyphKey(cleanNick);
    if (hg && hg.length >= 2 && homoglyphMap.has(hg)) {
      const m = homoglyphMap.get(hg);
      usedIds.add(m.id);
      return { ...entry, clean_nickname: cleanNick, match_type: 'homoglyph', confidence: 0.96, matched_player: { id: m.id, nickname: m.nickname, photo_url: m.photo_url } };
    }
    // Если в нике указан город/клуб в скобках, например «Toxic (Брест)» или «Nemo (НЛ)» — сверяем базовый ник без скобок!
    const baseWithoutParens = cleanNick.replace(/\s*\([^)]*\)\s*$/g, '').trim();
    if (baseWithoutParens && baseWithoutParens !== cleanNick) {
      const baseEx = normalizeExact(baseWithoutParens);
      const baseHg = toCyrHomoglyphKey(baseWithoutParens);
      const basePh = toPhoneticSkeleton(baseWithoutParens);
      const mBase = (baseEx && exactMap.get(baseEx))
        || (baseEx && aliasMap.get(baseEx))
        || (baseHg && baseHg.length >= 2 && homoglyphMap.get(baseHg))
        || (basePh && basePh.length >= 2 && phoneticBuckets.get(basePh)?.[0]);
      if (mBase) {
        usedIds.add(mBase.id);
        return { ...entry, clean_nickname: cleanNick, match_type: 'alias', confidence: 0.97, matched_player: { id: mBase.id, nickname: mBase.nickname, photo_url: mBase.photo_url } };
      }
    }
    if (ph && ph.length >= 2 && phoneticBuckets.has(ph)) {
      const candidates = phoneticBuckets.get(ph);
      const chosen = candidates.find(c => !usedIds.has(c.id)) || candidates[0];
      usedIds.add(chosen.id);
      return { ...entry, clean_nickname: cleanNick, match_type: 'phonetic', confidence: 0.92, matched_player: { id: chosen.id, nickname: chosen.nickname, photo_url: chosen.photo_url } };
    }
    if (ph && ph.length >= 5) {
      let best = null;
      let bestDist = Infinity;
      for (const p of dbPlayers) {
        if (usedIds.has(p.id)) continue;
        const pPh = toPhoneticSkeleton(p.nickname);
        if (Math.abs(pPh.length - ph.length) > 1) continue;
        const d = levenshtein(ph, pPh);
        if (d === 1 && d < bestDist) { bestDist = d; best = p; }
      }
      if (best) {
        usedIds.add(best.id);
        return { ...entry, clean_nickname: cleanNick, match_type: 'fuzzy', confidence: 0.8, matched_player: { id: best.id, nickname: best.nickname, photo_url: best.photo_url } };
      }
    }
    return { ...entry, clean_nickname: cleanNick, match_type: 'new', confidence: 0, matched_player: null };
  });
}

module.exports = {
  swapKeyboardLayout,
  smartMatchScore,
  stripEmojiAndNoise,
  normalizeExact,
  toPhoneticSkeleton,
  matchImportedPlayers
};
