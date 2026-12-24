const { Tray, Menu, globalShortcut, systemPreferences, nativeImage } = require('electron');
const path = require('path');

let tray = null;

function getWindowsAccentHex() {
  try {
    if (process.platform === 'win32') {
      const color = systemPreferences.getAccentColor(); // rrggbbaa
      if (color && color.length >= 6) return `#${color.slice(0, 6)}`;
    }
  } catch {}
  return '#e00024';
}

function createTray(winGetter, onQuit) {
  try {
    const icoPath = path.join(__dirname, '../../assets/icon.ico');
    const img = nativeImage.createFromPath(icoPath);
    tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: 16, height: 16 }));
    tray.setToolTip('NewTube');

    const menu = Menu.buildFromTemplate([
      {
        label: 'Show NewTube',
        click: () => {
          const w = winGetter();
          if (w) { w.show(); w.focus(); }
        }
      },
      {
        label: 'Play / Pause',
        click: () => winGetter()?.webContents.send('media:key', 'playpause')
      },
      {
        label: 'Next Track',
        click: () => winGetter()?.webContents.send('media:key', 'next')
      },
      {
        label: 'Previous Track',
        click: () => winGetter()?.webContents.send('media:key', 'prev')
      },
      { type: 'separator' },
      { label: 'Quit NewTube', click: onQuit }
    ]);
    tray.setContextMenu(menu);
    tray.on('click', () => {
      const w = winGetter();
      if (w) {
        if (w.isVisible()) w.focus();
        else w.show();
      }
    });
  } catch (err) {
    console.warn('[Tray] skipped:', err.message);
  }
  return tray;
}

function registerMediaKeys(winGetter) {
  const bindings = [
    ['MediaPlayPause', 'playpause'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'prev'],
    ['MediaStop', 'stop']
  ];
  for (const [accel, action] of bindings) {
    try {
      globalShortcut.register(accel, () => {
        winGetter()?.webContents.send('media:key', action);
      });
    } catch {}
  }
}

function cleanupDesktopIntegrations() {
  globalShortcut.unregisterAll();
  if (tray) {
    tray.destroy();
    tray = null;
  }
}

module.exports = { getWindowsAccentHex, createTray, registerMediaKeys, cleanupDesktopIntegrations };
