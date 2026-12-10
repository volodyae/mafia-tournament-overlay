const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');

const execFileAsync = promisify(execFile);

const JUNK_PATTERNS = [
  /\bmp3\s+скачать\s+бесплатно[\s\S]*$/i,
  /\bслушать\s+(?:песню|музыку|онлайн)[\s\S]*$/i,
  /\bскачать\s+(?:песню|музыку|бесплатно|в\s+mp3)[\s\S]*$/i,
  /\b(?:official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|lyrics|audio|hd|hq|320\s*kbps|128\s*kbps)\b/gi,
  /\[(?:[^\]]*(?:mp3|download|скачать|muz|zaycev|hitmo)[^\]]*)\]/gi,
  /\((?:[^)]*(?:mp3|download|скачать|muz|zaycev|hitmo)[^)]*)\)/gi
];

function titleCaseWords(str) {
  return String(str || '')
    .split(/\s+/)
    .filter(Boolean)
    .map(w => {
      if (w.length <= 3 && /^[A-ZА-ЯЁ0-9-]+$/.test(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

/**
 * Превращает мусорные имена файлов и грязные теги с сайтов-скачивалок в чистый вид «Исполнитель — Название»
 */
function cleanDirtyTrackMetadata(rawFilename, probeTags = {}) {
  const baseNoExt = String(rawFilename || '')
    .replace(/\.[^.]+$/, '')
    .replace(/-amp-/gi, ' & ')
    .replace(/&amp;/gi, '&');

  const cleanTag = (v) => {
    if (!v) return '';
    let s = String(v)
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/\b[a-z0-9-]+\.(?:ru|net|org|com|me|cc|info)\b/gi, '');
    for (const rx of JUNK_PATTERNS) s = s.replace(rx, ' ');
    return s.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  };

  let tagArtist = cleanTag(probeTags.artist || probeTags.ARTIST || probeTags.album_artist || '');
  let tagTitle = cleanTag(probeTags.title || probeTags.TITLE || '');

  // Если вшитые ID3-теги чистые и осмысленные (не равны кривому имени с дефисами)
  if (tagArtist && tagTitle && !/-amp-/i.test(tagTitle) && tagTitle.length >= 2) {
    // Убираем дубль артиста из начала title, если там «Skillet - Hero»
    const prefixRx = new RegExp('^' + tagArtist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[-—–:]\\s*', 'i');
    tagTitle = tagTitle.replace(prefixRx, '').trim() || tagTitle;
    return {
      artist: tagArtist,
      title: tagTitle,
      display_name: `${tagArtist} — ${tagTitle}`
    };
  }

  // Иначе разбираем и вычищаем имя файла
  let work = baseNoExt;
  for (const rx of JUNK_PATTERNS) {
    work = work.replace(rx, ' ');
  }

  // Случай URL-слага: nija-amp-liili-amp-dilbara-amp-oyu-wow-oyu-live
  if (!work.includes(' ') && (work.match(/-/g) || []).length >= 3) {
    work = work.replace(/-/g, ' ');
  }

  work = work.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();

  // Если есть явный разделитель «Artist - Title»
  const dashParts = work.split(/\s+[-—–]\s+/);
  if (dashParts.length >= 2) {
    const artist = titleCaseWords(dashParts[0].trim());
    const title = titleCaseWords(dashParts.slice(1).join(' — ').trim());
    return {
      artist,
      title,
      display_name: artist && title ? `${artist} — ${title}` : (artist || title || 'Без названия')
    };
  }

  // Если строка слитная без тире (напр. «Rammstein auslander rammstein» или «The weeknd blinding lights»)
  const words = work.split(' ').filter(Boolean);
  if (words.length >= 3) {
    const first = words[0].toLowerCase();
    const last = words[words.length - 1].toLowerCase();
    // Отсекаем хвостовой повтор имени артиста, который лепят SEO-скачивалки
    if (words.length >= 3 && (last === first || (first.length >= 5 && last.startsWith(first.slice(0, 5))))) {
      words.pop();
    }
  }

  if (tagArtist && words.length >= 1) {
    const prefixRx = new RegExp('^' + tagArtist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*', 'i');
    const joined = words.join(' ');
    const stripped = joined.replace(prefixRx, '').trim();
    if (stripped) {
      const title = titleCaseWords(stripped);
      return { artist: tagArtist, title, display_name: `${tagArtist} — ${title}` };
    }
  }

  // Эвристика для известных двухсловных артистов или «ПервоеСлово — Остальное»
  if (words.length >= 2) {
    const twoWordPrefixes = ['the', 'bring', 'five', 'from', 'main', 'fame', 'i', 'edgars'];
    let splitAt = 1;
    if (twoWordPrefixes.includes(words[0].toLowerCase()) && words.length >= 3) {
      splitAt = words[0].toLowerCase() === 'bring' || words[0].toLowerCase() === 'five' || words[0].toLowerCase() === 'from' || words[0].toLowerCase() === 'main' || words[0].toLowerCase() === 'fame' ? Math.min(3, words.length - 1) : 2;
    }
    const artist = titleCaseWords(words.slice(0, splitAt).join(' '));
    const title = titleCaseWords(words.slice(splitAt).join(' '));
    if (artist && title) {
      return { artist, title, display_name: `${artist} — ${title}` };
    }
  }

  const fallback = titleCaseWords(work) || 'Аудиозапись';
  return { artist: '', title: fallback, display_name: fallback };
}

async function probeAudioFile(filePath) {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath
    ], { timeout: 15000 });
    const info = JSON.parse(stdout || '{}');
    const fmt = info.format || {};
    const durationSec = Math.max(0, Math.round(parseFloat(fmt.duration) || 0));
    const bitrateKbps = Math.round((parseInt(fmt.bit_rate, 10) || 0) / 1000);
    const tags = fmt.tags || {};
    return { durationSec, bitrateKbps, tags };
  } catch (_) {
    return { durationSec: 0, bitrateKbps: 0, tags: {} };
  }
}

/**
 * Конвертирует любой аудио/видео исходник в лёгкий MP3 128 kbps (44.1 kHz, стерео), вшивает чистые ID3-теги и удаляет исходник
 */
async function transcodeToMp3128({ inputPath, outputDir, originalName }) {
  const probe = await probeAudioFile(inputPath);
  const meta = cleanDirtyTrackMetadata(originalName, probe.tags);

  const outFilename = `track-${Date.now()}-${Math.round(Math.random() * 1e6)}.mp3`;
  const outputPath = path.join(outputDir, outFilename);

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
  if (meta.title) args.push('-metadata', `title=${meta.title}`);
  if (meta.artist) args.push('-metadata', `artist=${meta.artist}`);
  args.push(outputPath);

  try {
    await execFileAsync('ffmpeg', args, { timeout: 120000 });
  } finally {
    // Всегда удаляем тяжёлый исходный файл
    if (inputPath !== outputPath && fs.existsSync(inputPath)) {
      try { fs.unlinkSync(inputPath); } catch (_) {}
    }
  }

  const stat = fs.statSync(outputPath);
  const outProbe = probe.durationSec > 0 ? probe : await probeAudioFile(outputPath);

  return {
    filename: outFilename,
    display_name: meta.display_name,
    artist: meta.artist || null,
    title: meta.title || meta.display_name,
    duration_sec: outProbe.durationSec,
    size_bytes: stat.size,
    bitrate_kbps: 128
  };
}

module.exports = {
  cleanDirtyTrackMetadata,
  probeAudioFile,
  transcodeToMp3128
};
