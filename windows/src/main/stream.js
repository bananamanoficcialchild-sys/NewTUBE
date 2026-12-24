const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const CACHE_TTL_MS = 20 * 60 * 1000;
const streamCache = new Map();

function resolveYtDlpPath() {
  const candidates = [];
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'bin', 'yt-dlp.exe'));
  }
  candidates.push(path.join(__dirname, '../../assets/bin/yt-dlp.exe'));
  candidates.push(path.join(process.cwd(), 'assets/bin/yt-dlp.exe'));
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {}
  }
  return 'yt-dlp';
}

function runYtDlpJson(videoId) {
  return new Promise((resolve, reject) => {
    const bin = resolveYtDlpPath();
    const url = `https://www.youtube.com/watch?v=${videoId}`;
    execFile(
      bin,
      ['--no-warnings', '--no-playlist', '--dump-single-json', '--skip-download', url],
      { maxBuffer: 25 * 1024 * 1024, timeout: 22000, windowsHide: true },
      (err, stdout, stderr) => {
        if (err && !stdout) {
          return reject(new Error(stderr?.trim() || err.message));
        }
        try {
          resolve(JSON.parse(stdout));
        } catch (parseErr) {
          reject(new Error(`Failed to parse stream JSON: ${parseErr.message}`));
        }
      }
    );
  });
}

function pickBestAudio(formats) {
  const audios = formats.filter(
    (f) => f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none') && f.protocol === 'https' && f.url
  );
  if (!audios.length) return null;

  const isOriginal = (f) => {
    const note = `${f.format_note || ''} ${f.language_preference ?? ''}`.toLowerCase();
    return f.language_preference >= 10 || note.includes('original') || (!note.includes('dubbed') && !note.includes('descriptive'));
  };

  // Prefer m4a (AAC) or webm (Opus) original audio, highest bitrate
  const score = (f) => {
    let s = 0;
    if (isOriginal(f)) s += 1000;
    if (f.ext === 'm4a') s += 180;
    else if (f.ext === 'webm') s += 140;
    if ((f.format_note || '').toLowerCase().includes('dubbed')) s -= 800;
    if ((f.language || '').toLowerCase().startsWith('en')) s += 40;
    s += Math.min(300, Math.round(f.abr || f.tbr || 0));
    return s;
  };

  return audios.sort((a, b) => score(b) - score(a))[0];
}

function pickVideoQualities(formats) {
  const videos = formats.filter(
    (f) => f.vcodec && f.vcodec !== 'none' && f.protocol === 'https' && f.url && f.height
  );
  const byHeight = new Map();
  for (const v of videos) {
    const h = Number(v.height);
    if (!h) continue;
    const isH264 = (v.vcodec || '').startsWith('avc1');
    const score = (isH264 ? 10000 : (v.ext === 'mp4' ? 5000 : 1000)) + (v.fps || 30) * 10 + (v.tbr || 0) / 1000;
    const prev = byHeight.get(h);
    if (!prev || score > prev._score) {
      byHeight.set(h, {
        height: h,
        label: `${h}p`,
        ext: v.ext || 'mp4',
        vcodec: v.vcodec || '',
        fps: v.fps || 30,
        filesize: v.filesize || v.filesize_approx || 0,
        url: v.url,
        _score: score
      });
    }
  }
  return [...byHeight.values()]
    .sort((a, b) => b.height - a.height)
    .map(({ _score, ...rest }) => rest);
}

function pickCaptionTracks(info) {
  const tracks = [];
  const addFromMap = (map, isAuto) => {
    if (!map) return;
    const preferred = ['en', 'en-US', 'en-GB', 'en-orig'];
    const keys = [...new Set([...preferred.filter((k) => map[k]), ...Object.keys(map).slice(0, 10)])];
    for (const lang of keys) {
      const entries = map[lang];
      if (!Array.isArray(entries)) continue;
      const json3 = entries.find((e) => e.ext === 'json3' && e.url);
      if (json3) {
        tracks.push({
          lang,
          name: isAuto ? `${lang} (auto)` : lang,
          auto: isAuto,
          url: json3.url
        });
      }
    }
  };
  addFromMap(info.subtitles, false);
  addFromMap(info.automatic_captions, true);
  return tracks.slice(0, 12);
}

async function resolvePlaybackStream(videoId, maxHeight = 1080) {
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return { ok: false, error: 'Invalid video ID' };
  }

  const cached = streamCache.get(videoId);
  let data = null;
  if (cached && (Date.now() - cached.at) < CACHE_TTL_MS) {
    data = cached.data;
  } else {
    try {
      const info = await runYtDlpJson(videoId);
      const formats = info.formats || [];
      const muxed = formats.filter((f) => f.vcodec !== 'none' && f.acodec !== 'none' && f.protocol === 'https' && f.url);
      const qualities = pickVideoQualities(formats);
      const audio = pickBestAudio(formats);
      const captions = pickCaptionTracks(info);

      data = {
        ok: true,
        id: videoId,
        title: info.title || '',
        author: info.uploader || info.channel || '',
        duration: info.duration || 0,
        muxedUrl: muxed.sort((a, b) => (b.height || 0) - (a.height || 0))[0]?.url || '',
        audioUrl: audio?.url || '',
        audioExt: audio?.ext || '',
        audioBitrate: Math.round(audio?.abr || 0),
        qualities,
        captions
      };
      streamCache.set(videoId, { at: Date.now(), data });
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  const target = data.qualities.find((q) => q.height <= maxHeight) || data.qualities[data.qualities.length - 1] || null;
  if (!target && !data.muxedUrl) {
    return { ok: false, error: 'No playable HTTPS stream found' };
  }

  return {
    ok: true,
    id: videoId,
    title: data.title,
    author: data.author,
    duration: data.duration,
    videoUrl: target?.url || data.muxedUrl,
    audioUrl: target?.url ? data.audioUrl : '',
    activeQuality: target?.label || 'auto',
    qualities: data.qualities,
    captions: data.captions
  };
}

async function fetchCaptionCues(url) {
  if (!url || !/^https?:\/\//.test(url)) return [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return [];
    const j = await res.json();
    const events = j.events || [];
    const cues = [];
    for (const ev of events) {
      if (!ev.segs || !Array.isArray(ev.segs)) continue;
      const text = ev.segs
        .map((s) => s.utf8 || '')
        .join('')
        .replace(/[\u200B-\u200F\uFEFF]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!text) continue;
      const start = (ev.tStartMs || 0) / 1000;
      const dur = Math.max(0.8, (ev.dDurationMs || 2500) / 1000);
      cues.push({ start, end: start + dur, text });
    }
    return cues;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { resolveYtDlpPath, resolvePlaybackStream, fetchCaptionCues };
