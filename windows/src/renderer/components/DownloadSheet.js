import { uiSounds } from '../audio/uiSounds.js';

export function openDownloadSheet(video, settings, showToast, onStarted) {
  const root = document.getElementById('modal-root');
  if (!root || !video) return;
  const nerd = Boolean(settings.nerdStuffEnabled);

  let mode = 'video';
  let quality = settings.defaultVideoQuality || '1080p';
  let format = mode === 'video' ? 'mp4' : (settings.defaultAudioFormat || 'mp3');

  const render = () => {
    const qualities = mode === 'video'
      ? ['2160p', '1440p', '1080p', '720p', '480p']
      : ['Best', '320kbps', '192kbps', '128kbps'];
    const formats = mode === 'video' ? ['mp4', 'webm'] : ['mp3', 'm4a', 'opus', 'wav'];

    root.innerHTML = `
      <div class="modal-card glass-panel">
        <div class="modal-title">Download</div>
        <div class="modal-sub">${escapeHtml(video.title || '')}</div>

        <div class="rail-tabs" style="margin-bottom:14px">
          <button class="rail-tab ${mode === 'video' ? 'active' : ''}" data-mode="video">Download video</button>
          <button class="rail-tab ${mode === 'audio' ? 'active' : ''}" data-mode="audio">Download audio</button>
        </div>

        <div class="settings-row">
          <div>
            <div class="row-title">Quality</div>
            <div class="row-desc">${mode === 'video' ? 'Saved directly to Downloads\\NewTube\\' : 'High-quality audio extraction'}</div>
          </div>
          <select id="dl-quality" class="select-pill">
            ${qualities.map((q) => `<option value="${q}" ${q === quality ? 'selected' : ''}>${q}</option>`).join('')}
          </select>
        </div>

        ${(nerd || mode === 'audio') ? `
        <div class="settings-row">
          <div>
            <div class="row-title">Format</div>
            <div class="row-desc">${nerd ? 'Visible because Nerd stuff is on' : 'MP3 & M4A recommended'}</div>
          </div>
          <select id="dl-format" class="select-pill">
            ${formats.map((f) => `<option value="${f}" ${f === format ? 'selected' : ''}>${f.toUpperCase()}</option>`).join('')}
          </select>
        </div>` : ''}

        <div class="modal-actions">
          <button class="btn-glass" id="dl-cancel">Cancel</button>
          <button class="btn-primary" id="dl-go">Start Download</button>
        </div>
      </div>`;
    root.classList.remove('hidden');

    root.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.onclick = () => {
        uiSounds.play('click');
        mode = btn.dataset.mode;
        format = mode === 'video' ? 'mp4' : 'mp3';
        quality = mode === 'video' ? '1080p' : 'Best';
        render();
      };
    });
    root.querySelector('#dl-quality').onchange = (e) => { quality = e.target.value; };
    const fmtEl = root.querySelector('#dl-format');
    if (fmtEl) fmtEl.onchange = (e) => { format = e.target.value; };
    root.querySelector('#dl-cancel').onclick = () => root.classList.add('hidden');
    root.querySelector('#dl-go').onclick = async () => {
      uiSounds.play('downloadAction');
      root.classList.add('hidden');
      const res = await window.newtube.downloads.start({
        id: video.id,
        title: video.title,
        author: video.author,
        thumbnail: video.thumbnail,
        type: mode,
        format,
        quality,
        isShort: Boolean(video.isShort),
        fromSearch: Boolean(video.fromSearch)
      });
      if (res?.ok) {
        showToast('Download queued → Downloads\\NewTube\\');
        onStarted?.();
      }
    };
  };

  render();
  root.onclick = (e) => { if (e.target === root) root.classList.add('hidden'); };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
