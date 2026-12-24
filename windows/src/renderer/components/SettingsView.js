import { icon } from '../core/icons.js';
import { THEMES } from '../core/themes.js';
import { ANIMATION_STYLES } from '../core/motion.js';
import { SOUND_SPECS, uiSounds } from '../audio/uiSounds.js';

const SECTIONS = [
  { group: null, id: 'account', label: 'Account', ico: 'ic_settings_account' },
  { group: 'Look & feel', id: 'appearance', label: 'Appearance', ico: 'ic_mobile_settings' },
  { group: 'Look & feel', id: 'motion', label: 'Motion & effects', ico: 'ic_player_zoom' },
  { group: 'Look & feel', id: 'sound', label: 'Sound studio', ico: 'ic_player_volume_up' },
  { group: 'App & feeds', id: 'general', label: 'General', ico: 'ic_settings_general' },
  { group: 'App & feeds', id: 'video', label: 'Video & Shorts', ico: 'ic_settings_playback' },
  { group: 'App & feeds', id: 'extensions', label: 'Extensions', ico: 'ic_settings_sponsorblock' },
  { group: 'Data & system', id: 'downloads', label: 'Downloads', ico: 'ic_nav_downloads' },
  { group: 'Data & system', id: 'advanced', label: 'Advanced', ico: 'ic_settings_advanced' },
  { group: 'Data & system', id: 'about', label: 'About', ico: 'ic_settings_about' },
  { group: 'Extra', id: 'nerd', label: 'Nerd stuff', ico: 'ic_player_stats' }
];

export function renderSettingsView(container, ctx) {
  let active = 'appearance';
  let searchQ = '';
  let tvCodeInfo = null;
  let updateInfo = null;

  const paint = () => {
    const { settings, sysInfo, auth } = ctx;
    const groups = [];
    const seenG = new Set();
    for (const s of SECTIONS) {
      if (searchQ && !s.label.toLowerCase().includes(searchQ.toLowerCase())) continue;
      if (s.group && !seenG.has(s.group)) {
        seenG.add(s.group);
        groups.push({ header: s.group });
      }
      groups.push(s);
    }

    container.innerHTML = `
      <div class="settings-shell">
        <aside class="settings-sidebar glass-panel">
          <input id="settings-search" class="settings-search" placeholder="Search settings…" value="${esc(searchQ)}" />
          ${groups.map((item) => item.header
            ? `<div class="settings-group-label">${item.header}</div>`
            : `<button class="settings-nav-btn ${active === item.id ? 'active' : ''}" data-sec="${item.id}">${icon(item.ico)}<span>${item.label}</span></button>`
          ).join('')}
        </aside>
        <section class="settings-pane glass-panel" id="settings-pane">
          ${renderPane(active, settings, sysInfo, auth, tvCodeInfo, updateInfo)}
        </section>
      </div>`;

    container.querySelector('#settings-search').oninput = (e) => {
      searchQ = e.target.value;
      paint();
      const input = container.querySelector('#settings-search');
      input.focus();
      input.setSelectionRange(searchQ.length, searchQ.length);
    };

    container.querySelectorAll('[data-sec]').forEach((btn) => {
      btn.onclick = () => {
        uiSounds.play('settingsOption');
        active = btn.dataset.sec;
        paint();
      };
    });

    bindPaneEvents(container.querySelector('#settings-pane'), ctx, (patch) => {
      ctx.updateSettings(patch);
      paint();
    }, (info) => { tvCodeInfo = info; paint(); }, (u) => { updateInfo = u; paint(); });
  };

  paint();
}

function toggleRow(key, title, desc, val) {
  return `
    <div class="settings-row">
      <div><div class="row-title">${title}</div><div class="row-desc">${desc}</div></div>
      <div class="toggle ${val ? 'on' : ''}" data-toggle="${key}" role="switch" aria-checked="${val}"></div>
    </div>`;
}

function sliderRow(key, title, desc, val, min, max, step, fmt) {
  return `
    <div class="settings-row">
      <div><div class="row-title">${title}</div><div class="row-desc">${desc}</div></div>
      <div class="slider-wrap">
        <input type="range" data-slider="${key}" min="${min}" max="${max}" step="${step}" value="${val}" />
        <span class="slider-val">${fmt(val)}</span>
      </div>
    </div>`;
}

function renderPane(id, s, sys, auth, tvCodeInfo, updateInfo) {
  if (id === 'account') {
    return `
      <h2>Account</h2>
      <p class="pane-sub">Safe Google TV-code sign-in — no microG, no account flags.</p>
      ${auth.signedIn ? `
        <div class="settings-row">
          <div>
            <div class="row-title">${esc(auth.account?.name || 'Google Account')}</div>
            <div class="row-desc">${esc(auth.account?.handle || auth.account?.email || 'Signed in')}</div>
          </div>
          <button class="btn-glass" id="btn-signout">Sign out</button>
        </div>` : `
        <div class="settings-row">
          <div>
            <div class="row-title">Sign in with Google</div>
            <div class="row-desc">Syncs subscriptions, history, playlists & Watch Later.</div>
          </div>
          <button class="btn-primary" id="btn-signin">Get TV Code</button>
        </div>
        ${tvCodeInfo ? `
          <div class="tv-code-box">
            <div>Open <strong>${esc(tvCodeInfo.verificationUrl)}</strong> and enter:</div>
            <div class="code">${esc(tvCodeInfo.userCode)}</div>
            <button class="btn-glass" id="btn-open-auth">Open Browser</button>
          </div>` : ''}`}`;
  }

  if (id === 'appearance') {
    return `
      <h2>Appearance</h2>
      <p class="pane-sub">Theme, glass surface, and layout preferences.</p>
      <div class="settings-row">
        <div><div class="row-title">Light / Dark mode</div><div class="row-desc">Automatically adapts to Windows when set to System.</div></div>
        <select class="select-pill" data-select="appearanceMode">
          <option value="system" ${s.appearanceMode === 'system' ? 'selected' : ''}>System</option>
          <option value="dark" ${s.appearanceMode === 'dark' ? 'selected' : ''}>Dark</option>
          <option value="light" ${s.appearanceMode === 'light' ? 'selected' : ''}>Light</option>
        </select>
      </div>
      <div class="settings-row" style="flex-direction:column;align-items:stretch">
        <div><div class="row-title">Color theme</div><div class="row-desc">Tunes the entire app, glass glow, and launch intro.</div></div>
        <div class="theme-swatches">
          ${Object.entries(THEMES).map(([tid, t]) => `
            <button class="swatch ${s.theme === tid ? 'active' : ''}" data-theme-pick="${tid}">
              <span class="swatch-dot" style="background:${t.primary}"></span>${t.name}
            </button>`).join('')}
        </div>
      </div>
      ${sliderRow('glassiness', 'Liquid glassiness', 'Slide left for calm Frosted Glass, right for full Liquid Glass.', s.glassiness, 0, 1, 0.02, (v) => `${Math.round(v * 100)}%`)}
      ${toggleRow('youtubeIdenticalLook', 'YouTube Identical Look', 'Switch to calmer official YouTube-style layout & frosted bars.', s.youtubeIdenticalLook)}
      <div class="settings-row">
        <div><div class="row-title">Navigation bar layout</div><div class="row-desc">Auto-switch uses bottom pill on narrow windows and left rail on wide monitors.</div></div>
        <select class="select-pill" data-select="navMode">
          <option value="auto" ${s.navMode === 'auto' ? 'selected' : ''}>Auto-switch</option>
          <option value="rail" ${s.navMode === 'rail' ? 'selected' : ''}>Left rail</option>
          <option value="bottom" ${s.navMode === 'bottom' ? 'selected' : ''}>Bottom pill</option>
        </select>
      </div>`;
  }

  if (id === 'motion') {
    const hw = sys.hardware || {};
    return `
      <h2>Motion & effects</h2>
      <p class="pane-sub">Animation styles, Huygens V-wake ripples, and processor scaling.</p>
      <div class="settings-row">
        <div><div class="row-title">Animation style</div><div class="row-desc">Changes springs, curves, and transition feel app-wide.</div></div>
        <select class="select-pill" data-select="animationStyle">
          ${Object.entries(ANIMATION_STYLES).map(([k, v]) => `<option value="${k}" ${s.animationStyle === k ? 'selected' : ''}>${v.label}</option>`).join('')}
        </select>
      </div>
      ${sliderRow('animationStrength', 'Animation strength', 'Scales motion speed and ripple intensity (0%–150%).', s.animationStrength, 0, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`)}
      ${toggleRow('ripplesEnabled', 'Ripple effects', 'Continuous Huygens V-wake drag trails & tap droplets.', s.ripplesEnabled)}
      ${toggleRow('introEnabled', 'Launch intro animation', 'Flat single-color v1.17.23 intro with concentric mini-logos.', s.introEnabled)}
      <div class="settings-row">
        <div>
          <div class="row-title">Visual effects tier</div>
          <div class="row-desc">Detected: ${esc(hw.cpuModel || 'PC')} • ${hw.cores || '?'} threads • ${hw.totalMemGb || '?'} GB RAM • ${hw.refreshRate || 60}Hz → <strong>${hw.tier || 'balanced'}</strong></div>
        </div>
        <select class="select-pill" data-select="performanceTier">
          <option value="auto" ${s.performanceTier === 'auto' ? 'selected' : ''}>Auto</option>
          <option value="ultra" ${s.performanceTier === 'ultra' ? 'selected' : ''}>Ultra</option>
          <option value="high" ${s.performanceTier === 'high' ? 'selected' : ''}>High</option>
          <option value="balanced" ${s.performanceTier === 'balanced' ? 'selected' : ''}>Balanced</option>
          <option value="lite" ${s.performanceTier === 'lite' ? 'selected' : ''}>Lite</option>
        </select>
      </div>`;
  }

  if (id === 'sound') {
    return `
      <h2>Sound studio</h2>
      <p class="pane-sub">Exact Android 30 × 4 organic acoustic UI sound signatures.</p>
      ${toggleRow('uiSoundsEnabled', 'Interaction sounds', 'Play subtle acoustic feedback on tabs, likes, menus & drags.', s.uiSoundsEnabled)}
      ${toggleRow('introSoundEnabled', 'Launch intro sound', 'Play stereo sfx_launch_intro.wav during startup.', s.introSoundEnabled)}
      ${sliderRow('uiSoundVolume', 'Sound volume', 'Adjusts UI sound feedback level.', s.uiSoundVolume, 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`)}
      <div class="row-title" style="margin-top:14px">Preview all 30 signatures</div>
      <div class="sound-grid">
        ${Object.keys(SOUND_SPECS).map((name) => `<button class="sound-pad" data-play-snd="${name}">${name}</button>`).join('')}
      </div>`;
  }

  if (id === 'general') {
    return `
      <h2>General</h2>
      <p class="pane-sub">Windows integration and startup preferences.</p>
      ${toggleRow('trayOnClose', 'Minimize to System Tray', 'Keep NewTube alive for background Music Mode playback.', s.trayOnClose)}
      ${toggleRow('discordRpcEnabled', 'Discord Rich Presence', 'Share what you are watching or listening to on Discord.', s.discordRpcEnabled)}
      ${toggleRow('autoCheckUpdates', 'Check for updates automatically', 'Queries bananamanoficcialchild-sys/NewTUBE releases.', s.autoCheckUpdates)}`;
  }

  if (id === 'video') {
    return `
      <h2>Video & Shorts</h2>
      <p class="pane-sub">Playback defaults for videos, Music Mode, and Shorts.</p>
      ${toggleRow('autoScrollShorts', 'Auto-scroll Shorts', 'Automatically advance when a Short finishes.', s.autoScrollShorts)}`;
  }

  if (id === 'extensions') {
    return `
      <h2>Extensions</h2>
      <p class="pane-sub">SponsorBlock, DeArrow, and Return YouTube Dislike.</p>
      ${toggleRow('sponsorBlockEnabled', 'SponsorBlock', 'Skip or prompt to skip sponsor segments with colored scrubber markers.', s.sponsorBlockEnabled)}
      <div class="settings-row">
        <div><div class="row-title">SponsorBlock mode</div><div class="row-desc">Ask shows the rounded glass Skip button; Auto jumps immediately.</div></div>
        <select class="select-pill" data-select="sponsorBlockMode">
          <option value="ask" ${s.sponsorBlockMode === 'ask' ? 'selected' : ''}>Ask me</option>
          <option value="auto" ${s.sponsorBlockMode === 'auto' ? 'selected' : ''}>Auto-skip</option>
        </select>
      </div>
      ${toggleRow('rydEnabled', 'Return YouTube Dislike', 'Display community dislike counts on the Watch page.', s.rydEnabled)}
      ${toggleRow('deArrowEnabled', 'DeArrow', 'Prefer cleaner titles & thumbnails when available.', s.deArrowEnabled)}`;
  }

  if (id === 'downloads') {
    return `
      <h2>Downloads</h2>
      <p class="pane-sub">Files save directly to Downloads\\NewTube\\ via yt-dlp & FFmpeg.</p>
      <div class="settings-row">
        <div><div class="row-title">Download folder</div><div class="row-desc">${esc(s.downloadDir)}</div></div>
        <button class="btn-glass" id="btn-open-dl-folder">Open Folder</button>
      </div>
      <div class="settings-row">
        <div><div class="row-title">Default video quality</div><div class="row-desc">Right-click any video card or click Download to customize.</div></div>
        <select class="select-pill" data-select="defaultVideoQuality">
          ${['2160p', '1440p', '1080p', '720p', '480p'].map((q) => `<option value="${q}" ${s.defaultVideoQuality === q ? 'selected' : ''}>${q}</option>`).join('')}
        </select>
      </div>
      <div class="settings-row">
        <div><div class="row-title">Default audio format</div><div class="row-desc">MP3 & M4A recommended; Opus & WAV also supported.</div></div>
        <select class="select-pill" data-select="defaultAudioFormat">
          ${['mp3', 'm4a', 'opus', 'wav'].map((f) => `<option value="${f}" ${s.defaultAudioFormat === f ? 'selected' : ''}>${f.toUpperCase()}</option>`).join('')}
        </select>
      </div>`;
  }

  if (id === 'advanced') {
    return `
      <h2>Advanced</h2>
      <p class="pane-sub">Keyboard shortcuts and power controls.</p>
      <div class="settings-row">
        <div><div class="row-title">Shortcuts</div><div class="row-desc">Space: Play/Pause • F: Fullscreen • T: Theater • /: Search • ↑/↓: Swipe Shorts • Esc: Close overlay</div></div>
      </div>`;
  }

  if (id === 'about') {
    return `
      <h2>About NewTube</h2>
      <p class="pane-sub">Windows Desktop Edition • v${esc(sys.version || '1.17.25')}</p>
      <div class="settings-row">
        <div>
          <div class="row-title">Updates</div>
          <div class="row-desc">${updateInfo ? (updateInfo.hasUpdate ? `New version v${esc(updateInfo.latestVersion)} available!` : `You're up to date (v${esc(updateInfo.currentVersion)})`) : 'Connected to bananamanoficcialchild-sys/NewTUBE'}</div>
        </div>
        <button class="btn-primary" id="btn-check-upd">Check for updates</button>
      </div>
      ${updateInfo?.releaseUrl ? `<div class="settings-row"><div class="row-desc">${esc(updateInfo.releaseUrl)}</div><button class="btn-glass" id="btn-open-rel">Open Release</button></div>` : ''}`;
  }

  if (id === 'nerd') {
    return `
      <h2>Nerd stuff</h2>
      <p class="pane-sub">Technical format, codec, and bitrate details hidden by default.</p>
      ${toggleRow('nerdStuffEnabled', 'Enable Nerd stuff', 'Reveal video format selectors & extra stream diagnostics.', s.nerdStuffEnabled)}
      ${toggleRow('nerdShowCodecs', 'Show codecs', 'Display VP9 / AV1 / H.264 / Opus labels.', s.nerdShowCodecs)}
      ${toggleRow('nerdShowBitrates', 'Show bitrates', 'Display kbps / Mbps metadata in download menus.', s.nerdShowBitrates)}`;
  }

  return '';
}

function bindPaneEvents(pane, ctx, update, setTvCode, setUpdate) {
  pane.querySelectorAll('[data-toggle]').forEach((el) => {
    el.onclick = () => {
      const k = el.dataset.toggle;
      uiSounds.play('click');
      update({ [k]: !ctx.settings[k] });
    };
  });
  pane.querySelectorAll('[data-slider]').forEach((el) => {
    el.oninput = (e) => {
      const k = el.dataset.slider;
      const val = parseFloat(e.target.value);
      el.nextElementSibling.textContent = `${Math.round(val * 100)}%`;
      ctx.updateSettings({ [k]: val }, true);
    };
  });
  pane.querySelectorAll('[data-select]').forEach((el) => {
    el.onchange = (e) => {
      uiSounds.play('settingsOption');
      update({ [el.dataset.select]: e.target.value });
    };
  });
  pane.querySelectorAll('[data-theme-pick]').forEach((el) => {
    el.onclick = () => {
      uiSounds.play('musicModeSwitch');
      update({ theme: el.dataset.themePick });
    };
  });
  pane.querySelectorAll('[data-play-snd]').forEach((el) => {
    el.onclick = () => uiSounds.play(el.dataset.playSnd);
  });

  const signInBtn = pane.querySelector('#btn-signin');
  if (signInBtn) {
    signInBtn.onclick = async () => {
      uiSounds.play('click');
      const unsub = window.newtube.yt.onAuthEvent((evt) => {
        if (evt.state === 'code') setTvCode(evt);
        if (evt.state === 'signed_in') {
          ctx.auth = { signedIn: true, account: evt.account };
          ctx.showToast(`Signed in as ${evt.account?.name || 'Google Account'}`);
          unsub();
          setTvCode(null);
        }
      });
      window.newtube.yt.signInTv();
    };
  }
  const openAuth = pane.querySelector('#btn-open-auth');
  if (openAuth) openAuth.onclick = () => window.newtube.openExternal('https://www.google.com/device');

  const signOutBtn = pane.querySelector('#btn-signout');
  if (signOutBtn) {
    signOutBtn.onclick = async () => {
      await window.newtube.yt.signOut();
      ctx.auth = { signedIn: false, account: null };
      ctx.showToast('Signed out');
      update({});
    };
  }

  const dlFolder = pane.querySelector('#btn-open-dl-folder');
  if (dlFolder) dlFolder.onclick = () => window.newtube.downloads.openFolder();

  const checkUpd = pane.querySelector('#btn-check-upd');
  if (checkUpd) {
    checkUpd.onclick = async () => {
      checkUpd.textContent = 'Checking…';
      const info = await window.newtube.update.check();
      setUpdate(info);
    };
  }
  const openRel = pane.querySelector('#btn-open-rel');
  if (openRel) openRel.onclick = () => window.newtube.openExternal(openRel.dataset.url || 'https://github.com/bananamanoficcialchild-sys/NewTUBE/releases/latest');
}

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
