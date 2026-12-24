const { app, BrowserWindow, ipcMain, nativeTheme, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { Store } = require('./store');
const { resolvePlaybackStream, fetchCaptionCues } = require('./stream');

process.on('uncaughtException', (err) => {
  try {
    fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), `[${new Date().toISOString()}] uncaughtException: ${err?.stack || err}\n`);
  } catch {}
});
process.on('unhandledRejection', (err) => {
  try {
    fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), `[${new Date().toISOString()}] unhandledRejection: ${err?.stack || err}\n`);
  } catch {}
});
const { detectHardwareTier } = require('./hardware');
const { YouTubeEngine } = require('./innertube');
const { getSponsorSegments, getDislikes } = require('./sponsorblock');
const { fetchLyrics } = require('./lyrics');
const { DownloadManager } = require('./downloader');
const { initUpdater, checkForUpdates } = require('./updater');
const { getWindowsAccentHex, createTray, registerMediaKeys, cleanupDesktopIntegrations } = require('./desktop');

let mainWindow = null;
let isQuitting = false;
let store = null;
let ytEngine = null;
let downloadManager = null;

function createWindow() {
  const bounds = store.getSettings().windowBounds || { width: 1360, height: 840 };
  mainWindow = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    minWidth: 520,
    minHeight: 600,
    frame: false,
    titleBarStyle: 'hidden',
    icon: path.join(__dirname, '../../assets/icon.ico'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141417' : '#efeff3',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: false
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../dist/renderer/index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('resize', () => {
    if (!mainWindow.isMaximized()) {
      const [width, height] = mainWindow.getSize();
      store.updateSettings({ windowBounds: { width, height } });
    }
  });

  mainWindow.on('maximize', () => mainWindow.webContents.send('window:maximized', true));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window:maximized', false));

  mainWindow.on('close', (e) => {
    if (!isQuitting && store.getSettings().trayOnClose) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function registerIpc() {
  const send = (channel, payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
  };

  // Window chrome
  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:toggleMaximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:isMaximized', () => Boolean(mainWindow?.isMaximized()));
  ipcMain.handle('shell:openExternal', (_, url) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) shell.openExternal(url);
  });

  // Settings & system info
  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:update', (_, patch) => {
    const updated = store.updateSettings(patch);
    if (patch?.appearanceMode) nativeTheme.themeSource = patch.appearanceMode;
    return updated;
  });
  ipcMain.handle('system:info', () => ({
    hardware: detectHardwareTier(),
    accentColor: getWindowsAccentHex(),
    isDark: nativeTheme.shouldUseDarkColors,
    version: app.getVersion(),
    platform: process.platform
  }));

  // Library (local Watch Later, History, Likes)
  ipcMain.handle('library:get', () => store.getLibrary());
  ipcMain.handle('library:addHistory', (_, video) => {
    const lib = store.getLibrary();
    lib.history = [video, ...lib.history.filter((v) => v.id !== video.id)].slice(0, 200);
    store.saveLibrary();
    return lib;
  });
  ipcMain.handle('library:toggleWatchLater', (_, video) => {
    const lib = store.getLibrary();
    const exists = lib.watchLater.some((v) => v.id === video.id);
    lib.watchLater = exists ? lib.watchLater.filter((v) => v.id !== video.id) : [video, ...lib.watchLater];
    store.saveLibrary();
    return { saved: !exists, library: lib };
  });
  ipcMain.handle('library:toggleLike', (_, video) => {
    const lib = store.getLibrary();
    const exists = lib.liked.some((v) => v.id === video.id);
    lib.liked = exists ? lib.liked.filter((v) => v.id !== video.id) : [video, ...lib.liked];
    store.saveLibrary();
    return { liked: !exists, library: lib };
  });
  ipcMain.handle('library:toggleSubscribe', (_, channel) => {
    const lib = store.getLibrary();
    const exists = lib.subscriptions.some((c) => c.id === channel.id);
    lib.subscriptions = exists ? lib.subscriptions.filter((c) => c.id !== channel.id) : [channel, ...lib.subscriptions];
    store.saveLibrary();
    return { subscribed: !exists, library: lib };
  });

  // YouTube / InnerTube
  ipcMain.handle('yt:authState', () => ytEngine.getAuthState());
  ipcMain.handle('yt:signInTv', () => ytEngine.startTvSignIn((evt) => send('yt:authEvent', evt)));
  ipcMain.handle('yt:signOut', () => ytEngine.signOut());
  ipcMain.handle('yt:home', (_, musicMode) => ytEngine.getHomeFeed(musicMode));
  ipcMain.handle('yt:subs', () => ytEngine.getSubscriptionsFeed());
  ipcMain.handle('yt:shorts', (_, opts) => ytEngine.getShortsFeed(opts?.musicMode, opts?.query));
  ipcMain.handle('yt:explore', (_, category) => ytEngine.getExploreFeed(category));
  ipcMain.handle('yt:search', (_, query) => ytEngine.search(query));
  ipcMain.handle('yt:video', (_, id) => ytEngine.getVideoInfo(id));
  ipcMain.handle('yt:stream', (_, opts) => resolvePlaybackStream(opts?.id, opts?.maxHeight || 1080));
  ipcMain.handle('yt:captions', (_, url) => fetchCaptionCues(url));
  ipcMain.handle('yt:comments', (_, id) => ytEngine.getComments(id));
  ipcMain.handle('yt:channel', (_, id) => ytEngine.getChannel(id));

  // Extras
  ipcMain.handle('sb:segments', (_, id) => getSponsorSegments(id));
  ipcMain.handle('ryd:votes', (_, id) => getDislikes(id));
  ipcMain.handle('lyrics:fetch', (_, args) => fetchLyrics(args.title, args.artist, args.duration));

  // Downloads
  ipcMain.handle('downloads:list', () => downloadManager.list());
  ipcMain.handle('downloads:start', (_, args) => downloadManager.start(args));
  ipcMain.handle('downloads:remove', (_, id) => downloadManager.remove(id));
  ipcMain.handle('downloads:openFolder', () => downloadManager.openFolder());
  ipcMain.handle('downloads:markShortWatched', (_, id) => downloadManager.markShortWatched(id));

  // Updates
  ipcMain.handle('update:check', () => checkForUpdates());
}

app.whenReady().then(() => {
  store = new Store();
  nativeTheme.themeSource = store.getSettings().appearanceMode || 'system';
  ytEngine = new YouTubeEngine(store);
  downloadManager = new DownloadManager(store, (ch, data) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(ch, data);
  });

  registerIpc();
  // Ensure YouTube embed fallbacks & googlevideo streams always send valid Referer/Origin (fixes Error 153)
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['*://*.youtube.com/*', '*://*.youtube-nocookie.com/*', '*://*.googlevideo.com/*'] },
    (details, callback) => {
      details.requestHeaders.Referer = 'https://www.youtube.com/';
      if (!details.url.includes('googlevideo.com')) {
        details.requestHeaders.Origin = 'https://www.youtube.com';
      }
      callback({ requestHeaders: details.requestHeaders });
    }
  );
  createWindow();
  initUpdater(() => mainWindow);
  createTray(() => mainWindow, () => {
    isQuitting = true;
    app.quit();
  });
  registerMediaKeys(() => mainWindow);

  nativeTheme.on('updated', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('system:themeUpdated', {
        isDark: nativeTheme.shouldUseDarkColors,
        accentColor: getWindowsAccentHex()
      });
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  cleanupDesktopIntegrations();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !store?.getSettings().trayOnClose) {
    app.quit();
  }
});
