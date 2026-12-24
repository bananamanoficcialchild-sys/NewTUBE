import { icon } from '../core/icons.js';
import { uiSounds } from '../audio/uiSounds.js';

/**
 * Native HTML5 <video> Shorts theater with blurred ambient backdrop,
 * scroll-wheel swipe, Auto-scroll on ended, double-click heart burst,
 * interactive bottom scrub bar, exact Android icons, comments drawer,
 * and right-click context menu.
 */
export function mountShortPlayer(containerEl, opts) {
  const {
    short,
    subbed,
    autoScroll,
    onToggleAutoScroll,
    onExit,
    onPrev,
    onNext,
    onToggleSub,
    onLike,
    onDownload,
    onOpenChannel,
    showToast
  } = opts;

  let destroyed = false;
  let clearDisplay = false;
  let speed = 1;
  let rafId = null;

  const startHtml = (stream) => {
    const hasNative = Boolean(stream?.ok && stream?.videoUrl);
    containerEl.innerHTML = `
      <div class="shorts-stage" id="shorts-stage">
        <div class="shorts-ambient" style="background-image:url('${esc(short.thumbnail)}')"></div>
        <button class="shorts-back-btn glass-capsule" id="shorts-exit" title="Back">
          ${icon('ic_mobile_back_arrow')}
        </button>
        <div class="shorts-phone" id="shorts-phone">
          ${hasNative
            ? `<video id="short-video" class="shorts-video" src="${esc(stream.videoUrl)}" ${autoScroll ? '' : 'loop'} playsinline autoplay></video>
               ${stream.audioUrl ? `<audio id="short-audio" src="${esc(stream.audioUrl)}" ${autoScroll ? '' : 'loop'}></audio>` : ''}`
            : `<iframe src="https://www.youtube.com/embed/${encodeURIComponent(short.id)}?autoplay=1&loop=1&playlist=${encodeURIComponent(short.id)}&rel=0" allow="autoplay; encrypted-media; fullscreen"></iframe>`
          }
          <div class="shorts-heart-layer" id="shorts-heart-layer"></div>
          <div class="shorts-overlay" id="shorts-overlay">
            <div class="shorts-meta">
              <div class="shorts-author-row">
                <span id="short-author-open" style="cursor:pointer">${esc(short.author)}</span>
                <button class="sub-tick ${subbed ? 'subscribed' : ''}" id="short-sub-btn">${subbed ? icon('ic_mobile_check') : icon('ic_mobile_add')}</button>
              </div>
              <div class="shorts-title">${esc(short.title)}</div>
            </div>
            <div class="shorts-rail">
              <button class="shorts-action" id="short-like" title="Like">${icon('ic_short_heart_outline')}</button>
              <button class="shorts-action" id="short-comments" title="Comments">${icon('ic_short_comment')}</button>
              <button class="shorts-action" id="short-dl" title="Download">${icon('ic_watch_download')}</button>
              <button class="shorts-action" id="short-menu" title="Menu">${icon('ic_mobile_more_vert')}</button>
              <button class="shorts-action" id="short-prev" title="Previous" style="transform:rotate(90deg)">${icon('ic_mobile_back_arrow')}</button>
              <button class="shorts-action" id="short-next" title="Next" style="transform:rotate(-90deg)">${icon('ic_mobile_back_arrow')}</button>
            </div>
            <div class="shorts-scrub"><div class="shorts-scrub-fill" id="shorts-scrub-fill"></div></div>
          </div>
          <div class="shorts-ctx hidden glass-panel" id="shorts-ctx">
            <button class="vp-gear-row" id="sc-autoscroll"><span>Auto-scroll</span><span class="vp-gear-val">${autoScroll ? 'On' : 'Off'}</span></button>
            <button class="vp-gear-row" id="sc-clear"><span>Clear display</span><span class="vp-gear-val">${clearDisplay ? 'On' : 'Off'}</span></button>
            <button class="vp-gear-row" id="sc-speed"><span>Playback speed</span><span class="vp-gear-val">${speed}×</span></button>
            <button class="vp-gear-row" id="sc-dl"><span>Download Short</span><span>${icon('ic_watch_download')}</span></button>
          </div>
        </div>
        <div class="shorts-comments-drawer glass-panel hidden" id="shorts-comments-drawer"></div>
      </div>`;

    const vid = containerEl.querySelector('#short-video');
    const aud = containerEl.querySelector('#short-audio');
    const fill = containerEl.querySelector('#shorts-scrub-fill');
    const ctx = containerEl.querySelector('#shorts-ctx');
    const overlay = containerEl.querySelector('#shorts-overlay');
    const heartLayer = containerEl.querySelector('#shorts-heart-layer');

    const spawnHeart = (x, y) => {
      uiSounds.play('doubleTapHeart');
      const h = document.createElement('div');
      h.className = 'heart-burst';
      h.style.left = `${x}px`;
      h.style.top = `${y}px`;
      h.innerHTML = icon('ic_short_heart_filled');
      heartLayer.appendChild(h);
      setTimeout(() => h.remove(), 750);
    };

    if (vid) {
      vid.addEventListener('click', () => { if (vid.paused) vid.play().catch(() => {}); else vid.pause(); });
      vid.addEventListener('dblclick', (e) => {
        const rect = heartLayer.getBoundingClientRect();
        spawnHeart(e.clientX - rect.left, e.clientY - rect.top);
        onLike?.();
      });
      vid.addEventListener('playing', () => {
        if (aud) {
          aud.currentTime = vid.currentTime;
          aud.playbackRate = vid.playbackRate;
          aud.play().catch(() => {});
        }
      });
      vid.addEventListener('pause', () => { if (aud) aud.pause(); });
      vid.addEventListener('seeked', () => { if (aud) aud.currentTime = vid.currentTime; });
      vid.addEventListener('ended', () => { if (autoScroll) onNext?.(); });
      vid.play().catch(() => {});

      const tick = () => {
        if (destroyed) return;
        const dur = vid.duration || 0;
        if (dur > 0 && fill) fill.style.width = `${Math.min(100, (vid.currentTime / dur) * 100)}%`;
        if (aud && !vid.paused && Math.abs(aud.currentTime - vid.currentTime) > 0.22) {
          try { aud.currentTime = vid.currentTime; } catch {}
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    }

    let wheelLock = false;
    containerEl.querySelector('#shorts-stage').onwheel = (e) => {
      if (e.target.closest('#shorts-comments-drawer')) return;
      if (wheelLock || Math.abs(e.deltaY) < 28) return;
      wheelLock = true;
      if (e.deltaY > 0) onNext?.(); else onPrev?.();
      setTimeout(() => { wheelLock = false; }, 380);
    };

    containerEl.querySelector('#shorts-exit').onclick = () => onExit?.();
    containerEl.querySelector('#short-prev').onclick = () => onPrev?.();
    containerEl.querySelector('#short-next').onclick = () => onNext?.();
    containerEl.querySelector('#short-like').onclick = () => {
      spawnHeart(heartLayer.clientWidth / 2, heartLayer.clientHeight / 2);
      onLike?.();
    };
    containerEl.querySelector('#short-sub-btn').onclick = (e) => onToggleSub?.(e.currentTarget);
    containerEl.querySelector('#short-dl').onclick = () => onDownload?.();
    if (short.authorId) containerEl.querySelector('#short-author-open').onclick = () => onOpenChannel?.(short.authorId);

    const toggleCtx = (e) => { e?.stopPropagation(); ctx.classList.toggle('hidden'); };
    containerEl.querySelector('#short-menu').onclick = toggleCtx;
    containerEl.querySelector('#shorts-phone').oncontextmenu = (e) => { e.preventDefault(); toggleCtx(); };
    containerEl.querySelector('#sc-autoscroll').onclick = () => { ctx.classList.add('hidden'); onToggleAutoScroll?.(); };
    containerEl.querySelector('#sc-clear').onclick = () => {
      clearDisplay = !clearDisplay;
      overlay.classList.toggle('cleared', clearDisplay);
      ctx.classList.add('hidden');
      showToast?.(clearDisplay ? 'Display cleared — click menu to restore' : 'Display restored');
    };
    containerEl.querySelector('#sc-speed').onclick = () => {
      speed = speed === 1 ? 1.5 : (speed === 1.5 ? 2 : 1);
      if (vid) vid.playbackRate = speed;
      if (aud) aud.playbackRate = speed;
      ctx.querySelector('#sc-speed .vp-gear-val').textContent = `${speed}×`;
      showToast?.(`Speed: ${speed}×`);
    };
    containerEl.querySelector('#sc-dl').onclick = () => { ctx.classList.add('hidden'); onDownload?.(); };

    containerEl.querySelector('#short-comments').onclick = async () => {
      uiSounds.play('commentAction');
      const dr = containerEl.querySelector('#shorts-comments-drawer');
      dr.classList.toggle('hidden');
      if (!dr.classList.contains('hidden')) {
        dr.innerHTML = `<div class="modal-title">Comments</div><p class="modal-sub">Loading…</p>`;
        const c = await window.newtube.yt.comments(short.id);
        dr.innerHTML = `<div class="modal-title">Comments (${c.comments.length})</div>` +
          (c.comments.map((cm) => `
            <div class="comment-item">
              <img src="${esc(cm.avatar)}" alt="" />
              <div><div class="comment-author">${esc(cm.author)}<span>${esc(cm.published)}</span></div><div class="comment-text">${esc(cm.text)}</div></div>
            </div>`).join('') || '<p class="modal-sub">No comments available.</p>');
      }
    };
  };

  // Show loading poster instantly, then mount native video stream
  containerEl.innerHTML = `
    <div class="shorts-stage">
      <div class="shorts-ambient" style="background-image:url('${esc(short.thumbnail)}')"></div>
      <div class="shorts-phone" style="display:grid;place-items:center">
        <img src="${esc(short.thumbnail)}" style="width:100%;height:100%;object-fit:cover;opacity:0.55" alt="" />
        <div class="vp-spinner"></div>
      </div>
    </div>`;

  window.newtube.yt.stream(short.id, 1080).then((stream) => {
    if (!destroyed) startHtml(stream);
  }).catch(() => {
    if (!destroyed) startHtml(null);
  });

  return {
    destroy: () => {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      const vid = containerEl.querySelector('#short-video');
      const aud = containerEl.querySelector('#short-audio');
      if (vid) { try { vid.pause(); vid.src = ''; } catch {} }
      if (aud) { try { aud.pause(); aud.src = ''; } catch {} }
    }
  };
}

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
