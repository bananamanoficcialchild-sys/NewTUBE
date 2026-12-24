/**
 * Parallel word-by-word synced lyrics fetcher (mirrors Android MusicLyricsRepository).
 * Queries LRCLIB and falls back cleanly to plain lines with weighted word timings.
 */

function stripTitleNoise(title) {
  return String(title || '')
    .replace(/\s*[\(\[]\s*(official\s*(music\s*)?video|official\s*audio|lyric(s)?\s*video|visualizer|hd|4k|hq|mv|audio|explicit|remastered(\s*\d{4})?|feat\.?[^\)\]]*|ft\.?[^\)\]]*)\s*[\)\]]/gi, '')
    .replace(/\s*[-|–—]\s*(official\s*(music\s*)?video|official\s*audio|lyric(s)?\s*video|visualizer).*$/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function stripArtistNoise(artist) {
  return String(artist || '')
    .replace(/\s*-\s*topic$/i, '')
    .replace(/vevo$/i, '')
    .replace(/\s*official$/i, '')
    .trim();
}

function parseLrcTime(str) {
  const m = str.match(/(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?/);
  if (!m) return null;
  const min = parseInt(m[1], 10);
  const sec = parseInt(m[2], 10);
  const ms = m[3] ? parseInt(m[3].padEnd(3, '0'), 10) : 0;
  return min * 60 + sec + ms / 1000;
}

function parseSyncedLrc(lrcText, durationSec = 0) {
  if (!lrcText) return [];
  const rawLines = lrcText.split(/\r?\n/);
  const lines = [];

  for (const raw of rawLines) {
    const timeMatches = [...raw.matchAll(/\[(\d{1,2}:\d{2}(?:\.\d{1,3})?)\]/g)];
    if (!timeMatches.length) continue;
    const body = raw.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim();
    if (!body) continue;

    // Parse enhanced word-by-word timestamps <mm:ss.xx> if present
    const words = [];
    const enhanced = [...body.matchAll(/<(\d{1,2}:\d{2}(?:\.\d{1,3})?)>\s*([^<]+)/g)];
    let plainText = body;
    if (enhanced.length > 0) {
      plainText = enhanced.map((e) => e[2].trim()).filter(Boolean).join(' ');
      for (const e of enhanced) {
        const t = parseLrcTime(e[1]);
        const w = e[2].trim();
        if (t !== null && w) words.push({ text: w, start: t, end: t + 0.35 });
      }
      for (let i = 0; i < words.length - 1; i++) {
        words[i].end = Math.max(words[i].start + 0.08, words[i + 1].start);
      }
    }

    for (const tm of timeMatches) {
      const start = parseLrcTime(tm[1]);
      if (start !== null) {
        lines.push({ start, end: start + 4, text: plainText, words });
      }
    }
  }

  lines.sort((a, b) => a.start - b.start);
  for (let i = 0; i < lines.length; i++) {
    const nextStart = i + 1 < lines.length ? lines[i + 1].start : (durationSec || lines[i].start + 4);
    lines[i].end = Math.max(lines[i].start + 0.8, Math.min(nextStart, lines[i].start + 12));
    if (!lines[i].words.length) {
      // Weighted word timing resolver (matches Android KaraokeLyricsView fallback)
      const tokens = lines[i].text.split(/\s+/).filter(Boolean);
      const weights = tokens.map((w) => Math.max(1.2, w.replace(/[^a-z0-9]/gi, '').length + 0.6));
      const totalW = weights.reduce((a, b) => a + b, 0) || 1;
      const lineDur = Math.max(0.6, lines[i].end - lines[i].start - 0.15);
      let cursor = lines[i].start;
      lines[i].words = tokens.map((tok, idx) => {
        const d = lineDur * (weights[idx] / totalW);
        const word = { text: tok, start: cursor, end: cursor + d };
        cursor += d;
        return word;
      });
    } else {
      lines[i].words[lines[i].words.length - 1].end = Math.max(
        lines[i].words[lines[i].words.length - 1].start + 0.2,
        lines[i].end
      );
    }
  }
  return lines;
}

async function fetchJson(url, timeoutMs = 5500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'NewTube-Windows/1.17.25' }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLyrics(rawTitle, rawArtist, durationSec = 0) {
  let artist = stripArtistNoise(rawArtist);
  let title = stripTitleNoise(rawTitle);

  // Split "Artist - Title" video titles cleanly
  if (title.includes(' - ')) {
    const parts = title.split(' - ');
    if (parts.length === 2 && parts[0].length < 40) {
      artist = parts[0].trim();
      title = parts[1].trim();
    }
  }

  const params = new URLSearchParams({
    track_name: title,
    artist_name: artist
  });
  if (durationSec > 10) params.set('duration', String(Math.round(durationSec)));

  const searchParams = new URLSearchParams({ q: `${artist} ${title}`.trim() });

  // Run exact get + fuzzy search in parallel (no sequential waterfall lag)
  const [exact, searchList] = await Promise.all([
    fetchJson(`https://lrclib.net/api/get?${params.toString()}`),
    fetchJson(`https://lrclib.net/api/search?${searchParams.toString()}`)
  ]);

  let best = exact?.syncedLyrics ? exact : null;
  if (!best && Array.isArray(searchList)) {
    const scored = searchList
      .filter((item) => item && item.syncedLyrics)
      .map((item) => {
        let score = 0;
        const durDiff = durationSec > 10 && item.duration ? Math.abs(item.duration - durationSec) : 0;
        if (durDiff <= 3) score += 5;
        else if (durDiff <= 10) score += 3;
        else if (durDiff > 25) score -= 5;
        const tLow = (item.trackName || '').toLowerCase();
        const aLow = (item.artistName || '').toLowerCase();
        if (tLow === title.toLowerCase()) score += 5;
        else if (tLow.includes(title.toLowerCase())) score += 2;
        if (artist && aLow.includes(artist.toLowerCase())) score += 3;
        return { item, score };
      })
      .sort((a, b) => b.score - a.score);
    if (scored.length > 0 && scored[0].score >= 0) best = scored[0].item;
  }

  if (!best || !best.syncedLyrics) {
    return { found: false, synced: false, lines: [], source: 'none' };
  }

  return {
    found: true,
    synced: true,
    source: 'LRCLIB',
    trackName: best.trackName,
    artistName: best.artistName,
    lines: parseSyncedLrc(best.syncedLyrics, durationSec || best.duration || 0)
  };
}

module.exports = { fetchLyrics };
