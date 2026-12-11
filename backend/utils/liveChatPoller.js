// Серверный коннектор YouTube Live Chat (с картинками эмодзи!) + публичный резолвер канала VK Video Live без ключей

const watchers = new Map(); // tournamentId -> { rawInput, timer, stopped, seenIds, bootstrap, failCount }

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
      'Cookie': 'CONSENT=YES+cb.20210328-17-p0.en+FX+471'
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

async function resolveBootstrap(rawInput) {
  const target = extractYoutubeTarget(rawInput);
  const videoId = await resolveVideoId(target);
  if (!videoId) return null;

  const chatHtml = await fetchText('https://www.youtube.com/live_chat?is_popout=1&v=' + encodeURIComponent(videoId));
  const keyMatch = chatHtml.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/);
  const verMatch = chatHtml.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/);
  const contMatches = Array.from(chatHtml.matchAll(/"continuation"\s*:\s*"([^"]{24,})"/g));
  const continuation = contMatches.length ? contMatches[0][1] : null;

  if (!keyMatch || !continuation) return null;
  return {
    videoId,
    apiKey: keyMatch[1],
    clientVersion: verMatch ? verMatch[1] : '2.20260101.00.00',
    continuation
  };
}

// Преобразуем runs YouTube в структурированный массив parts: [{t:'text', v:'...'}, {t:'emote', url:'...', alt:'...'}]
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
      // Если emojiId — это настоящий Unicode-смайл (не начинается с : и не длинный кастомный ID), можно отдать и картинку YouTube (она всегда сочная в OBS!), и фоллбэк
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

function parseChatActions(data) {
  const cont = data?.continuationContents?.liveChatContinuation;
  if (!cont) return { nextContinuation: null, timeoutMs: 3500, messages: [] };

  let nextContinuation = null;
  let timeoutMs = 2600;
  const contList = cont.continuations || [];
  for (const c of contList) {
    const timed = c.timedContinuationData || c.invalidationContinuationData || c.reloadContinuationData;
    if (timed && timed.continuation) {
      nextContinuation = timed.continuation;
      if (timed.timeoutMs) timeoutMs = Math.max(1500, Math.min(6000, Number(timed.timeoutMs) || 2600));
      break;
    }
  }

  const messages = [];
  const actions = cont.actions || [];
  for (const act of actions) {
    const item = act?.addChatItemAction?.item;
    const msg = item?.liveChatTextMessageRenderer || item?.liveChatPaidMessageRenderer;
    if (!msg) continue;

    const id = String(msg.id || '');
    const author = msg.authorName?.simpleText || 'YouTube';
    const runs = msg.message?.runs || [];
    const parsed = parseYoutubeRunsToParts(runs);
    if (!parsed.parts.length && !parsed.text) continue;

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

  return { nextContinuation, timeoutMs, messages };
}

async function pollOnce(state, io, tournamentId) {
  if (state.stopped) return;
  const room = 'scene_t_' + tournamentId;
  const roomSet = io.sockets?.adapter?.rooms?.get(room);
  if (!roomSet || roomSet.size === 0) {
    state.timer = setTimeout(() => pollOnce(state, io, tournamentId), 6000);
    return;
  }

  try {
    if (!state.bootstrap) {
      state.bootstrap = await resolveBootstrap(state.rawInput);
      state.isInitialBatch = true;
      if (!state.bootstrap) {
        state.timer = setTimeout(() => pollOnce(state, io, tournamentId), 12000);
        return;
      }
    }

    const endpoint = 'https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=' + encodeURIComponent(state.bootstrap.apiKey);
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': YT_UA },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: state.bootstrap.clientVersion,
            hl: 'ru',
            gl: 'RU'
          }
        },
        continuation: state.bootstrap.continuation
      })
    });

    if (!resp.ok) throw new Error('YT API ' + resp.status);
    const json = await resp.json();
    const parsed = parseChatActions(json);

    if (parsed.nextContinuation) {
      state.bootstrap.continuation = parsed.nextContinuation;
    } else {
      state.bootstrap = null;
    }

    const fresh = [];
    for (const m of parsed.messages) {
      if (!state.seenIds.has(m.id)) {
        state.seenIds.add(m.id);
        fresh.push(m);
      }
    }
    if (state.seenIds.size > 700) {
      const arr = Array.from(state.seenIds).slice(-350);
      state.seenIds = new Set(arr);
    }

    const toEmit = state.isInitialBatch ? fresh.slice(-5) : fresh;
    state.isInitialBatch = false;
    state.failCount = 0;

    for (const msg of toEmit) {
      io.to(room).emit('live_chat_message', msg);
    }

    state.timer = setTimeout(() => pollOnce(state, io, tournamentId), parsed.timeoutMs || 2600);
  } catch (_) {
    state.failCount = (state.failCount || 0) + 1;
    if (state.failCount >= 3) state.bootstrap = null;
    state.timer = setTimeout(() => pollOnce(state, io, tournamentId), 8000);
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
  state.timer = setTimeout(() => pollOnce(state, io, tournamentId), 400);
}

// Вспомогательный резолвер VK Video Live (live.vkvideo.ru / vkplay.live) для прямого readonly WebSocket чата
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
