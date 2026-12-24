const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

const DEFAULT_SETTINGS = {
  theme: 'newtube',          // newtube | gold | purple | ocean | emerald | rose | sunset | wallpaper | google
  appearanceMode: 'system',  // system | light | dark
  animationStyle: 'liquid',  // liquid | silky | snappy | playful | minimal
  glassiness: 0.78,          // 0 (frosted) .. 1 (full liquid glass)
  ripplesEnabled: true,
  animationStrength: 1.0,    // 0 .. 1.5
  performanceTier: 'auto',   // auto | ultra | high | balanced | lite
  youtubeIdenticalLook: false,
  introEnabled: true,
  introSoundEnabled: true,
  uiSoundsEnabled: true,
  uiSoundVolume: 0.55,
  navMode: 'auto',           // auto | bottom | rail
  sponsorBlockEnabled: true,
  sponsorBlockMode: 'ask',   // ask | auto
  deArrowEnabled: false,
  rydEnabled: true,
  autoScrollShorts: false,
  downloadDir: '',
  defaultVideoQuality: '1080p',
  defaultAudioFormat: 'mp3',
  nerdStuffEnabled: false,
  nerdShowCodecs: true,
  nerdShowBitrates: true,
  nerdShowFormats: true,
  trayOnClose: true,
  discordRpcEnabled: true,
  autoCheckUpdates: true,
  lastYoutubeUiCheck: 0,
  windowBounds: { width: 1360, height: 840 }
};

class Store {
  constructor() {
    this.dir = path.join(app.getPath('userData'), 'newtube-data');
    this.settingsPath = path.join(this.dir, 'settings.json');
    this.secretsPath = path.join(this.dir, 'session.bin');
    this.libraryPath = path.join(this.dir, 'library.json');
    this.downloadsPath = path.join(this.dir, 'downloads.json');
    this._ensureDir();
    this.settings = this._readJson(this.settingsPath, DEFAULT_SETTINGS, true);
    if (!this.settings.downloadDir) {
      this.settings.downloadDir = path.join(app.getPath('downloads'), 'NewTube');
    }
    this.library = this._readJson(this.libraryPath, {
      history: [],
      watchLater: [],
      liked: [],
      playlists: [],
      subscriptions: [],
      watchedShorts: {}
    });
    this.downloads = this._readJson(this.downloadsPath, {
      items: [],
      watchedPlaylists: []
    });
  }

  _ensureDir() {
    fs.mkdirSync(this.dir, { recursive: true });
  }

  _readJson(filePath, fallback, mergeDefaults = false) {
    try {
      if (!fs.existsSync(filePath)) return structuredClone(fallback);
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return mergeDefaults ? { ...DEFAULT_SETTINGS, ...parsed } : parsed;
    } catch {
      return structuredClone(fallback);
    }
  }

  _writeJson(filePath, data) {
    try {
      this._ensureDir();
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tmp, filePath);
    } catch (err) {
      console.error('[Store] write failed:', err.message);
    }
  }

  getSettings() {
    return { ...this.settings };
  }

  updateSettings(patch) {
    this.settings = { ...this.settings, ...patch };
    this._writeJson(this.settingsPath, this.settings);
    return this.getSettings();
  }

  getLibrary() {
    return this.library;
  }

  saveLibrary() {
    this._writeJson(this.libraryPath, this.library);
  }

  getDownloads() {
    return this.downloads;
  }

  saveDownloads() {
    this._writeJson(this.downloadsPath, this.downloads);
  }

  saveSession(sessionObj) {
    try {
      this._ensureDir();
      const raw = JSON.stringify(sessionObj);
      if (safeStorage.isEncryptionAvailable()) {
        fs.writeFileSync(this.secretsPath, safeStorage.encryptString(raw));
      } else {
        fs.writeFileSync(this.secretsPath, Buffer.from(raw, 'utf8'));
      }
    } catch (err) {
      console.error('[Store] saveSession failed:', err.message);
    }
  }

  loadSession() {
    try {
      if (!fs.existsSync(this.secretsPath)) return null;
      const buf = fs.readFileSync(this.secretsPath);
      const raw = safeStorage.isEncryptionAvailable()
        ? safeStorage.decryptString(buf)
        : buf.toString('utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  clearSession() {
    try {
      if (fs.existsSync(this.secretsPath)) fs.unlinkSync(this.secretsPath);
    } catch {}
  }
}

module.exports = { Store, DEFAULT_SETTINGS };
