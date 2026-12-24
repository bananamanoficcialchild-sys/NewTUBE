const { contextBridge, ipcRenderer } = require('electron');

function on(channel, cb) {
  const fn = (_, data) => cb(data);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
}

contextBridge.exposeInMainWorld('newtube', {
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    onMaximized: (cb) => on('window:maximized', cb)
  },
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (patch) => ipcRenderer.invoke('settings:update', patch)
  },
  system: {
    info: () => ipcRenderer.invoke('system:info'),
    onThemeUpdated: (cb) => on('system:themeUpdated', cb)
  },
  library: {
    get: () => ipcRenderer.invoke('library:get'),
    addHistory: (v) => ipcRenderer.invoke('library:addHistory', v),
    toggleWatchLater: (v) => ipcRenderer.invoke('library:toggleWatchLater', v),
    toggleLike: (v) => ipcRenderer.invoke('library:toggleLike', v),
    toggleSubscribe: (c) => ipcRenderer.invoke('library:toggleSubscribe', c)
  },
  yt: {
    authState: () => ipcRenderer.invoke('yt:authState'),
    signInTv: () => ipcRenderer.invoke('yt:signInTv'),
    signOut: () => ipcRenderer.invoke('yt:signOut'),
    onAuthEvent: (cb) => on('yt:authEvent', cb),
    home: (musicMode) => ipcRenderer.invoke('yt:home', musicMode),
    subs: () => ipcRenderer.invoke('yt:subs'),
    shorts: (opts) => ipcRenderer.invoke('yt:shorts', opts),
    explore: (category) => ipcRenderer.invoke('yt:explore', category),
    search: (q) => ipcRenderer.invoke('yt:search', q),
    video: (id) => ipcRenderer.invoke('yt:video', id),
    stream: (id, maxHeight = 1080) => ipcRenderer.invoke('yt:stream', { id, maxHeight }),
    captions: (url) => ipcRenderer.invoke('yt:captions', url),
    comments: (id) => ipcRenderer.invoke('yt:comments', id),
    channel: (id) => ipcRenderer.invoke('yt:channel', id)
  },
  sb: { segments: (id) => ipcRenderer.invoke('sb:segments', id) },
  ryd: { votes: (id) => ipcRenderer.invoke('ryd:votes', id) },
  lyrics: { fetch: (args) => ipcRenderer.invoke('lyrics:fetch', args) },
  downloads: {
    list: () => ipcRenderer.invoke('downloads:list'),
    start: (args) => ipcRenderer.invoke('downloads:start', args),
    remove: (id) => ipcRenderer.invoke('downloads:remove', id),
    openFolder: () => ipcRenderer.invoke('downloads:openFolder'),
    markShortWatched: (id) => ipcRenderer.invoke('downloads:markShortWatched', id),
    onUpdated: (cb) => on('downloads:updated', cb),
    onProgress: (cb) => on('downloads:progress', cb)
  },
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    onStatus: (cb) => on('update:status', cb)
  },
  onMediaKey: (cb) => on('media:key', cb)
});
