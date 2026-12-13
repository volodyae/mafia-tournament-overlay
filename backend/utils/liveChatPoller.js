// Серверный коннектор YouTube Live Chat (режим «Все сообщения / Live chat» без цензуры Top Chat + эмодзи) и резолвер VK Video Live

const watchers = new Map(); // tournamentId -> { rawInput, timer, stopped, seenIds, bootstrap, isInitialBatch, failCount }

const YT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function extractYoutubeTarget(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return { type: 'video', id: s };

  try {
    const withProto = /^https?:\/\//i.test(s) ? s : ('https://' + s);
    const u = new URL(withProto);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      const vid = u.pathname.split('/').filter(Boolean)[0];
      if (vid && /^[A-Za-z0-9_-]{11}$/.test(vid)) return { type: 'video', id: vid };
    }
    if (host.endsWith('youtube.com')) {
      const vParam = u.searchParams.get('v');
      if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) return { type: 'video', id: vParam };
      const parts = u.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'live' || parts[0] === 'embed' || parts[0] === 'shorts') && parts[1] && /^[A-Za-z0-9_-]{11}$/.test(parts[1])) {
        return { type: 'video', id: parts[1] };
      }
      if (parts[0] && parts[0].startsWith('@')) {
        return { type: 'handle', handle: parts[0] };
      }
      if (parts[0] === 'channel' && parts[1]) {
        return { type: 'channel', id: parts[1] };
      }
    }
  } catch (_) {}

  if (s.startsWith('@') && s.length > 2) return { type: 'handle', handle: s.split('/')[0] };
  return null;
}

async function fetchText(url) {
  const resp = await fetch(url, {
    headers: {
      'User-Agent': YT_UA,
      'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
      'Cookie': 'CONSENT=YES+cb.20210328-17-p0.en+FX+471; SOCS=CAISNQgDEitib3FfaWRlbnRpdHlmcm9udGVuZHVpc2VydmVyXzIwMjMxMDI0LjA3X3AxGgJydSADGgYIgJnPpwY'
    }
  });
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  return resp.text();
}

async function resolveVideoId(target) {
  if (!target) return null;
  if (target.type === 'video') return target.id;
  let liveUrl = '';
  if (target.type === 'handle') liveUrl = 'https://www.youtube.com/' + target.handle + '/live';
  else if (target.type === 'channel') liveUrl = 'https://www.youtube.com/channel/' + target.id + '/live';
  if (!liveUrl) return null;

  const html = await fetchText(liveUrl);
  const canonical = html.match(/<link\s+rel="canonical"\s+href="https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})"/i);
  if (canonical && canonical[1]) return canonical[1];
  const vidMatch = html.match(/"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"/);
  return vidMatch ? vidMatch[1] : null;
}

// Надёжное извлечение JSON-объекта ytInitialData со страницы чата без жадных регулярок
function extractYtInitialData(html) {
  const markers = ['window["ytInitialData"] = ', "window['ytInitialData'] = ", 'var ytInitialData = ', 'ytInitialData = '];
  let startIdx = -1;
  for (const m of markers) {
    const pos = html.indexOf(m);
    if (pos !== -1) {
      startIdx = pos + m.length;
      break;
    }
  }
  if (startIdx === -1) return null;
  while (startIdx < html.length && html[startIdx] !== '{') startIdx++;
  if (startIdx >= html.length) return null;

  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = startIdx; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
    } else {
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(startIdx, i + 1));
          } catch (_) {
            return null;
          }
        }
      }
    }
  }
  return null;
}

// Выбираем continuation строго от режима «Все сообщения / Чат (Live chat)» (subMenuItems[1]), а НЕ «Интересные сообщения (Top chat)»!
function pickUnfilteredContinuationFromInitialData(initData) {
  if (!initData || typeof initData !== 'object') return { unfilteredReload: null, pollCont: null };
  const liveCont = initData?.contents?.liveChatRenderer || initData?.continuationContents?.liveChatContinuation || null;
  const subItems = liveCont?.header?.liveChatHeaderRenderer?.viewSelector?.sortFilterSubMenuRenderer?.subMenuItems;

  let unfilteredReload = null;
  if (Array.isArray(subItems) && subItems.length >= 2) {
    // subItems[0] = Top chat (с цензурой и антиспам-фильтром YouTube), subItems[1] = Live chat (ВСЕ сообщения без фильтрации!)
    const liveItem = subItems.find((it, idx) => idx === 1 || /все|live chat|чат/i.test(String(it?.title || '')) && !/интересн|top/i.test(String(it?.title || ''))) || subItems[1];
    if (liveItem && !liveItem.selected) {
      unfilteredReload = liveItem?.continuation?.reloadContinuationData?.continuation || null;
    }
  }

  let pollCont = null;
  const contList = liveCont?.continuations || [];
  for (const c of contList) {
    const timed = c.timedContinuationData || c.invalidationContinuationData || c.reloadContinuationData;
    if (timed && timed.continuation) {
      pollCont = timed.continuation;
      break;
    }
  }
  return { unfilteredReload, pollCont, initialActions: liveCont?.actions || [] };
}

async function resolveBootstrap(rawInput) {
  const target = extractYoutubeTarget(rawInput);
  const videoId = await resolveVideoId(target);
  if (!videoId) return null;

  const chatHtml = await fetchText('https://www.youtube.com/live_chat?is_popout=1&v=' + encodeURIComponent(videoId));
  const keyMatch = chatHtml.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/);
  const verMatch = chatHtml.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/);
  if (!keyMatch) return null;

  const apiKey = keyMatch[1];
  const clientVersion = verMatch ? verMatch[1] : '2.20260101.00.00';

  const initData = extractYtInitialData(chatHtml);
  const picked = pickUnfilteredContinuationFromInitialData(initData);

  // Если страница открылась в режиме Top Chat («Интересные сообщения»), сразу переключаемся на токен Live Chat («Все сообщения без цензуры»)
  if (picked.unfilteredReload) {
    return {
      videoId,
      apiKey,
      clientVersion,
      continuation: picked.unfilteredReload,
      seedMessages: []
    };
  }

  let continuation = picked.pollCont;
  if (!continuation) {
    const contMatches = Array.from(chatHtml.matchAll(/"continuation"\s*:\s*"([^"]{24,})"/g));
    // Если в HTML несколько токенов (0 = Top chat, 1 = Live chat), предпочитаем 2-й токен (Live chat)
    if (contMatches.length >= 2) continuation = contMatches[1][1];
    else if (contMatches.length === 1) continuation = contMatches[0][1];
  }

  if (!continuation) return null;
  const seedMessages = Array.isArray(picked.initialActions) && picked.initialActions.length
    ? extractMessagesFromActions(picked.initialActions)
    : [];

  return {
    videoId,
    apiKey,
    clientVersion,
    continuation,
    seedMessages
  };
}

function parseYoutubeRunsToParts(runs) {
  const parts = [];
  let plainText = '';
  for (const r of runs) {
    if (typeof r.text === 'string' && r.text.length > 0) {
      parts.push({ t: 'text', v: r.text });
      plainText += r.text;
    } else if (r.emoji) {
      const thumbs = r.emoji.image?.thumbnails || [];
      const bestThumb = thumbs.length ? thumbs[thumbs.length - 1].url : '';
      const emojiId = r.emoji.emojiId || '';
      const shortcut = (r.emoji.shortcuts && r.emoji.shortcuts[0]) || emojiId || '';
      if (bestThumb) {
        const fullUrl = bestThumb.startsWith('//') ? ('https:' + bestThumb) : bestThumb;
        parts.push({ t: 'emote', url: fullUrl, alt: shortcut });
        plainText += ' ' + shortcut + ' ';
      } else if (emojiId && !emojiId.startsWith(':')) {
        parts.push({ t: 'text', v: emojiId });
        plainText += emojiId;
      }
    }
  }
  return { parts, text: plainText.trim() };
}

function extractMessagesFromActions(actions) {
  const messages = [];
  for (const rawAct of (actions || [])) {
    const act = rawAct?.replayChatItemAction?.actions?.[0] || rawAct;
    const item = act?.addChatItemAction?.item;
    if (!item) continue;

    const msg = item.liveChatTextMessageRenderer
      || item.liveChatPaidMessageRenderer
      || item.liveChatMembershipItemRenderer
      || item.liveChatPaidStickerRenderer;
    if (!msg) continue;

    const id = String(msg.id || '');
    const author = msg.authorName?.simpleText || 'YouTube';
    const runs = msg.message?.runs || msg.headerSubtext?.runs || [];
    let parsed = parseYoutubeRunsToParts(runs);

    // Если это платный стикер или суперчат без текста — добавляем сумму/стикер, чтобы сообщение не потерялось
    if (!parsed.parts.length && !parsed.text) {
      const stickerThumb = msg.sticker?.thumbnails?.slice(-1)?.[0]?.url || '';
      const paidAmount = msg.purchaseAmountText?.simpleText || '';
      if (stickerThumb) {
        const sUrl = stickerThumb.startsWith('//') ? ('https:' + stickerThumb) : stickerThumb;
        parsed = { parts: [{ t: 'emote', url: sUrl, alt: paidAmount || 'Sticker' }], text: paidAmount || 'Sticker' };
      } else if (paidAmount) {
        parsed = { parts: [{ t: 'text', v: paidAmount }], text: paidAmount };
      } else {
        continue;
      }
    }

    let isMod = false;
    let isOwner = false;
    for (const b of (msg.authorBadges || [])) {
      const bType = b?.liveChatAuthorBadgeRenderer?.icon?.iconType || '';
      if (bType === 'MODERATOR') isMod = true;
      if (bType === 'OWNER') isOwner = true;
    }

    messages.push({
      id: 'yt_' + (id || Date.now() + '_' + Math.random()),
      platform: 'youtube',
      author,
      color: isOwner ? '#F5B841' : (isMod ? '#5E9BFF' : '#FF5A52'),
      text: parsed.text,
      parts: parsed.parts,
      ts: Date.now()
    });
  }
  return messages;
}

function parseChatActions(data) {
  const cont = data?.continuationContents?.liveChatContinuation;
  if (!cont) return { nextContinuation: null, timeoutMs: 2000, messages: [] };

  // Проверяем, не вернул ли YouTube внутри ответа селектор фильтра (если вдруг слетел на Top chat — снова берём Live chat)
  const subItems = cont?.header?.liveChatHeaderRenderer?.viewSelector?.sortFilterSubMenuRenderer?.subMenuItems;
  if (Array.isArray(subItems) && subItems.length >= 2 && subItems[0]?.selected && !subItems[1]?.selected) {
    const switchCont = subItems[1]?.continuation?.reloadContinuationData?.continuation;
    if (switchCont) {
      return { nextContinuation: switchCont, timeoutMs: 400, messages: extractMessagesFromActions(cont.actions || []) };
    }
  }

  let nextContinuation = null;
  let timeoutMs = 1500;
  const contList = cont.continuations || [];
  for (const c of contList) {
    const timed = c.timedContinuationData || c.invalidationContinuationData || c.reloadContinuationData;
    if (timed && timed.continuation) {
      nextContinuation = timed.continuation;
      if (timed.timeoutMs) timeoutMs = Math.max(1100, Math.min(2400, Number(timed.timeoutMs) || 1500));
      break;
    }
  }

  const messages = extractMessagesFromActions(cont.actions || []);
  return { nextContinuation, timeoutMs, messages };
}

async function pollOnce(state, io, tournamentId) {
  if (state.stopped) return;
  const room = 'scene_t_' + tournamentId;
  const roomSet = io.sockets?.adapter?.rooms?.get(room);
  if (!roomSet || roomSet.size === 0) {
    state.timer = setTimeout(() => pollOnce(state, io, tournamentId), 4000);
    return;
  }

  try {
    if (!state.bootstrap) {
      state.bootstrap = await resolveBootstrap(state.rawInput);
      state.isInitialBatch = true;
      if (!state.bootstrap) {
        state.timer = setTimeout(() => pollOnce(state, io, tournamentId), 8000);
        return;
      }
    }

    const endpoint = 'https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=' + encodeURIComponent(state.bootstrap.apiKey);
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': YT_UA,
        'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
        'Origin': 'https://www.youtube.com',
        'Referer': 'https://www.youtube.com/live_chat?is_popout=1&v=' + encodeURIComponent(state.bootstrap.videoId)
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: state.bootstrap.clientVersion,
            hl: 'ru',
            gl: 'RU'
          }
        },
        continuation: state.bootstrap.continuation,
        webClientInfo: { isDocumentHidden: false }
      })
    });

    if (!resp.ok) throw new Error('YT API ' + resp.status);
    const json = await resp.json();
    const parsed = parseChatActions(json);

    const combinedMessages = [];
    if (Array.isArray(state.bootstrap.seedMessages) && state.bootstrap.seedMessages.length) {
      combinedMessages.push(...state.bootstrap.seedMessages);
      state.bootstrap.seedMessages = [];
    }
    combinedMessages.push(...parsed.messages);

    if (parsed.nextContinuation) {
      state.bootstrap.continuation = parsed.nextContinuation;
    } else {
      state.bootstrap = null;
    }

    const fresh = [];
    for (const m of combinedMessages) {
      if (!state.seenIds.has(m.id)) {
        state.seenIds.add(m.id);
        fresh.push(m);
      }
    }
    if (state.seenIds.size > 1200) {
      const arr = Array.from(state.seenIds).slice(-600);
      state.seenIds = new Set(arr);
    }

    const toEmit = state.isInitialBatch ? fresh.slice(-8) : fresh;
    state.isInitialBatch = false;
    state.failCount = 0;

    for (const msg of toEmit) {
      io.to(room).emit('live_chat_message', msg);
    }

    state.timer = setTimeout(() => pollOnce(state, io, tournamentId), parsed.timeoutMs || 1500);
  } catch (_) {
    state.failCount = (state.failCount || 0) + 1;
    if (state.failCount >= 3) state.bootstrap = null;
    state.timer = setTimeout(() => pollOnce(state, io, tournamentId), 4500);
  }
}

function updateTournamentYoutubeWatch(io, tournamentId, rawYoutubeUrl) {
  if (!tournamentId || !io) return;
  const clean = String(rawYoutubeUrl || '').trim();
  const prev = watchers.get(tournamentId);

  if (!clean) {
    if (prev) {
      prev.stopped = true;
      if (prev.timer) clearTimeout(prev.timer);
      watchers.delete(tournamentId);
    }
    return;
  }

  if (prev && prev.rawInput === clean && !prev.stopped) return;

  if (prev) {
    prev.stopped = true;
    if (prev.timer) clearTimeout(prev.timer);
  }

  const state = {
    rawInput: clean,
    timer: null,
    stopped: false,
    seenIds: new Set(),
    bootstrap: null,
    isInitialBatch: true,
    failCount: 0
  };
  watchers.set(tournamentId, state);
  state.timer = setTimeout(() => pollOnce(state, io, tournamentId), 300);
}

function extractVkLiveSlug(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    if (/^https?:\/\//i.test(s) || s.includes('vkvideo.ru') || s.includes('vkplay.live')) {
      const u = new URL(/^https?:\/\//i.test(s) ? s : ('https://' + s));
      const seg = u.pathname.split('/').filter(Boolean)[0];
      return seg ? seg.toLowerCase() : '';
    }
  } catch (_) {}
  return s.replace(/^@/, '').split('/')[0].trim().toLowerCase();
}

async function resolveVkVideoLiveBootstrap(rawChannel) {
  const slug = extractVkLiveSlug(rawChannel);
  if (!slug) return null;
  const headers = {
    'User-Agent': YT_UA,
    'Origin': 'https://live.vkvideo.ru',
    'Referer': 'https://live.vkvideo.ru/' + encodeURIComponent(slug)
  };
  const [blogResp, tokResp] = await Promise.all([
    fetch('https://api.live.vkvideo.ru/v1/blog/' + encodeURIComponent(slug), { headers }),
    fetch('https://api.live.vkvideo.ru/v1/ws/connect', { headers })
  ]);
  if (!blogResp.ok || !tokResp.ok) return null;
  const blogJson = await blogResp.json();
  const tokJson = await tokResp.json();
  const pubChan = blogJson?.publicWebSocketChannel || blogJson?.data?.publicWebSocketChannel || '';
  const channelId = pubChan.includes(':') ? pubChan.split(':')[1] : pubChan;
  const wsToken = tokJson?.token || tokJson?.data?.token || '';
  if (!channelId) return null;
  return {
    slug,
    channelId,
    publicChannel: 'public-chat:' + channelId,
    wsToken,
    wsUrl: 'wss://pubsub.live.vkvideo.ru/connection/websocket?cf_protocol_version=v2'
  };
}

module.exports = {
  updateTournamentYoutubeWatch,
  resolveVkVideoLiveBootstrap
};
