const { execFile } = require('child_process');
const path = require('path');

const JUNK_PATTERNS = [
  /\b(слушать|скачать|песню|песни|онлайн|бесплатно|в\s*хорошем\s*качестве|рингтон|полная\s*версия|новинка\s*\d*)\b.*$/gi,
  /\(\s*[a-z0-9.-]+\.(com|ru|net|org|me|io|cc|info|fm|su|uz|kz|by|ua|tv|club|pro|top|site)\s*\)/gi,
  /\[\s*[a-z0-9.-]+\.(com|ru|net|org|me|io|cc|info|fm|su|uz|kz|by|ua|tv|club|pro|top|site)\s*\]/gi,
  /\b[a-z0-9-]+\.(com|ru|net|org|me|io|cc|info|fm|su|uz|kz|by|ua)\b/gi,
  /\b(muzmo|zaycev|mp3uk|sefon|hitmo|zvukipro|musify|drivemusic|lightaudio|promodj|mp3party|muzonov|hotplayer|music7s|pesni|mp3xa|skysound7?|vk\.com|youtube|spotifydown|y2mate|savefrom)\b[\s._-]*(ru|net|org|com|me|info|cc|io|fm)?/gi,
  /\[\s*(official|music\s*video|lyric\s*video|lyrics?|audio|hd|hq|4k|remix\s*pack|free\s*download|prod\.?[^\]]*)\s*\]/gi,
  /\(\s*(official\s*(music\s*)?(video|audio)?|lyric\s*video|lyrics?|audio|hd|hq|320\s*kbps|256\s*kbps|192\s*kbps|128\s*kbps|mp3|wav|flac)\s*\)/gi,
  /\b(320|256|192|128)\s*kbps\b/gi
];

const UPPER_ACRONYMS = new Set(['DJ', 'MC', 'OST', 'VIP', 'BMF', 'MSL', 'GDFR', 'FM', 'II', 'III', 'IV', 'UK', 'US', 'NYC', 'LA']);

function safeDecode(str) {
  let s = String(str || '');
  if (/%[0-9A-Fa-f]{2}/.test(s)) {
    try { s = decodeURIComponent(s); } catch (_) {}
  }
  return s
    .replace(/&amp;/gi, ' & ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/(^|[\s_-])amp([\s_-]|$)/gi, '$1&$2');
}

function smartCapitalize(text) {
  const trimmed = String(text || '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  return trimmed.split(' ').map((word, idx) => {
    if (!word) return '';
    const cleanAlpha = word.replace(/[^A-Za-zА-Яа-яЁё0-9]/g, '');
    if (UPPER_ACRONYMS.has(cleanAlpha.toUpperCase())) {
      return word.toUpperCase();
    }
    if (cleanAlpha.length >= 3 && word === word.toUpperCase() && /[A-ZА-ЯЁ]/.test(word)) {
      const lower = word.toLowerCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    }
    if (/^[a-zа-яё]/.test(word)) {
      const lower = word.toLowerCase();
      if (idx > 0 && /^(feat\.?|ft\.?|vs\.?|and|or|the|of|in|on|at|to|for|и|в|на|с|к|от|по)$/i.test(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    }
    return word;
  }).join(' ');
}

function stripNoise(raw) {
  let s = safeDecode(raw);
  s = s.replace(/\.[a-z0-9]{2,5}$/i, '');
  for (const rx of JUNK_PATTERNS) {
    s = s.replace(rx, ' ');
  }
  s = s.replace(/^\s*\d{1,3}\s*[.)\-_]\s*/, '');
  s = s.replace(/[\s_-]+\d{5,}([\s_-]+\d{4,})*\s*$/g, '');
  s = s.replace(/_+/g, ' ');
  s = s.replace(/\s*—\s*|\s*–\s*|\s+-\s+/g, ' — ');
  if (!s.includes(' ') && (s.match(/-/g) || []).length >= 2) {
    s = s.replace(/-/g, ' ');
  }
  s = s.replace(/\s*&\s*/g, ' & ');
  s = s.replace(/\(\s*\)|\[\s*\]/g, ' ');
  s = s.replace(/\s{2,}/g, ' ').replace(/^[\s\-—–._]+|[\s\-—–._]+$/g, '').trim();
  return s;
}

function cleanDirtyTrackMetadata({ originalFilename = '', probeTags = {} } = {}) {
  const rawArtist = stripNoise(probeTags.artist || probeTags.ARTIST || probeTags.album_artist || '');
  const rawTitle = stripNoise(probeTags.title || probeTags.TITLE || '');

  const validTagArtist = rawArtist && !/^track[\s_-]*\d+$/i.test(rawArtist) && !/^(unknown|неизвестен|va|various)$/i.test(rawArtist) ? rawArtist : '';
  const validTagTitle = rawTitle && !/^track[\s_-]*\d+$/i.test(rawTitle) && !/^(unknown|track\s*\d+|audio\s*\d+)$/i.test(rawTitle) ? rawTitle : '';

  if (validTagArtist && validTagTitle) {
    let cleanTitle = validTagTitle;
    if (cleanTitle.toLowerCase().startsWith(validTagArtist.toLowerCase() + ' — ')) {
      cleanTitle = cleanTitle.slice(validTagArtist.length + 3).trim();
    }
    const artist = smartCapitalize(validTagArtist);
    const title = smartCapitalize(cleanTitle);
    return {
      artist,
      title,
      displayName: artist && title ? (artist + ' — ' + title) : (title || artist)
    };
  }

  const baseStem = path.basename(String(originalFilename || ''), path.extname(String(originalFilename || '')));
  if (/^track-\d{8,}/i.test(baseStem) && validTagTitle) {
    const title = smartCapitalize(validTagTitle);
    return { artist: '', title, displayName: title };
  }

  const cleanedStem = stripNoise(baseStem);
  if (!cleanedStem || /^track[\s_-]*\d{6,}$/i.test(cleanedStem)) {
    const shortNum = (baseStem.match(/\d{3,4}$/) || [''])[0];
    const fallback = validTagTitle ? smartCapitalize(validTagTitle) : ('Аудиотрек' + (shortNum ? ' #' + shortNum : ''));
    return { artist: '', title: fallback, displayName: fallback };
  }

  if (cleanedStem.includes(' — ')) {
    const parts = cleanedStem.split(' — ').map(p => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const artist = smartCapitalize(parts[0]);
      const title = smartCapitalize(parts.slice(1).join(' — '));
      return { artist, title, displayName: artist + ' — ' + title };
    }
  }

  const pretty = smartCapitalize(cleanedStem);
  return { artist: '', title: pretty, displayName: pretty };
}

function isDirtyDisplayName(displayName, filename) {
  const d = String(displayName || '').trim();
  if (!d) return true;
  if (/^track[\s_-]*\d+/i.test(d)) return true;
  if (/(_|--|&amp;|\bamp\b|\b\d{3}kbps\b|\.mp3$|\.wav$|\.flac$|\.m4a$|слушать|скачать|песню|онлайн|\.(com|ru|net|org|me|fm|cc|su|info)\b|muzmo|zaycev|mp3uk|sefon|hitmo|skysound|y2mate|spotifydown)/i.test(d)) return true;
  if (/\b[A-ZА-ЯЁ]{5,}\b/.test(d)) return true;
  if (!d.includes(' ') && (d.match(/-/g) || []).length >= 2) return true;
  const stem = path.basename(String(filename || ''), path.extname(String(filename || '')));
  if (d === stem && /[_\-]/.test(d) && !d.includes(' — ')) return true;
  return false;
}

function probeAudioFile(filePath) {
  return new Promise((resolve) => {
    execFile('ffprobe', [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      filePath
    ], { timeout: 15000 }, (err, stdout) => {
      if (err || !stdout) {
        return resolve({ durationSec: 0, bitrate: 0, tags: {} });
      }
      try {
        const parsed = JSON.parse(stdout);
        const fmt = parsed.format || {};
        return resolve({
          durationSec: Math.max(0, Math.round((parseFloat(fmt.duration) || 0) * 10) / 10),
          bitrate: parseInt(fmt.bit_rate, 10) || 0,
          tags: fmt.tags || {}
        });
      } catch (_) {
        return resolve({ durationSec: 0, bitrate: 0, tags: {} });
      }
    });
  });
}

function transcodeToMp3128(inputPath, outputPath, meta = {}) {
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-i', inputPath,
      '-vn',
      '-ar', '44100',
      '-ac', '2',
      '-codec:a', 'libmp3lame',
      '-b:a', '128k',
      '-map_metadata', '-1'
    ];
    if (meta.artist) args.push('-metadata', 'artist=' + meta.artist);
    if (meta.title) args.push('-metadata', 'title=' + meta.title);
    args.push(outputPath);

    execFile('ffmpeg', args, { timeout: 120000 }, (err, _stdout, stderr) => {
      if (err) {
        return reject(new Error('FFmpeg transcode failed: ' + (stderr || err.message).slice(-300)));
      }
      resolve(outputPath);
    });
  });
}

module.exports = {
  cleanDirtyTrackMetadata,
  isDirtyDisplayName,
  probeAudioFile,
  transcodeToMp3128
};
