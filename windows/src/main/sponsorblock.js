const SB_API = 'https://sponsor.ajay.app/api/skipSegments';
const RYD_API = 'https://returnyoutubedislikeapi.com/votes';

const SEGMENT_COLORS = {
  sponsor: '#00d400',
  selfpromo: '#ffff00',
  interaction: '#cc00ff',
  intro: '#00ffff',
  outro: '#0202ed',
  preview: '#008fd6',
  music_offtopic: '#ff9900',
  filler: '#7300ff'
};

async function fetchJson(url, timeoutMs = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getSponsorSegments(videoId) {
  if (!videoId) return [];
  const categories = encodeURIComponent(JSON.stringify(Object.keys(SEGMENT_COLORS)));
  const data = await fetchJson(`${SB_API}?videoID=${encodeURIComponent(videoId)}&categories=${categories}`);
  if (!Array.isArray(data)) return [];
  return data.map((s) => ({
    uuid: s.UUID,
    start: s.segment?.[0] ?? 0,
    end: s.segment?.[1] ?? 0,
    category: s.category || 'sponsor',
    color: SEGMENT_COLORS[s.category] || '#00d400',
    label: formatCategory(s.category)
  })).filter((s) => s.end > s.start);
}

function formatCategory(cat) {
  const map = {
    sponsor: 'Sponsor',
    selfpromo: 'Self-Promo',
    interaction: 'Interaction',
    intro: 'Intro',
    outro: 'Outro',
    preview: 'Recap',
    music_offtopic: 'Non-Music',
    filler: 'Tangent'
  };
  return map[cat] || 'Segment';
}

async function getDislikes(videoId) {
  if (!videoId) return null;
  const data = await fetchJson(`${RYD_API}?videoId=${encodeURIComponent(videoId)}`);
  if (!data || typeof data.dislikes !== 'number') return null;
  return {
    likes: data.likes,
    dislikes: data.dislikes,
    rating: data.rating
  };
}

module.exports = { getSponsorSegments, getDislikes, SEGMENT_COLORS };
