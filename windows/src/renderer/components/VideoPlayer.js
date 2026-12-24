import { icon } from '../core/icons.js';
import { uiSounds } from '../audio/uiSounds.js';

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

/**
 * Full native HTML5 <video> + synced <audio> player for Windows NewTube.
 * Drives SponsorBlock segment markers, live color-changing scrubber dot,
 * rounded Liquid Glass Skip pill, single-line glass captions, 60fps word-by-word
 * karaoke lyrics with 3-step capsule resize, Sleep timer pause, Windows SMTC,
 * mouse-wheel volume/seek, and Referer-fixed iframe fallback.
 */
export function mountVideoPlayer(stageEl, opts) {
  const {
    video,
    stream,
    sbSegs = [],
    lyricsRes = null,
    settings,
    onToggleTheater,
    onOpenSleepTimer,
    getSleepRemainingLabel,
    onEnded,
    showToast
  } = opts;

  let destroyed = false;
  let idleTimer = null;
  let rafId = null;
  let gearOpen = false;
  let speed = 1;
  let ccEnabled = false;
  let captionCues = [];
  let activeCaptionUrl = stream?.captions?.[0]?.url || '';
  let lastSkippedUuid = null;
  let activeSkipSeg = null;
  let dragging = false;
  let dragTime = 0;

  // Karaoke 3-step state
  let currentLineIdx = -1;
  let lyricTransitioning = false;

  const hasNative = Boolean(stream?.ok && stream?.videoUrl);

  if (!hasNative) {
    // Referer-fixed embed fallback (fixes Error 153)
    stageEl.innerHTML = `
      <iframe src="https://www.youtube.com/embed/${encodeURIComponent(video.id)}?autoplay=1&rel=0&enablejsapi=1" allow="autoplay; encrypted-media; fullscreen"></iframe>
      <div class="player-top-controls">
        <button class="player-gear-pill" id="vp-theater">${icon('ic_player_fullscreen')}<span>Theater</span></button>
        <button class="player-gear-pill" id="vp-sleep">${icon('ic_player_sleep_timer')}<span>Sleep timer</span></button>
      </div>
      ${sbSegs.length ? `<div class="sb-skip-btn" style="pointer-events:none;font-size:12px">${sbSegs.length} SponsorBlock segments (fallback mode)</div>` : ''}`;
    stageEl.querySelector('#vp-theater').onclick = () => onToggleTheater?.();
    stageEl.querySelector('#vp-sleep').onclick = () => onOpenSleepTimer?.();
    return {
      pause: () => {},
      togglePlay: () => {},
      destroy: () => { destroyed = true; }
    };
  }

  const qualities = stream.qualities || [];
  let activeQuality = stream.activeQuality || '';

  stageEl.innerHTML = `
    <div class="vp-shell" id="vp-shell" tabindex="0">
      <video id="vp-video" class="vp-video" src="${esc(stream.videoUrl)}" playsinline autoplay preload="auto"></video>
      ${stream.audioUrl ? `<audio id="vp-audio" src="${esc(stream.audioUrl)}" preload="auto"></audio>` : ''}
      <div class="vp-spinner" id="vp-spinner"></div>

      <div class="player-top-controls vp-chrome">
        <button class="player-gear-pill" id="vp-gear-btn" title="Settings">
          ${icon('ic_mobile_settings')}<span id="vp-gear-label">${activeQuality || 'Settings'}</span>
        </button>
      </div>

      <div class="vp-gear-menu glass-panel hidden" id="vp-gear-menu"></div>

      <button class="sb-skip-btn hidden" id="vp-sb-skip">Skip Sponsor</button>
      <div class="vp-caption-box hidden" id="vp-caption-box"></div>
      <div class="karaoke-capsule hidden" id="vp-karaoke"></div>

      <div class="vp-bottom vp-chrome">
        <div class="vp-scrub-wrap" id="vp-scrub-wrap">
          <div class="vp-scrub-track" id="vp-scrub-track">
            <div class="vp-scrub-buffered" id="vp-scrub-buf"></div>
            <div class="vp-scrub-segments" id="vp-scrub-segs"></div>
            <div class="vp-scrub-fill" id="vp-scrub-fill"></div>
            <div class="vp-scrub-dot" id="vp-scrub-dot"></div>
          </div>
        </div>
        <div class="vp-bar">
          <div class="vp-group">
            <button class="vp-btn" id="vp-play" title="Play/Pause (Space)">${icon('ic_player_pause')}</button>
            <button class="vp-btn" id="vp-rew" title="Back 10s (J)">${icon('ic_player_rewind_10')}</button>
            <button class="vp-btn" id="vp-fwd" title="Forward 10s (L)">${icon('ic_player_forward_10')}</button>
            <button class="vp-btn" id="vp-mute" title="Mute (M)">${icon('ic_player_volume_up')}</button>
            <input id="vp-vol" class="vp-vol" type="range" min="0" max="1" step="0.02" value="1" />
            <span class="vp-time" id="vp-time">0:00 / 0:00</span>
          </div>
          <div class="vp-group">
            <button class="vp-btn ${ccEnabled ? 'active' : ''}" id="vp-cc" title="Captions (C)">${icon('ic_player_cc')}</button>
            <button class="vp-btn" id="vp-theater" title="Theater (T)">${icon('ic_player_zoom')}</button>
            <button class="vp-btn" id="vp-fs" title="Fullscreen (F)">${icon('ic_player_fullscreen')}</button>
          </div>
        </div>
      </div>
    </div>`;

  const shell = stageEl.querySelector('#vp-shell');
  const vid = stageEl.querySelector('#vp-video');
  const aud = stageEl.querySelector('#vp-audio');
  const spinner = stageEl.querySelector('#vp-spinner');
  const playBtn = stageEl.querySelector('#vp-play');
  const muteBtn = stageEl.querySelector('#vp-mute');
  const volSlider = stageEl.querySelector('#vp-vol');
  const timeEl = stageEl.querySelector('#vp-time');
  const scrubWrap = stageEl.querySelector('#vp-scrub-wrap');
  const scrubFill = stageEl.querySelector('#vp-scrub-fill');
  const scrubBuf = stageEl.querySelector('#vp-scrub-buf');
  const scrubSegs = stageEl.querySelector('#vp-scrub-segs');
  const scrubDot = stageEl.querySelector('#vp-scrub-dot');
  const sbSkipBtn = stageEl.querySelector('#vp-sb-skip');
  const ccBtn = stageEl.querySelector('#vp-cc');
  const capBox = stageEl.querySelector('#vp-caption-box');
  const karaokeEl = stageEl.querySelector('#vp-karaoke');
  const gearBtn = stageEl.querySelector('#vp-gear-btn');
  const gearMenu = stageEl.querySelector('#vp-gear-menu');

  // Audio lockstep helpers
  const syncAudioPos = (force = false) => {
    if (!aud) return;
    const diff = Math.abs(aud.currentTime - vid.currentTime);
    if (force || diff > 0.12) {
      try { aud.currentTime = vid.currentTime; } catch {}
    }
  };
  const syncAudioPlayState = () => {
    if (!aud) return;
    aud.playbackRate = vid.playbackRate;
    aud.volume = vid.volume;
    aud.muted = vid.muted;
    if (!vid.paused && !vid.ended) {
      syncAudioPos(false);
      aud.play().catch(() => {});
    } else {
      aud.pause();
    }
  };

  // Auto-hide controls after 3s idle
  const pokeChrome = () => {
    shell.classList.remove('idle');
    clearTimeout(idleTimer);
    if (!vid.paused && !gearOpen) {
      idleTimer = setTimeout(() => shell.classList.add('idle'), 3000);
    }
  };
  shell.addEventListener('pointermove', pokeChrome);
  shell.addEventListener('pointerdown', pokeChrome);

  // Sync events
  vid.addEventListener('waiting', () => { spinner.classList.remove('hidden'); if (aud) aud.pause(); });
  vid.addEventListener('playing', () => {
    spinner.classList.add('hidden');
    playBtn.innerHTML = icon('ic_player_pause');
    syncAudioPlayState();
    pokeChrome();
    updateMediaSessionState();
  });
  vid.addEventListener('pause', () => {
    playBtn.innerHTML = icon('ic_player_play');
    if (aud) aud.pause();
    shell.classList.remove('idle');
    updateMediaSessionState();
  });
  vid.addEventListener('seeked', () => syncAudioPos(true));
  vid.addEventListener('ratechange', () => { if (aud) aud.playbackRate = vid.playbackRate; });
  vid.addEventListener('volumechange', () => {
    if (aud) { aud.volume = vid.volume; aud.muted = vid.muted; }
    muteBtn.innerHTML = icon(vid.muted || vid.volume === 0 ? 'ic_player_volume_off' : (vid.volume < 0.5 ? 'ic_player_volume_down' : 'ic_player_volume_up'));
    volSlider.value = vid.muted ? 0 : vid.volume;
  });
  vid.addEventListener('ended', () => {
    if (aud) aud.pause();
    onEnded?.();
  });
  vid.addEventListener('loadedmetadata', () => {
    renderSponsorSegments();
    spinner.classList.add('hidden');
  });
  vid.addEventListener('error', () => {
    // Graceful iframe fallback if HTTPS stream expires/fails
    if (destroyed) return;
    stageEl.innerHTML = `<iframe src="https://www.youtube.com/embed/${encodeURIComponent(video.id)}?autoplay=1&rel=0" allow="autoplay; encrypted-media; fullscreen"></iframe>`;
    showToast?.('Switched to fallback player');
  });

  // Render SponsorBlock colored markers on scrub bar
  const renderSponsorSegments = () => {
    const dur = vid.duration || stream.duration || 0;
    if (!dur || !sbSegs.length) { scrubSegs.innerHTML = ''; return; }
    scrubSegs.innerHTML = sbSegs.map((s) => {
      const left = Math.max(0, Math.min(100, (s.start / dur) * 100));
      const width = Math.max(0.4, Math.min(100 - left, ((s.end - s.start) / dur) * 100));
      return `<span class="vp-sb-seg" style="left:${left}%;width:${width}%;background:${s.color}"></span>`;
    }).join('');
  };
  renderSponsorSegments();

  const findSegmentAt = (t) => sbSegs.find((s) => t >= s.start && t < s.end) || null;

  const updateScrubberDotColor = (t) => {
    const seg = findSegmentAt(t);
    if (seg) {
      scrubDot.style.background = seg.color;
      scrubDot.style.boxShadow = `0 0 12px ${seg.color}`;
    } else {
      scrubDot.style.background = 'var(--accent)';
      scrubDot.style.boxShadow = '0 0 10px var(--accent-glow)';
    }
    return seg;
  };

  // Interactive scrub bar
  const scrubFromClientX = (clientX) => {
    const rect = scrubWrap.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const dur = vid.duration || stream.duration || 0;
    return ratio * dur;
  };
  scrubWrap.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    dragging = true;
    scrubWrap.setPointerCapture(e.pointerId);
    dragTime = scrubFromClientX(e.clientX);
    updateScrubberDotColor(dragTime);
    const dur = vid.duration || stream.duration || 1;
    const pct = (dragTime / dur) * 100;
    scrubFill.style.width = `${pct}%`;
    scrubDot.style.left = `${pct}%`;
    timeEl.textContent = `${fmtTime(dragTime)} / ${fmtTime(dur)}`;
  });
  scrubWrap.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    dragTime = scrubFromClientX(e.clientX);
    const dur = vid.duration || stream.duration || 1;
    const pct = (dragTime / dur) * 100;
    scrubFill.style.width = `${pct}%`;
    scrubDot.style.left = `${pct}%`;
    timeEl.textContent = `${fmtTime(dragTime)} / ${fmtTime(dur)}`;
    updateScrubberDotColor(dragTime);
  });
  scrubWrap.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    dragging = false;
    try { scrubWrap.releasePointerCapture(e.pointerId); } catch {}
    vid.currentTime = dragTime;
    syncAudioPos(true);
    uiSounds.play('scrubSnap');
  });

  // Buttons
  const togglePlay = () => {
    uiSounds.play('playerControl');
    if (vid.paused) vid.play().catch(() => {});
    else vid.pause();
  };
  vid.addEventListener('click', togglePlay);
  playBtn.onclick = togglePlay;
  stageEl.querySelector('#vp-rew').onclick = () => { uiSounds.play('playerPill'); vid.currentTime = Math.max(0, vid.currentTime - 10); syncAudioPos(true); };
  stageEl.querySelector('#vp-fwd').onclick = () => { uiSounds.play('playerPill'); vid.currentTime = Math.min(vid.duration || 99999, vid.currentTime + 10); syncAudioPos(true); };
  muteBtn.onclick = () => { vid.muted = !vid.muted; };
  volSlider.oninput = (e) => { vid.muted = false; vid.volume = parseFloat(e.target.value); };
  stageEl.querySelector('#vp-theater').onclick = () => { uiSounds.play('playerControl'); onToggleTheater?.(); };
  stageEl.querySelector('#vp-fs').onclick = () => {
    uiSounds.play('playerControl');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else shell.requestFullscreen?.().catch(() => {});
  };

  // Mouse wheel volume / Shift+Wheel seek
  shell.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.shiftKey) {
      vid.currentTime = Math.max(0, Math.min(vid.duration || 99999, vid.currentTime + (e.deltaY > 0 ? -5 : 5)));
      syncAudioPos(true);
    } else {
      vid.muted = false;
      vid.volume = Math.max(0, Math.min(1, vid.volume + (e.deltaY < 0 ? 0.06 : -0.06)));
    }
    pokeChrome();
  }, { passive: false });

  // Skip Sponsor pill
  sbSkipBtn.onclick = () => {
    if (!activeSkipSeg) return;
    uiSounds.play('scrubSnap');
    lastSkippedUuid = activeSkipSeg.uuid;
    vid.currentTime = activeSkipSeg.end;
    syncAudioPos(true);
    sbSkipBtn.classList.add('hidden');
    showToast?.(`Skipped ${activeSkipSeg.label}`);
  };

  // Captions (CC)
  const loadCaptionsIfNeeded = async () => {
    if (!activeCaptionUrl || captionCues.length > 0) return;
    captionCues = await window.newtube.yt.captions(activeCaptionUrl);
  };
  ccBtn.onclick = async () => {
    uiSounds.play('playerPill');
    ccEnabled = !ccEnabled;
    ccBtn.classList.toggle('active', ccEnabled);
    if (ccEnabled) {
      if (!activeCaptionUrl) {
        showToast?.('No captions available for this video');
        ccEnabled = false;
        ccBtn.classList.remove('active');
        return;
      }
      await loadCaptionsIfNeeded();
    } else {
      capBox.classList.add('hidden');
    }
  };

  // Top-right Settings Gear Menu (Speed, Quality, Sleep timer)
  const renderGearMenu = () => {
    const sleepLabel = getSleepRemainingLabel?.() || 'Off';
    gearMenu.innerHTML = `
      <div class="vp-gear-title">Playback speed</div>
      <div class="vp-gear-chips">
        ${[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => `<button class="vp-chip ${speed === r ? 'active' : ''}" data-spd="${r}">${r}×</button>`).join('')}
      </div>
      ${qualities.length ? `
      <div class="vp-gear-title">Quality</div>
      <div class="vp-gear-chips">
        ${qualities.map((q) => `<button class="vp-chip ${activeQuality === q.label ? 'active' : ''}" data-q="${esc(q.label)}">${esc(q.label)}</button>`).join('')}
      </div>` : ''}
      <button class="vp-gear-row" id="vp-open-sleep">
        <span>${icon('ic_player_sleep_timer')} Sleep timer</span>
        <span class="vp-gear-val">${esc(sleepLabel)}</span>
      </button>`;

    gearMenu.querySelectorAll('[data-spd]').forEach((b) => {
      b.onclick = () => {
        speed = parseFloat(b.dataset.spd);
        vid.playbackRate = speed;
        uiSounds.play('settingsOption');
        renderGearMenu();
      };
    });
    gearMenu.querySelectorAll('[data-q]').forEach((b) => {
      b.onclick = () => {
        const q = qualities.find((x) => x.label === b.dataset.q);
        if (!q) return;
        const pos = vid.currentTime;
        const wasPaused = vid.paused;
        activeQuality = q.label;
        stageEl.querySelector('#vp-gear-label').textContent = activeQuality;
        vid.src = q.url;
        vid.currentTime = pos;
        if (!wasPaused) vid.play().catch(() => {});
        uiSounds.play('settingsOption');
        gearOpen = false;
        gearMenu.classList.add('hidden');
      };
    });
    gearMenu.querySelector('#vp-open-sleep').onclick = () => {
      gearOpen = false;
      gearMenu.classList.add('hidden');
      onOpenSleepTimer?.();
    };
  };

  gearBtn.onclick = (e) => {
    e.stopPropagation();
    uiSounds.play('menuRow');
    gearOpen = !gearOpen;
    if (gearOpen) renderGearMenu();
    gearMenu.classList.toggle('hidden', !gearOpen);
    pokeChrome();
  };

  // Keyboard shortcuts
  const onKey = (e) => {
    if (destroyed || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'k') { e.preventDefault(); togglePlay(); }
    else if (k === 'j') { vid.currentTime = Math.max(0, vid.currentTime - 10); syncAudioPos(true); }
    else if (k === 'l') { vid.currentTime = Math.min(vid.duration || 99999, vid.currentTime + 10); syncAudioPos(true); }
    else if (k === 'arrowleft') { vid.currentTime = Math.max(0, vid.currentTime - 5); syncAudioPos(true); }
    else if (k === 'arrowright') { vid.currentTime = Math.min(vid.duration || 99999, vid.currentTime + 5); syncAudioPos(true); }
    else if (k === 'm') { vid.muted = !vid.muted; }
    else if (k === 'f') { stageEl.querySelector('#vp-fs').click(); }
    else if (k === 't') { onToggleTheater?.(); }
    else if (k === 'c') { ccBtn.click(); }
  };
  window.addEventListener('keydown', onKey);

  // Windows SMTC metadata
  const updateMediaSessionState = () => {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = vid.paused ? 'paused' : 'playing';
      navigator.mediaSession.metadata = new MediaMetadata({
        title: video.title || stream.title || '',
        artist: video.author || stream.author || 'NewTube',
        artwork: video.thumbnail ? [{ src: video.thumbnail, sizes: '1280x720', type: 'image/jpeg' }] : []
      });
      navigator.mediaSession.setActionHandler('play', () => vid.play().catch(() => {}));
      navigator.mediaSession.setActionHandler('pause', () => vid.pause());
      navigator.mediaSession.setActionHandler('seekbackward', () => { vid.currentTime = Math.max(0, vid.currentTime - 10); syncAudioPos(true); });
      navigator.mediaSession.setActionHandler('seekforward', () => { vid.currentTime = Math.min(vid.duration || 99999, vid.currentTime + 10); syncAudioPos(true); });
    } catch {}
  };
  updateMediaSessionState();

  // 60fps UI tick: scrubber, SponsorBlock, single-line captions, 3-step karaoke lyrics
  const tick = () => {
    if (destroyed) return;
    const t = vid.currentTime || 0;
    const dur = vid.duration || stream.duration || 0;

    if (!dragging && dur > 0) {
      const pct = Math.min(100, (t / dur) * 100);
      scrubFill.style.width = `${pct}%`;
      scrubDot.style.left = `${pct}%`;
      timeEl.textContent = `${fmtTime(t)} / ${fmtTime(dur)}`;
      if (vid.buffered.length > 0) {
        const bEnd = vid.buffered.end(vid.buffered.length - 1);
        scrubBuf.style.width = `${Math.min(100, (bEnd / dur) * 100)}%`;
      }
    }

    // SponsorBlock live dot + skip button / auto-skip
    if (settings.sponsorBlockEnabled && sbSegs.length) {
      const seg = updateScrubberDotColor(dragging ? dragTime : t);
      if (seg && seg.uuid !== lastSkippedUuid) {
        if (settings.sponsorBlockMode === 'auto') {
          lastSkippedUuid = seg.uuid;
          vid.currentTime = seg.end;
          syncAudioPos(true);
          sbSkipBtn.classList.add('hidden');
          showToast?.(`Auto-skipped ${seg.label}`);
        } else {
          activeSkipSeg = seg;
          sbSkipBtn.textContent = `Skip ${seg.label}`;
          sbSkipBtn.classList.remove('hidden');
        }
      } else {
        activeSkipSeg = null;
        sbSkipBtn.classList.add('hidden');
      }
    }

    // Audio drift guard
    if (!vid.paused && aud && Math.abs(aud.currentTime - t) > 0.25) {
      syncAudioPos(false);
    }

    // Single-line glass captions
    if (ccEnabled && captionCues.length) {
      const cue = captionCues.find((c) => t >= c.start && t <= c.end);
      if (cue) {
        capBox.textContent = cue.text;
        capBox.classList.remove('hidden');
      } else {
        capBox.classList.add('hidden');
      }
    } else {
      capBox.classList.add('hidden');
    }

    // Music Mode 60fps word-by-word karaoke lyrics with 3-step capsule resize
    if (lyricsRes?.found && lyricsRes.lines?.length) {
      const idx = lyricsRes.lines.findIndex((l) => t >= l.start - 0.12 && t <= l.end + 0.08);
      if (idx >= 0) {
        karaokeEl.classList.remove('hidden');
        const line = lyricsRes.lines[idx];
        if (idx !== currentLineIdx && !lyricTransitioning) {
          lyricTransitioning = true;
          currentLineIdx = idx;
          karaokeEl.classList.add('lyric-exit');
          setTimeout(() => {
            if (destroyed) return;
            karaokeEl.innerHTML = line.words.map((w, wi) => `<span class="word" data-wi="${wi}">${esc(w.text)}</span>`).join(' ');
            karaokeEl.classList.remove('lyric-exit');
            lyricTransitioning = false;
          }, 115);
        } else if (!lyricTransitioning) {
          const spans = karaokeEl.querySelectorAll('.word');
          line.words.forEach((w, wi) => {
            const sp = spans[wi];
            if (sp) sp.classList.toggle('lit', t >= w.start);
          });
        }
      } else if (currentLineIdx !== -1) {
        currentLineIdx = -1;
        karaokeEl.classList.add('hidden');
      }
    }

    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);

  // Start playback explicitly
  vid.play().then(() => syncAudioPlayState()).catch(() => {});

  return {
    pause: () => vid.pause(),
    togglePlay,
    destroy: () => {
      destroyed = true;
      clearTimeout(idleTimer);
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKey);
      try { vid.pause(); vid.src = ''; } catch {}
      if (aud) { try { aud.pause(); aud.src = ''; } catch {} }
    }
  };
}

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
