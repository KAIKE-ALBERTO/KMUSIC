const { contextBridge, ipcRenderer } = require('electron');

/**
 * Bridge between the Electron main process / native controls and the KMusic
 * web player (which runs in the page world of the BrowserWindow).
 *
 * - Native media control actions (media keys, global shortcuts, tray, OS media
 *   sessions) arrive via IPC from main (`kmusic-media-control`) and are exposed
 *   to the page through the `kmusicDesktop.onMediaControl` subscription.
 * - Deep links (`kmusic://play/<videoId>`) arrive via IPC from main
 *   (`kmusic-deep-link`) and are exposed as a subscription callback.
 * - Auto-update notices arrive via IPC from main (`kmusic-update-available`) and
 *   are exposed as a subscription callback.
 */

const mediaControlListeners = new Set();

ipcRenderer.on('kmusic-media-control', (_event, action) => {
  if (typeof action !== 'string') return;
  for (const listener of mediaControlListeners) {
    try {
      listener(action);
    } catch {
      // Listener errors must not break the native control pipeline.
    }
  }
});

contextBridge.exposeInMainWorld('kmusicDesktop', {
  platform: 'electron',
  getDiscordPresence: () => ipcRenderer.invoke('kmusic-discord-status'),
  saveDiscordPresence: (settings) => ipcRenderer.invoke('kmusic-discord-save', settings),
  onDiscordSettings: callback => {
    if (typeof callback === 'function') ipcRenderer.on('kmusic-discord-open', () => callback());
  },
  openExternal: (url) => ipcRenderer.send('kmusic-open-external', url),
  sendNowPlaying: (data) => ipcRenderer.send('kmusic-now-playing', data),
  sendPlaybackProgress: (data) => ipcRenderer.send('kmusic-playback-progress', data),
  onDeepLink: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('kmusic-deep-link', handler);
    return () => ipcRenderer.removeListener('kmusic-deep-link', handler);
  },
  onUpdateAvailable: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('kmusic-update-available', handler);
    return () => ipcRenderer.removeListener('kmusic-update-available', handler);
  },
  onMediaControl: (callback) => {
    if (typeof callback !== 'function') return () => {};
    mediaControlListeners.add(callback);
    return () => mediaControlListeners.delete(callback);
  }
});
