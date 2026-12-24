export const THEMES = {
  newtube:   { name: 'NewTUBE',   primary: '#e00024', bright: '#ff3352', deep: '#9c0018', glow: 'rgba(224,0,36,0.28)' },
  gold:      { name: 'Gold',      primary: '#c5962b', bright: '#f0c869', deep: '#8a6412', glow: 'rgba(197,150,43,0.32)', goldIntro: true },
  purple:    { name: 'Purple',    primary: '#8b5cf6', bright: '#b390ff', deep: '#5b21b6', glow: 'rgba(139,92,246,0.30)' },
  ocean:     { name: 'Ocean',     primary: '#0ea5e9', bright: '#5cc8ff', deep: '#0369a1', glow: 'rgba(14,165,233,0.28)' },
  emerald:   { name: 'Emerald',   primary: '#10b981', bright: '#4ee6b2', deep: '#047857', glow: 'rgba(16,185,129,0.28)' },
  rose:      { name: 'Rose',      primary: '#f43f5e', bright: '#ff7a92', deep: '#be123c', glow: 'rgba(244,63,94,0.28)' },
  sunset:    { name: 'Sunset',    primary: '#f97316', bright: '#ffa559', deep: '#c2410c', glow: 'rgba(249,115,22,0.30)' },
  wallpaper: { name: 'Windows',   primary: '#0078d4', bright: '#47a9ff', deep: '#005a9e', glow: 'rgba(0,120,212,0.28)' },
  google:    { name: 'Google',    primary: '#4285f4', bright: '#ea4335', deep: '#34a853', glow: 'rgba(66,133,244,0.30)', gradient: true }
};

export function resolveTheme(id, windowsAccent) {
  const base = THEMES[id] || THEMES.newtube;
  if (id === 'wallpaper' && windowsAccent) {
    return { ...base, primary: windowsAccent, bright: windowsAccent, glow: hexToRgba(windowsAccent, 0.30) };
  }
  return base;
}

export function hexToRgba(hex, a) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 224;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 36;
  return `rgba(${r},${g},${b},${a})`;
}

export function applyThemeToDom(themeId, isDark, windowsAccent, glassiness, youtubeLook) {
  const t = resolveTheme(themeId, windowsAccent);
  const root = document.documentElement;
  root.dataset.theme = isDark ? 'dark' : 'light';
  root.dataset.accent = themeId;
  root.dataset.ytlook = youtubeLook ? 'true' : 'false';
  root.style.setProperty('--accent', t.primary);
  root.style.setProperty('--accent-bright', t.bright);
  root.style.setProperty('--accent-deep', t.deep);
  root.style.setProperty('--accent-glow', t.glow);
  root.style.setProperty('--glassiness', String(glassiness ?? 0.78));
  root.style.setProperty('--glass-blur', `${Math.round(14 + (1 - (glassiness ?? 0.78)) * 18)}px`);
  root.style.setProperty('--glass-refract', String((glassiness ?? 0.78).toFixed(2)));
  return t;
}
