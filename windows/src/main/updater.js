const { autoUpdater } = require('electron-updater');
const { app } = require('electron');

const REPO_API = 'https://api.github.com/repos/bananamanoficcialchild-sys/NewTUBE/releases/latest';

function initUpdater(winGetter) {
  autoUpdater.autoDownload = false;
  autoUpdater.on('update-available', (info) => {
    const win = winGetter();
    if (win) win.webContents.send('update:status', { state: 'available', version: info.version });
  });
  autoUpdater.on('update-not-available', () => {
    const win = winGetter();
    if (win) win.webContents.send('update:status', { state: 'latest', version: app.getVersion() });
  });
  autoUpdater.on('download-progress', (p) => {
    const win = winGetter();
    if (win) win.webContents.send('update:status', { state: 'downloading', percent: Math.round(p.percent) });
  });
  autoUpdater.on('update-downloaded', (info) => {
    const win = winGetter();
    if (win) win.webContents.send('update:status', { state: 'ready', version: info.version });
  });
  autoUpdater.on('error', () => {});
}

async function checkForUpdates() {
  try {
    const res = await fetch(REPO_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'NewTube-Windows' }
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const release = await res.json();
    const latestTag = (release.tag_name || '').replace(/^v/i, '');
    const current = app.getVersion();
    const windowsAsset = (release.assets || []).find((a) => /windows.*\.exe$/i.test(a.name));
    return {
      ok: true,
      currentVersion: current,
      latestVersion: latestTag || current,
      hasUpdate: Boolean(latestTag && compareVersions(latestTag, current) > 0),
      releaseUrl: release.html_url,
      windowsDownloadUrl: windowsAsset?.browser_download_url || null,
      notes: release.body || ''
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function compareVersions(a, b) {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

module.exports = { initUpdater, checkForUpdates };
