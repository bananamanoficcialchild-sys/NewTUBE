import { icon } from './core/icons.js';
import { GlassShaderOverlay } from './gl/glassShader.js';
import { uiSounds } from './audio/uiSounds.js';
import { applyThemeToDom, resolveTheme } from './core/themes.js';
import { applyMotionStyle } from './core/motion.js';
import { playIntro } from './components/IntroOverlay.js';
import { openDownloadSheet } from './components/DownloadSheet.js';
import { renderSettingsView } from './components/SettingsView.js';
import { mountVideoPlayer } from './components/VideoPlayer.js';
import { mountShortPlayer } from './components/ShortsView.js';

const LOGO_VIDEO_SVG = `<svg viewBox="0 0 38 26"><path fill-rule="evenodd" d="M7 0h24a7 7 0 017 7v12a7 7 0 01-7 7H7a7 7 0 01-7-7V7a7 7 0 017-7zm8 7.5v11l10-5.5-10-5.5z"/></svg>`;
const LOGO_MUSIC_SVG = `<svg viewBox="0 0 28 28"><circle cx="14" cy="14" r="13"/><circle cx="14" cy="14" r="8" fill="var(--bg)"/><path d="M12 10.5l6.5 3.5-6.5 3.5z" fill="currentColor"/></svg>`;
const LOGO_EXPLORE_SVG = `<svg viewBox="0 0 28 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M3 5h22M3 12h22M3 19h22"/></svg>`;

const EXPLORE_CATS = [
  { id: 'trending', label: 'Trending', ico: 'ic_mobile_explore' },
  { id: 'music', label: 'Music', ico: 'ic_short_music' },
  { id: 'gaming', label: 'Gaming', ico: 'ic_nav_shorts_outline' },
  { id: 'sports', label: 'Sports', ico: 'ic_watch_thumb_up_outline' },
  { id: 'live', label: 'Live', ico: 'ic_mobile_cast' },
  { id: 'news', label: 'News', ico: 'ic_settings_feeds' },
  { id: 'kids', label: 'Kids', ico: 'ic_nav_you_outline' },
  { id: 'podcasts', label: 'Podcasts', ico: 'ic_player_audio_track' }
];

const state = {
  settings: null,
  sysInfo: null,
  auth: { signedIn: false, account: null },
  library: { history: [], watchLater: [], liked: [], subscriptions: [] },
  tab: 'home',
  musicMode: false,
  exploreOpen: false,
  routeStack: [],
  shortsList: [],
  shortIdx: 0,
  sleepTimerEnd: 0,
  sleepInterval: null,
  activePlayer: null,
  activeShort: null
};

function destroyActiveMedia() {
  if (state.activePlayer) { state.activePlayer.destroy(); state.activePlayer = null; }
  if (state.activeShort) { state.activeShort.destroy(); state.activeShort = null; }
}

const mainEl = document.getElementById('app-main');
const glCanvas = document.getElementById('gl-canvas');
const glass = new GlassShaderOverlay(glCanvas);

function showToast(msg) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 220ms'; setTimeout(() => el.remove(), 240); }, 2600);
}

function effectiveIsDark() {
  const mode = state.settings?.appearanceMode || 'system';
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return Boolean(state.sysInfo?.isDark);
}

function effectiveTier() {
  const pref = state.settings?.performanceTier || 'auto';
  return pref === 'auto' ? (state.sysInfo?.hardware?.tier || 'balanced') : pref;
}

function syncVisuals() {
  const s = state.settings;
  const isDark = effectiveIsDark();
  const theme = applyThemeToDom(s.theme, isDark, state.sysInfo?.accentColor, s.glassiness, s.youtubeIdenticalLook);
  applyMotionStyle(s.animationStyle, s.animationStrength);
  uiSounds.configure(s.uiSoundsEnabled, s.uiSoundVolume);
  glass.setConfig({
    enabled: s.ripplesEnabled && !s.youtubeIdenticalLook,
    glassiness: s.glassiness,
    strength: s.animationStrength,
    isDark,
    accentHex: theme.primary,
    tier: effectiveTier()
  });
  syncNavLayout();
  renderLogo();
}

function syncNavLayout() {
  const nav = document.getElementById('main-nav');
  const mode = state.settings?.navMode || 'auto';
  const useBottom = mode === 'bottom' || (mode === 'auto' && window.innerWidth < 960);
  nav.classList.toggle('nav-bottom', useBottom);
  nav.classList.toggle('nav-rail', !useBottom);
  document.body.classList.toggle('nav-is-bottom', useBottom);
  requestAnimationFrame(positionNavIndicator);
}

function positionNavIndicator() {
  const nav = document.getElementById('main-nav');
  const active = nav.querySelector('.nav-item.active');
  const ind = document.getElementById('nav-indicator');
  if (!active || !ind) return;
  ind.style.width = `${active.offsetWidth}px`;
  ind.style.height = `${active.offsetHeight}px`;
  ind.style.transform = `translate(${active.offsetLeft - 5}px, ${active.offsetTop - 5}px)`;
}

function renderLogo() {
  const el = document.getElementById('logo-icon');
  el.innerHTML = state.exploreOpen
    ? icon('ic_mobile_menu_lines')
    : (state.musicMode ? icon('ic_mobile_top_bar_music_logo') : icon('ic_mobile_top_bar_logo'));
  document.getElementById('music-badge-btn').classList.toggle('hidden', !state.musicMode);
}

function syncNavIcons() {
  document.querySelectorAll('#main-nav .nav-item').forEach((btn) => {
    const active = btn.classList.contains('active');
    const holder = btn.querySelector('.nav-ico');
    if (!holder) return;
    if (btn.dataset.tab === 'you' && state.auth.account?.avatar) {
      holder.innerHTML = `<img src="${esc(state.auth.account.avatar)}" alt="" />`;
      return;
    }
    const name = active ? holder.dataset.icoOn : holder.dataset.icoOff;
    holder.innerHTML = icon(name);
  });
}

function setHeaderSub(title = '', showBack = false) {
  const back = document.getElementById('back-btn');
  const pt = document.getElementById('page-title');
  back.classList.toggle('hidden', !showBack);
  pt.classList.toggle('hidden', !title);
  pt.textContent = title;
}

async function updateSettings(patch, skipRepaint = false) {
  state.settings = await window.newtube.settings.update(patch);
  syncVisuals();
  if (!skipRepaint && state.tab === 'home' && patch.navMode) syncNavLayout();
}

// ─── Navigation & Logo Interactions ──────────────────────────
function wireChrome() {
  document.getElementById('win-min').onclick = () => window.newtube.window.minimize();
  document.getElementById('win-max').onclick = () => window.newtube.window.toggleMaximize();
  document.getElementById('win-close').onclick = () => window.newtube.window.close();

  document.getElementById('settings-quick-btn').onclick = () => {
    uiSounds.play('navTab');
    openSettings();
  };
  document.getElementById('back-btn').onclick = () => {
    uiSounds.play('navigateBack');
    const prev = state.routeStack.pop();
    if (prev) prev();
    else switchTab('home');
  };
  document.getElementById('music-badge-btn').onclick = () => toggleMusicMode();

  // Logo click = Music Mode (ripple + 3D morph) • Hold = Explore (3-line morph)
  const logoBtn = document.getElementById('logo-btn');
  let holdTimer = null;
  let held = false;
  logoBtn.addEventListener('pointerdown', () => {
    held = false;
    holdTimer = setTimeout(() => {
      held = true;
      uiSounds.play('longPress');
      toggleExplore();
    }, 420);
  });
  const clearHold = () => { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } };
  logoBtn.addEventListener('pointerleave', clearHold);
  logoBtn.addEventListener('pointerup', () => {
    clearHold();
    if (!held) {
      if (state.exploreOpen) toggleExplore();
      else toggleMusicMode();
    }
  });

  document.getElementById('back-btn').innerHTML = icon('ic_mobile_back_arrow');
  document.getElementById('search-ico').innerHTML = icon('ic_mobile_search');
  document.getElementById('refresh-btn').innerHTML = icon('ic_player_replay');
  document.getElementById('settings-quick-btn').innerHTML = icon('ic_mobile_settings');
  document.getElementById('refresh-btn').onclick = () => {
    uiSounds.play('liquidRefreshSnap');
    if (state.tab === 'home') loadHome();
    else if (state.tab === 'subs') loadSubs();
    else if (state.tab === 'shorts') loadShorts();
    else if (state.tab === 'you') loadYou();
  };
  syncNavIcons();

  // Explore drawer (exact Android icons)
  const exploreGrid = document.getElementById('explore-grid');
  exploreGrid.innerHTML = EXPLORE_CATS.map((c) => `
    <button class="explore-chip" data-cat="${c.id}">${icon(c.ico)}<span>${c.label}</span></button>
  `).join('');
  exploreGrid.querySelectorAll('[data-cat]').forEach((btn) => {
    btn.onclick = () => {
      uiSounds.play('menuRow');
      toggleExplore(false);
      openExploreCategory(btn.dataset.cat);
    };
  });

  // Search
  const searchInput = document.getElementById('search-input');
  const clearBtn = document.getElementById('search-clear');
  searchInput.oninput = () => clearBtn.classList.toggle('hidden', !searchInput.value);
  clearBtn.onclick = () => { searchInput.value = ''; clearBtn.classList.add('hidden'); searchInput.focus(); };
  searchInput.onkeydown = (e) => {
    if (e.key === 'Enter' && searchInput.value.trim()) {
      uiSounds.play('searchAction');
      openSearch(searchInput.value.trim());
    }
  };

  // Bottom pill / Left rail nav items
  document.querySelectorAll('#main-nav .nav-item').forEach((btn) => {
    btn.onclick = () => {
      uiSounds.play('navTab');
      switchTab(btn.dataset.tab);
    };
  });

  // Global Huygens V-wake ripples
  window.addEventListener('pointerdown', (e) => glass.pointerDown(e.clientX, e.clientY));
  window.addEventListener('pointermove', (e) => glass.pointerMove(e.clientX, e.clientY));
  window.addEventListener('pointerup', () => glass.pointerUp());
  window.addEventListener('resize', syncNavLayout);

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key === '/') { e.preventDefault(); searchInput.focus(); }
    if (e.key === 'F5' || (e.ctrlKey && e.key.toLowerCase() === 'r')) {
      e.preventDefault();
      document.getElementById('refresh-btn').click();
    }
    if (e.key === 'Escape' && state.exploreOpen) toggleExplore(false);
    if (document.body.classList.contains('in-shorts')) {
      if (e.key === 'ArrowDown' || e.key === 'j') advanceShort(1);
      if (e.key === 'ArrowUp' || e.key === 'k') advanceShort(-1);
    }
  });
}

function toggleExplore(force) {
  state.exploreOpen = typeof force === 'boolean' ? force : !state.exploreOpen;
  document.getElementById('explore-drawer').classList.toggle('hidden', !state.exploreOpen);
  const logoBtn = document.getElementById('logo-btn');
  logoBtn.classList.remove('morphing');
  void logoBtn.offsetWidth;
  logoBtn.classList.add('morphing');
  renderLogo();
}

function toggleMusicMode() {
  state.musicMode = !state.musicMode;
  uiSounds.play('musicModeSwitch');
  const ripple = document.getElementById('music-ripple');
  ripple.classList.remove('active');
  void ripple.offsetWidth;
  ripple.classList.add('active');
  const logoBtn = document.getElementById('logo-btn');
  logoBtn.classList.remove('morphing');
  void logoBtn.offsetWidth;
  logoBtn.classList.add('morphing');
  renderLogo();
  showToast(state.musicMode ? 'Music Mode enabled' : 'Back to Video Mode');
  if (state.tab === 'home') loadHome();
  else switchTab('home');
}

function switchTab(tab) {
  destroyActiveMedia();
  state.tab = tab;
  state.routeStack = [];
  document.body.classList.toggle('in-shorts', tab === 'shorts');
  document.getElementById('main-nav').classList.toggle('shorts-hidden', tab === 'shorts');
  document.querySelectorAll('#main-nav .nav-item').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  syncNavIcons();
  positionNavIndicator();
  setHeaderSub('', false);
  mainEl.scrollTop = 0;

  if (tab === 'home') loadHome();
  else if (tab === 'shorts') loadShorts();
  else if (tab === 'subs') loadSubs();
  else if (tab === 'you') loadYou();
}

// ─── Reusable Card Renderer ──────────────────────────────────
function renderCard(v, opts = {}) {
  const cls = opts.music ? 'video-card music-card' : (opts.short ? 'video-card short-card' : 'video-card');
  return `
    <div class="${cls}" data-vid="${esc(v.id)}" data-is-short="${Boolean(v.isShort)}" data-author-id="${esc(v.authorId || '')}">
      <div class="thumb-wrap">
        <img src="${esc(v.thumbnail)}" loading="lazy" alt="" />
        ${v.duration && !opts.short ? `<span class="duration-badge">${esc(v.duration)}</span>` : ''}
        ${v.isMix ? `<span class="mix-badge">Mix</span>` : ''}
      </div>
      <div class="card-meta">
        ${!opts.short && v.avatar ? `<img class="card-avatar" src="${esc(v.avatar)}" loading="lazy" alt="" />` : ''}
        <div style="min-width:0;flex:1">
          <div class="card-title">${esc(v.title)}</div>
          <div class="card-sub">${esc([v.author, v.views].filter(Boolean).join(' • '))}</div>
        </div>
        ${!opts.short ? `<button class="card-more" data-more="${esc(v.id)}" title="Download / More">${icon('ic_mobile_more_vert')}</button>` : ''}
      </div>
    </div>`;
}

function wireCards(scope, list) {
  const byId = new Map(list.map((x) => [x.id, x]));
  scope.querySelectorAll('.video-card').forEach((card) => {
    const vid = card.dataset.vid;
    const item = byId.get(vid);
    if (!item) return;
    card.onclick = () => {
      uiSounds.play('click');
      if (card.dataset.isShort === 'true') {
        const shorts = list.filter((x) => x.isShort);
        openShortsList(shorts.length ? shorts : [item], Math.max(0, shorts.findIndex((x) => x.id === vid)));
      } else {
        openWatch(item);
      }
    };
    const moreBtn = card.querySelector('.card-more');
    if (moreBtn) {
      moreBtn.onclick = (e) => {
        e.stopPropagation();
        uiSounds.play('menuRow');
        openDownloadSheet(item, state.settings, showToast);
      };
    }
    card.oncontextmenu = (e) => {
      e.preventDefault();
      uiSounds.play('longPress');
      openDownloadSheet(item, state.settings, showToast);
    };
  });
}

function showSkeleton() {
  mainEl.innerHTML = `<div class="loading-grid">${'<div class="skeleton"></div>'.repeat(8)}</div>`;
}

// ─── Views ───────────────────────────────────────────────────
async function loadHome() {
  showSkeleton();
  const res = await window.newtube.yt.home(state.musicMode);
  if (state.tab !== 'home') return;
  const videos = res.videos || [];
  const shorts = res.shorts || [];

  if (!videos.length && !shorts.length) {
    mainEl.innerHTML = `<div class="empty-state"><h3>Could not load feed</h3><p>${esc(res.error || 'Check your internet connection and try again.')}</p></div>`;
    return;
  }

  mainEl.innerHTML = `
    <div class="section-header"><h1 class="section-title">${state.musicMode ? 'Music & Mixes' : 'Home'}</h1></div>
    <div class="${state.musicMode ? 'music-grid' : 'video-grid'}" id="home-videos">
      ${videos.map((v) => renderCard(v, { music: state.musicMode })).join('')}
    </div>
    ${!state.musicMode && shorts.length ? `
      <div class="section-header"><h2 class="section-title">Shorts</h2></div>
      <div class="shorts-shelf-grid" id="home-shorts">
        ${shorts.slice(0, 10).map((s) => renderCard(s, { short: true })).join('')}
      </div>` : ''}`;
  wireCards(mainEl, [...videos, ...shorts]);
}

async function openExploreCategory(cat) {
  state.routeStack.push(() => loadHome());
  document.body.classList.remove('in-shorts');
  document.getElementById('main-nav').classList.remove('shorts-hidden');
  setHeaderSub(EXPLORE_CATS.find((c) => c.id === cat)?.label || 'Explore', true);
  showSkeleton();
  const res = await window.newtube.yt.explore(cat);
  const videos = res.videos || [];
  mainEl.innerHTML = `<div class="video-grid">${videos.map((v) => renderCard(v)).join('')}</div>`;
  wireCards(mainEl, videos);
}

async function openSearch(query) {
  state.routeStack.push(() => switchTab(state.tab));
  document.body.classList.remove('in-shorts');
  document.getElementById('main-nav').classList.remove('shorts-hidden');
  setHeaderSub(`Search: ${query}`, true);
  showSkeleton();
  const res = await window.newtube.yt.search(query);
  const videos = res.videos || [];
  const shorts = (res.shorts || []).map((s) => ({ ...s, fromSearch: true }));
  mainEl.innerHTML = `
    ${shorts.length ? `
      <div class="section-header"><h2 class="section-title">Shorts</h2></div>
      <div class="shorts-shelf-grid">${shorts.slice(0, 8).map((s) => renderCard(s, { short: true })).join('')}</div>` : ''}
    <div class="section-header"><h2 class="section-title">Results</h2></div>
    <div class="video-grid">${videos.map((v) => renderCard(v)).join('')}</div>`;
  wireCards(mainEl, [...videos, ...shorts]);
}

async function loadSubs() {
  showSkeleton();
  const res = await window.newtube.yt.subs();
  if (state.tab !== 'subs') return;
  if (!res.signedIn) {
    mainEl.innerHTML = `
      <div class="empty-state">
        <h3>Sign in to see your Subscriptions</h3>
        <p style="margin-bottom:18px">Use safe Google TV-code sign-in inside Settings → Account.</p>
        <button class="btn-primary" id="subs-go-signin">Open Account Settings</button>
      </div>`;
    mainEl.querySelector('#subs-go-signin').onclick = () => openSettings();
    return;
  }
  const channels = res.channels || [];
  const videos = res.videos || [];
  mainEl.innerHTML = `
    ${channels.length ? `<div class="channels-row">${channels.map((c) => `
      <button class="channel-circle" data-ch="${esc(c.id)}">
        <img src="${esc(c.avatar)}" alt="" /><span>${esc(c.name)}</span>
      </button>`).join('')}</div>` : ''}
    <div class="section-header"><h1 class="section-title">Subscriptions</h1></div>
    <div class="video-grid">${videos.map((v) => renderCard(v)).join('')}</div>`;
  wireCards(mainEl, videos);
  mainEl.querySelectorAll('[data-ch]').forEach((b) => {
    b.onclick = () => openChannel(b.dataset.ch);
  });
}

async function loadYou() {
  const lib = await window.newtube.library.get();
  const dls = await window.newtube.downloads.list();
  state.library = lib;
  mainEl.innerHTML = `
    <div class="glass-panel you-profile-card">
      <div class="you-profile-left">
        <div class="you-logo-circle">${state.auth.account?.avatar ? `<img src="${esc(state.auth.account.avatar)}" style="width:100%;height:100%;border-radius:50%;object-fit:cover" alt=""/>` : icon('ic_mobile_top_bar_logo')}</div>
        <div>
          <div style="font-size:17px;font-weight:650">${esc(state.auth.account?.name || 'NewTUBE')}</div>
          <div class="card-sub">${esc(state.auth.account?.handle || 'Your account')}</div>
        </div>
      </div>
      <span class="you-menu-right">${icon('ic_chevron_right')}</span>
    </div>

    <div class="glass-panel you-menu-card">
      <button class="you-menu-row" id="you-row-history">
        <span class="you-menu-left">${icon('ic_nav_history')}<span>History</span></span>
        <span class="you-menu-right"><span>${lib.history.length}</span>${icon('ic_chevron_right')}</span>
      </button>
      <button class="you-menu-row" id="you-row-downloads">
        <span class="you-menu-left">${icon('ic_nav_downloads')}<span>Downloads</span></span>
        <span class="you-menu-right"><span>${dls.length}</span>${icon('ic_chevron_right')}</span>
      </button>
      <button class="you-menu-row" id="you-row-playlists">
        <span class="you-menu-left">${icon('ic_player_playlist_add')}<span>Watch Later</span></span>
        <span class="you-menu-right"><span>${lib.watchLater.length}</span>${icon('ic_chevron_right')}</span>
      </button>
      <button class="you-menu-row" id="you-row-settings">
        <span class="you-menu-left">${icon('ic_mobile_settings')}<span>Settings</span></span>
        <span class="you-menu-right">${icon('ic_chevron_right')}</span>
      </button>
    </div>

    ${lib.history.length ? `<div class="section-header"><h2 class="section-title">Recent History</h2></div><div class="video-grid">${lib.history.slice(0, 8).map((v) => renderCard(v)).join('')}</div>` : ''}
    ${dls.length ? `<div class="section-header"><h2 class="section-title">Downloads</h2><button class="btn-glass" id="you-open-dl">Open Folder</button></div>
      <div class="glass-panel" style="padding:8px 18px">${dls.map((d) => `
      <div class="settings-row">
        <div><div class="row-title">${esc(d.title)}</div><div class="row-desc">${esc(d.status)} • ${Math.round(d.progress || 0)}% ${state.settings.nerdStuffEnabled ? `• ${d.format?.toUpperCase()}` : ''}</div></div>
        <button class="btn-glass" data-rm-dl="${esc(d.downloadId)}">Remove</button>
      </div>`).join('')}</div>` : ''}`;
  mainEl.querySelector('#you-row-settings').onclick = () => openSettings();
  mainEl.querySelector('#you-row-downloads').onclick = () => openLibrarySubView('downloads');
  mainEl.querySelector('#you-row-history').onclick = () => openLibrarySubView('history');
  mainEl.querySelector('#you-row-playlists').onclick = () => openLibrarySubView('watchLater');
  const openDlBtn = mainEl.querySelector('#you-open-dl');
  if (openDlBtn) openDlBtn.onclick = () => window.newtube.downloads.openFolder();
  mainEl.querySelectorAll('[data-rm-dl]').forEach((b) => {
    b.onclick = async () => { await window.newtube.downloads.remove(b.dataset.rmDl); loadYou(); };
  });
  wireCards(mainEl, [...lib.history, ...lib.watchLater]);
}

async function openLibrarySubView(kind) {
  destroyActiveMedia();
  state.routeStack.push(() => loadYou());
  const lib = await window.newtube.library.get();
  const dls = await window.newtube.downloads.list();
  state.library = lib;
  if (kind === 'history') {
    setHeaderSub('History', true);
    mainEl.innerHTML = lib.history.length
      ? `<div class="video-grid">${lib.history.map((v) => renderCard(v)).join('')}</div>`
      : `<div class="empty-state"><h3>No watch history yet</h3><p>Videos you watch will appear here.</p></div>`;
    wireCards(mainEl, lib.history);
  } else if (kind === 'watchLater') {
    setHeaderSub('Watch Later', true);
    mainEl.innerHTML = lib.watchLater.length
      ? `<div class="video-grid">${lib.watchLater.map((v) => renderCard(v)).join('')}</div>`
      : `<div class="empty-state"><h3>Watch Later is empty</h3><p>Click "Watch Later" on any video to save it here.</p></div>`;
    wireCards(mainEl, lib.watchLater);
  } else {
    setHeaderSub('Downloads', true);
    mainEl.innerHTML = `
      <div class="section-header"><h2 class="section-title">Downloads (${dls.length})</h2>
        <button class="btn-glass" id="sub-open-dl">Open Folder</button>
      </div>
      ${dls.length ? `<div class="glass-panel" style="padding:10px 18px">${dls.map((d) => `
        <div class="settings-row">
          <div><div class="row-title">${esc(d.title)}</div><div class="row-desc">${esc(d.status)} • ${Math.round(d.progress || 0)}% ${state.settings.nerdStuffEnabled ? `• ${esc(d.format?.toUpperCase())}` : ''}</div></div>
          <button class="btn-glass" data-rm-dl="${esc(d.downloadId)}">Remove</button>
        </div>`).join('')}</div>` : `<div class="empty-state"><h3>No downloads yet</h3><p>Right-click any video or click Download to save locally.</p></div>`}`;
    mainEl.querySelector('#sub-open-dl').onclick = () => window.newtube.downloads.openFolder();
    mainEl.querySelectorAll('[data-rm-dl]').forEach((b) => {
      b.onclick = async () => { await window.newtube.downloads.remove(b.dataset.rmDl); openLibrarySubView('downloads'); };
    });
  }
}

// ─── Shorts Theater ──────────────────────────────────────────
async function loadShorts() {
  showSkeleton();
  const res = await window.newtube.yt.shorts({ musicMode: state.musicMode });
  if (state.tab !== 'shorts') return;
  openShortsList(res.shorts || [], 0);
}

function openShortsList(list, idx = 0) {
  if (!list.length) {
    mainEl.innerHTML = `<div class="empty-state"><h3>No Shorts found</h3></div>`;
    return;
  }
  state.shortsList = list;
  state.shortIdx = idx;
  document.body.classList.add('in-shorts');
  document.getElementById('main-nav').classList.add('shorts-hidden');
  renderCurrentShort();
}

function advanceShort(delta) {
  const next = state.shortIdx + delta;
  if (next >= 0 && next < state.shortsList.length) {
    uiSounds.play('navDragTick');
    state.shortIdx = next;
    renderCurrentShort();
  }
}

function renderCurrentShort() {
  destroyActiveMedia();
  const s = state.shortsList[state.shortIdx];
  if (!s) return;
  window.newtube.downloads.markShortWatched(s.id);
  const subbed = state.library.subscriptions.some((c) => c.id === s.authorId);

  state.activeShort = mountShortPlayer(mainEl, {
    short: s,
    subbed,
    autoScroll: Boolean(state.settings.autoScrollShorts),
    onToggleAutoScroll: async () => {
      await updateSettings({ autoScrollShorts: !state.settings.autoScrollShorts }, true);
      showToast(`Auto-scroll ${state.settings.autoScrollShorts ? 'on' : 'off'}`);
      renderCurrentShort();
    },
    onExit: () => switchTab('home'),
    onPrev: () => advanceShort(-1),
    onNext: () => advanceShort(1),
    onToggleSub: async (btn) => {
      uiSounds.play('subscribe');
      const r = await window.newtube.library.toggleSubscribe({ id: s.authorId || s.author, name: s.author, avatar: s.avatar });
      state.library = r.library;
      btn.innerHTML = r.subscribed ? icon('ic_mobile_check') : icon('ic_mobile_add');
      btn.classList.toggle('subscribed', r.subscribed);
    },
    onLike: () => {
      window.newtube.library.toggleLike(s);
      showToast('Liked Short');
    },
    onDownload: () => openDownloadSheet({ ...s, isShort: true }, state.settings, showToast),
    onOpenChannel: (chId) => openChannel(chId),
    showToast
  });
}

// ─── Full Desktop Watch Page (Native HTML5 Video Player) ─────
async function openWatch(video) {
  destroyActiveMedia();
  state.routeStack.push(() => switchTab(state.tab));
  document.body.classList.remove('in-shorts');
  document.getElementById('main-nav').classList.remove('shorts-hidden');
  setHeaderSub(video.author || 'Watching', true);
  mainEl.scrollTop = 0;
  window.newtube.library.addHistory(video);

  let railTab = 'next';
  let theater = false;

  // Render layout shell immediately with loading spinner while stream/info resolve in parallel
  mainEl.innerHTML = `
    <div class="watch-layout" id="watch-layout">
      <div>
        <div class="player-stage" id="watch-player-stage">
          <img src="${esc(video.thumbnail)}" style="width:100%;height:100%;object-fit:cover;opacity:0.4" alt="" />
          <div class="vp-spinner"></div>
        </div>
        <div class="watch-info" id="watch-info">
          <h1 class="watch-title">${esc(video.title)}</h1>
        </div>
      </div>
      <aside class="watch-rail">
        <div class="rail-tabs">
          <button class="rail-tab active" data-rtab="next">Up Next</button>
          <button class="rail-tab" data-rtab="comments">Comments</button>
        </div>
        <div id="watch-rail-body"><p class="modal-sub">Loading…</p></div>
      </aside>
    </div>`;

  const maxH = parseInt(state.settings.defaultVideoQuality, 10) || 1080;
  const [infoRes, streamRes, sbSegs, rydRes, lyricsRes] = await Promise.all([
    window.newtube.yt.video(video.id),
    window.newtube.yt.stream(video.id, maxH),
    state.settings.sponsorBlockEnabled ? window.newtube.sb.segments(video.id) : Promise.resolve([]),
    state.settings.rydEnabled ? window.newtube.ryd.votes(video.id) : Promise.resolve(null),
    state.musicMode ? window.newtube.lyrics.fetch({ title: video.title, artist: video.author, duration: 0 }) : Promise.resolve(null)
  ]);

  const stageEl = mainEl.querySelector('#watch-player-stage');
  if (!stageEl) return;

  const info = infoRes.ok ? infoRes : video;
  const related = infoRes.related || [];
  const subbed = state.library.subscriptions.some((c) => c.id === info.authorId);
  const saved = state.library.watchLater.some((v) => v.id === video.id);

  state.activePlayer = mountVideoPlayer(stageEl, {
    video: info,
    stream: streamRes,
    sbSegs: sbSegs || [],
    lyricsRes,
    settings: state.settings,
    onToggleTheater: () => {
      theater = !theater;
      mainEl.querySelector('#watch-layout')?.classList.toggle('theater', theater);
    },
    onOpenSleepTimer: openSleepTimerDialog,
    getSleepRemainingLabel: () => state.sleepTimerEnd ? `${Math.max(1, Math.ceil((state.sleepTimerEnd - Date.now()) / 60000))}m` : 'Off',
    onEnded: () => {
      if (state.musicMode && related[0]) openWatch(related[0]);
    },
    showToast
  });

  const infoEl = mainEl.querySelector('#watch-info');
  infoEl.innerHTML = `
    <h1 class="watch-title">${esc(info.title)}</h1>
    <div class="watch-actions-bar">
      <div class="creator-chip" id="watch-creator">
        ${video.avatar ? `<img src="${esc(video.avatar)}" alt="" />` : ''}
        <div>
          <div class="creator-name">${esc(info.author)}
            <button class="sub-tick ${subbed ? 'subscribed' : ''}" id="watch-sub">${subbed ? icon('ic_mobile_check') : icon('ic_mobile_add')}</button>
          </div>
          <div class="card-sub">${rydRes ? `${fmtNum(rydRes.likes)} likes • ${fmtNum(rydRes.dislikes)} dislikes` : esc(video.views || '')}</div>
        </div>
      </div>
      <div class="action-pills">
        <button class="action-pill" id="watch-like">${icon('ic_watch_thumb_up_outline')}<span>Like</span></button>
        <button class="action-pill ${saved ? 'active' : ''}" id="watch-save">${icon('ic_player_playlist_add')}<span>${saved ? 'Saved' : 'Watch Later'}</span></button>
        <button class="action-pill" id="watch-dl">${icon('ic_watch_download')}<span>Download</span></button>
      </div>
    </div>
    ${info.description ? `<div class="watch-desc">${esc(info.description)}</div>` : ''}`;

  const paintRail = async () => {
    const body = mainEl.querySelector('#watch-rail-body');
    if (!body) return;
    if (railTab === 'next') {
      body.innerHTML = related.map((r) => `
        <div class="related-card" data-rid="${esc(r.id)}">
          <img src="${esc(r.thumbnail)}" loading="lazy" alt="" />
          <div style="min-width:0"><div class="related-title">${esc(r.title)}</div><div class="related-sub">${esc(r.author)} • ${esc(r.duration)}</div></div>
        </div>`).join('') || '<p class="modal-sub">No related videos.</p>';
      body.querySelectorAll('[data-rid]').forEach((el) => {
        el.onclick = () => {
          const item = related.find((x) => x.id === el.dataset.rid);
          if (item) openWatch(item);
        };
      });
    } else {
      body.innerHTML = '<p class="modal-sub">Loading comments…</p>';
      const c = await window.newtube.yt.comments(video.id);
      body.innerHTML = (c.comments || []).map((cm) => `
        <div class="comment-item">
          <img src="${esc(cm.avatar)}" alt="" />
          <div><div class="comment-author">${esc(cm.author)}<span>${esc(cm.published)}</span></div><div class="comment-text">${esc(cm.text)}</div></div>
        </div>`).join('') || '<p class="modal-sub">No comments available.</p>';
    }
  };
  paintRail();

  mainEl.querySelectorAll('[data-rtab]').forEach((b) => {
    b.onclick = () => {
      uiSounds.play('click');
      railTab = b.dataset.rtab;
      mainEl.querySelectorAll('[data-rtab]').forEach((x) => x.classList.toggle('active', x.dataset.rtab === railTab));
      paintRail();
    };
  });
  infoEl.querySelector('#watch-dl').onclick = () => openDownloadSheet(info, state.settings, showToast);
  infoEl.querySelector('#watch-like').onclick = () => {
    uiSounds.play('like');
    window.newtube.library.toggleLike(video);
    showToast('Added to Liked');
  };
  infoEl.querySelector('#watch-save').onclick = async (e) => {
    uiSounds.play('saveAction');
    const r = await window.newtube.library.toggleWatchLater(video);
    state.library = r.library;
    e.currentTarget.innerHTML = `${icon('ic_player_playlist_add')}<span>${r.saved ? 'Saved' : 'Watch Later'}</span>`;
    e.currentTarget.classList.toggle('active', r.saved);
  };
  infoEl.querySelector('#watch-sub').onclick = async (e) => {
    e.stopPropagation();
    uiSounds.play('subscribe');
    const r = await window.newtube.library.toggleSubscribe({ id: info.authorId || info.author, name: info.author, avatar: video.avatar });
    state.library = r.library;
    e.currentTarget.innerHTML = r.subscribed ? icon('ic_mobile_check') : icon('ic_mobile_add');
    e.currentTarget.classList.toggle('subscribed', r.subscribed);
  };
  if (info.authorId) {
    infoEl.querySelector('#watch-creator').onclick = () => openChannel(info.authorId);
  }
}

function openSleepTimerDialog() {
  const root = document.getElementById('modal-root');
  const opts = [0, 10, 15, 20, 30, 45, 60];
  root.innerHTML = `
    <div class="modal-card glass-panel">
      <div class="modal-title">Sleep timer</div>
      <div class="modal-sub">${state.sleepTimerEnd ? `Active — stops in ${Math.max(1, Math.ceil((state.sleepTimerEnd - Date.now()) / 60000))} min` : 'Stop playback automatically after a set time.'}</div>
      <div class="theme-swatches">
        ${opts.map((m) => `<button class="swatch" data-min="${m}">${m === 0 ? 'Off' : `${m} min`}</button>`).join('')}
      </div>
      <div class="modal-actions"><button class="btn-glass" id="st-close">Close</button></div>
    </div>`;
  root.classList.remove('hidden');
  root.querySelector('#st-close').onclick = () => root.classList.add('hidden');
  root.querySelectorAll('[data-min]').forEach((b) => {
    b.onclick = () => {
      uiSounds.play('settingsOption');
      const mins = parseInt(b.dataset.min, 10);
      if (state.sleepInterval) clearTimeout(state.sleepInterval);
      if (mins === 0) {
        state.sleepTimerEnd = 0;
        showToast('Sleep timer turned off');
      } else {
        state.sleepTimerEnd = Date.now() + mins * 60000;
        state.sleepInterval = setTimeout(() => {
          state.sleepTimerEnd = 0;
          state.activePlayer?.pause();
          showToast('Sleep timer reached — playback paused');
        }, mins * 60000);
        showToast(`Sleep timer set for ${mins} min`);
      }
      root.classList.add('hidden');
    };
  });
}

// ─── Channel Page (Cleaned-up ordered tabs ONLY) ─────────────
async function openChannel(channelId) {
  state.routeStack.push(() => switchTab(state.tab));
  document.body.classList.remove('in-shorts');
  document.getElementById('main-nav').classList.remove('shorts-hidden');
  setHeaderSub('Channel', true);
  showSkeleton();
  const ch = await window.newtube.yt.channel(channelId);
  if (!ch.ok) {
    mainEl.innerHTML = `<div class="empty-state"><h3>Channel unavailable</h3></div>`;
    return;
  }
  const order = [
    ['videos', 'Videos', ch.tabs.videos],
    ['shorts', 'Shorts', ch.tabs.shorts],
    ['forYou', 'For You', ch.tabs.forYou],
    ['live', 'Live', ch.tabs.live],
    ['playlists', 'Playlists', ch.tabs.playlists]
  ].filter(([, , items]) => items && items.length > 0);
  let activeKey = order[0]?.[0] || 'videos';

  const paint = () => {
    const current = order.find(([k]) => k === activeKey)?.[2] || [];
    mainEl.innerHTML = `
      ${ch.banner ? `<div class="channel-banner" style="background-image:url('${esc(ch.banner)}')"></div>` : ''}
      <div class="channel-head">
        <img src="${esc(ch.avatar)}" alt="" />
        <div>
          <h1 class="section-title">${esc(ch.name)}</h1>
          <div class="card-sub">${esc(ch.subscribers)}</div>
        </div>
      </div>
      <div class="channel-tabs">
        ${order.map(([k, label]) => `<button class="channel-tab ${activeKey === k ? 'active' : ''}" data-ctab="${k}">${label}</button>`).join('')}
      </div>
      <div class="${activeKey === 'shorts' ? 'shorts-shelf-grid' : 'video-grid'}">
        ${current.map((item) => renderCard(item, { short: activeKey === 'shorts' })).join('')}
      </div>`;
    wireCards(mainEl, current);
    mainEl.querySelectorAll('[data-ctab]').forEach((b) => {
      b.onclick = () => { uiSounds.play('click'); activeKey = b.dataset.ctab; paint(); };
    });
  };
  paint();
}

// ─── Wide Two-Pane Settings ──────────────────────────────────
function openSettings() {
  state.routeStack.push(() => switchTab(state.tab));
  document.body.classList.remove('in-shorts');
  document.getElementById('main-nav').classList.remove('shorts-hidden');
  setHeaderSub('Settings', true);
  renderSettingsView(mainEl, {
    settings: state.settings,
    sysInfo: state.sysInfo,
    auth: state.auth,
    updateSettings,
    showToast
  });
}

function fmtNum(n) {
  if (!n && n !== 0) return '';
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(n);
}

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ─── Boot ────────────────────────────────────────────────────
async function boot() {
  const [settings, sysInfo, auth, library] = await Promise.all([
    window.newtube.settings.get(),
    window.newtube.system.info(),
    window.newtube.yt.authState(),
    window.newtube.library.get()
  ]);
  state.settings = settings;
  state.sysInfo = sysInfo;
  state.auth = auth;
  state.library = library;

  if (auth.account?.avatar) {
    document.getElementById('nav-avatar').innerHTML = `<img src="${esc(auth.account.avatar)}" alt="" />`;
  }

  window.newtube.system.onThemeUpdated((t) => {
    state.sysInfo.isDark = t.isDark;
    state.sysInfo.accentColor = t.accentColor;
    syncVisuals();
  });

  window.newtube.onMediaKey((action) => {
    if (action === 'playpause' && state.activePlayer) {
      state.activePlayer.togglePlay();
    } else if (action === 'next' && document.body.classList.contains('in-shorts')) {
      advanceShort(1);
    } else if (action === 'prev' && document.body.classList.contains('in-shorts')) {
      advanceShort(-1);
    } else if (action === 'stop' && state.activePlayer) {
      state.activePlayer.pause();
    }
  });

  syncVisuals();
  wireChrome();

  if (settings.introEnabled) {
    const theme = resolveTheme(settings.theme, sysInfo.accentColor);
    await playIntro({
      isDark: effectiveIsDark(),
      isGold: Boolean(theme.goldIntro),
      playSound: settings.introSoundEnabled
    });
  }

  switchTab('home');
}

boot();
