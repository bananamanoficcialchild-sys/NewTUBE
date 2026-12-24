export const ANIMATION_STYLES = {
  liquid:  { label: 'Liquid Glass', curve: 'cubic-bezier(0.16, 1.0, 0.30, 1.0)', bounce: 'cubic-bezier(0.18, 1.18, 0.28, 1.0)', dur: 320 },
  silky:   { label: 'Silky',        curve: 'cubic-bezier(0.22, 0.85, 0.24, 1.0)', bounce: 'cubic-bezier(0.22, 0.92, 0.28, 1.0)', dur: 390 },
  snappy:  { label: 'Snappy',       curve: 'cubic-bezier(0.20, 0.0, 0.0, 1.0)',   bounce: 'cubic-bezier(0.20, 1.04, 0.30, 1.0)', dur: 190 },
  playful: { label: 'Playful',      curve: 'cubic-bezier(0.18, 1.24, 0.32, 1.0)', bounce: 'cubic-bezier(0.16, 1.38, 0.28, 1.0)', dur: 360 },
  minimal: { label: 'Minimal',      curve: 'cubic-bezier(0.25, 0.0, 0.25, 1.0)',  bounce: 'cubic-bezier(0.25, 0.0, 0.25, 1.0)',  dur: 120 }
};

export function applyMotionStyle(styleId, strength = 1.0) {
  const s = ANIMATION_STYLES[styleId] || ANIMATION_STYLES.liquid;
  const root = document.documentElement;
  const mult = strength <= 0.01 ? 0 : Math.max(0.35, Math.min(1.5, strength));
  root.style.setProperty('--ease', s.curve);
  root.style.setProperty('--ease-bounce', s.bounce);
  root.style.setProperty('--dur', `${Math.round(s.dur * mult)}ms`);
  root.style.setProperty('--dur-fast', `${Math.round(Math.max(70, s.dur * 0.55) * mult)}ms`);
  root.style.setProperty('--motion-strength', String(strength));
}
