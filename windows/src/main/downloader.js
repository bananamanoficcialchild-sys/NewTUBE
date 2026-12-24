const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { shell } = require('electron');
const { resolveYtDlpPath } = require('./stream');

const ONE_HOUR_MS = 60 * 60 * 1000;

class DownloadManager {
  constructor(store, notifyFn) {
    this.store = store;
    this.notify = notifyFn;
    this.active = new Map();
    this._startShortsCleanupLoop();
  }

  getDownloadDir() {
    const dir = this.store.getSettings().downloadDir;
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  list() {
    return this.store.getDownloads().items || [];
  }

  openFolder() {
    shell.openPath(this.getDownloadDir());
  }

  _startShortsCleanupLoop() {
    setInterval(() => {
      const data = this.store.getDownloads();
      const now = Date.now();
      let changed = false;
      data.items = (data.items || []).filter((item) => {
        if (item.isShort && item.watchedAt && (now - item.watchedAt) >= ONE_HOUR_MS) {
          try {
            if (item.filePath && fs.existsSync(item.filePath)) fs.unlinkSync(item.filePath);
          } catch {}
          changed = true;
          return false;
        }
        return true;
      });
      if (changed) {
        this.store.saveDownloads();
        this.notify('downloads:updated', data.items);
      }
    }, 60 * 1000);
  }

  markShortWatched(videoId) {
    const data = this.store.getDownloads();
    let changed = false;
    for (const item of data.items || []) {
      if (item.id === videoId && item.isShort && !item.watchedAt) {
        item.watchedAt = Date.now();
        changed = true;
      }
    }
    if (changed) {
      this.store.saveDownloads();
      this.notify('downloads:updated', data.items);
    }
  }

  remove(id) {
    const proc = this.active.get(id);
    if (proc) {
      proc.kill();
      this.active.delete(id);
    }
    const data = this.store.getDownloads();
    const target = (data.items || []).find((i) => i.downloadId === id);
    if (target?.filePath && fs.existsSync(target.filePath)) {
      try { fs.unlinkSync(target.filePath); } catch {}
    }
    data.items = (data.items || []).filter((i) => i.downloadId !== id);
    this.store.saveDownloads();
    this.notify('downloads:updated', data.items);
    return { ok: true };
  }

  start({ id, title, author, thumbnail, type = 'video', format = 'mp4', quality = '1080p', isShort = false, fromSearch = false }) {
    const dir = this.getDownloadDir();
    const downloadId = `${id}-${Date.now()}`;
    const url = `https://www.youtube.com/watch?v=${id}`;
    const outTpl = path.join(dir, '%(title).120B.%(ext)s');

    const args = ['--newline', '--no-warnings', '-o', outTpl];
    if (type === 'audio') {
      const audioFmt = ['mp3', 'm4a', 'opus', 'wav'].includes(format) ? format : 'mp3';
      args.push('-x', '--audio-format', audioFmt, '--audio-quality', '0');
    } else {
      const maxH = parseInt(quality, 10) || 1080;
      const ext = ['mp4', 'webm'].includes(format) ? format : 'mp4';
      args.push('-f', `bestvideo[height<=${maxH}]+bestaudio/best[height<=${maxH}]/best`);
      args.push('--merge-output-format', ext);
    }
    args.push(url);

    const record = {
      downloadId,
      id,
      title: title || id,
      author: author || '',
      thumbnail: thumbnail || '',
      type,
      format,
      quality,
      isShort,
      fromSearch,
      progress: 0,
      status: 'starting',
      filePath: '',
      createdAt: Date.now(),
      watchedAt: null
    };

    const data = this.store.getDownloads();
    data.items = [record, ...(data.items || [])];
    this.store.saveDownloads();
    this.notify('downloads:updated', data.items);

    try {
      const proc = spawn(resolveYtDlpPath(), args, { windowsHide: true });
      this.active.set(downloadId, proc);

      proc.stdout.on('data', (chunk) => {
        const text = chunk.toString();
        const pm = text.match(/(\d+(?:\.\d+)?)%/);
        if (pm) {
          record.progress = Math.min(99, parseFloat(pm[1]));
          record.status = 'downloading';
          this.notify('downloads:progress', { downloadId, progress: record.progress, status: record.status });
        }
        const destMatch = text.match(/Destination:\s+(.+)/) || text.match(/Merging formats into\s+"(.+)"/);
        if (destMatch) record.filePath = destMatch[1].trim();
      });

      proc.on('error', () => {
        record.status = 'missing_ytdlp';
        record.error = 'yt-dlp not found on PATH. Install yt-dlp & ffmpeg to save files locally.';
        this.active.delete(downloadId);
        this.store.saveDownloads();
        this.notify('downloads:updated', data.items);
      });

      proc.on('close', (code) => {
        this.active.delete(downloadId);
        if (record.status === 'missing_ytdlp') return;
        record.progress = code === 0 ? 100 : record.progress;
        record.status = code === 0 ? 'complete' : 'error';
        this.store.saveDownloads();
        this.notify('downloads:updated', data.items);
      });
    } catch (err) {
      record.status = 'error';
      record.error = err.message;
      this.store.saveDownloads();
      this.notify('downloads:updated', data.items);
    }

    return { ok: true, downloadId };
  }
}

module.exports = { DownloadManager };
