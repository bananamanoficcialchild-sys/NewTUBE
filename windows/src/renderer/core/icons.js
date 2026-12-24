/**
 * Exact Android stmobile vector icons converted directly from
 * smarttubetv/src/stmobile/res/drawable/ic_*.xml into SVGs.
 */
const rawIcons = import.meta.glob('../../../assets/icons/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default'
});

const MAP = {};
for (const [p, svg] of Object.entries(rawIcons)) {
  const name = p.split('/').pop().replace(/\.svg$/, '');
  MAP[name] = svg;
}

export function icon(name, cls = '') {
  const svg = MAP[name] || '';
  if (!svg) return '';
  if (!cls) return svg;
  return svg.replace('<svg ', `<svg class="${cls}" `);
}
