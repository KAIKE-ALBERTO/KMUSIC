const { app, BrowserWindow, Menu, Tray, shell, globalShortcut, ipcMain, protocol, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { DiscordPresence, validClientId } = require('./discord-presence');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');
const readline = require('readline');

const APP_URL = process.env.KMUSIC_DESKTOP_URL || 'http://127.0.0.1:5000/';
const APP_ID = 'com.kaike.kmusic.desktop';
const backgroundTest = process.argv.includes('--kmusic-background-test');
const WEB_ROOT = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..', 'web');
if (backgroundTest) {
  app.setPath('userData', fs.mkdtempSync(path.join(app.getPath('temp'), 'kmusic-test-')));
}
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
const ICON = path.join(__dirname, 'build', 'icon.ico');
const MEDIA_HELPER = app.isPackaged
  ? path.join(process.resourcesPath, 'KMusic.MediaControls.exe')
  : path.join(__dirname, 'build', 'KMusic.MediaControls.exe');
const KMUSIC_UPDATE_REPO = process.env.KMUSIC_UPDATE_REPO || 'KAIKE-ALBERTO/KMUSIC';
const discord = new DiscordPresence();
const settingsPath = path.join(app.getPath('userData'), 'discord-presence.json');

function readDiscordSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    if (validClientId(saved.clientId) || (saved.clientId === '' && saved.enabled === false)) {
      return { clientId: saved.clientId, enabled: saved.enabled === true };
    }
  } catch {}
  const clientId = process.env.KMUSIC_DISCORD_CLIENT_ID;
  return validClientId(clientId) ? { clientId, enabled: true } : { clientId: '', enabled: false };
}

let discordSettings = readDiscordSettings();

let mainWindow = null;
let tray = null;
let isQuitting = false;
let pendingDeepLinkVideoId = null;
let lastNowPlaying = null;
let windowsMedia = null;
let windowsMediaUnavailable = false;

// Custom scheme used by deep links: kmusic://play/<videoId>
protocol.registerSchemesAsPrivileged([
  { scheme: 'kmusic', privileges: { scheme: 'kmusic', host: '', path: true, secure: true, standard: true } }
]);

// Single instance: deep links must be forwarded to the running window instead
// of spawning a second independent app instance.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

function extractDeepLinkVideoId(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'kmusic:') return null;
    // Custom schemes are parsed as host="play", pathname="/<videoId>" by the
    // WHATWG URL parser, so combine both parts before matching.
    const path = `${parsed.host || ''}${parsed.pathname || ''}`;
    const match = path.match(/^\/?play\/([a-zA-Z0-9_-]{11})/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function sendDeepLink(videoId) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('kmusic-deep-link', { videoId });
  } else {
    pendingDeepLinkVideoId = videoId;
  }
}

function handleDeepLink(url) {
  console.log('[kmusic] deep link recebido:', url);
  const videoId = extractDeepLinkVideoId(url);
  if (videoId) sendDeepLink(videoId);
}

async function checkForUpdates() {
  try {
    const res = await fetch(`https://api.github.com/repos/${KMUSIC_UPDATE_REPO}/releases/latest`, {
      headers: { 'User-Agent': 'KMusic-Desktop' }
    });
    if (!res.ok) return;
    const data = await res.json();
    const latest = typeof data.tag_name === 'string' ? data.tag_name : null;
    const current = app.getVersion();
    const normalize = (value) => String(value || '').replace(/^v/i, '');
    if (!latest || normalize(latest) === normalize(current)) return;
    const downloadUrl = typeof data.html_url === 'string' ? data.html_url : `https://github.com/${KMUSIC_UPDATE_REPO}/releases/latest`;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('kmusic-update-available', { version: latest, downloadUrl });
    }
  } catch {
    // Offline / API blocked: updater check is best-effort.
  }
}

const bundledSessions = new WeakSet();

function installBundledWeb(session) {
  if (!fs.existsSync(path.join(WEB_ROOT, 'index.html'))) return;
  const appOrigin = new URL(APP_URL);
  if (bundledSessions.has(session)) return;
  bundledSessions.add(session);
  session.protocol.handle(appOrigin.protocol.slice(0, -1), async (request) => {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.origin === appOrigin.origin) {
      const filename = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      if (/^(index\.html|manifest\.json|sw\.js|(css|js|assets)\/[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*)$/.test(filename)
          && !filename.split('/').some(part => part === '.' || part === '..')) {
        const file = path.join(WEB_ROOT, filename);
        if (fs.existsSync(file) && fs.statSync(file).isFile()) {
          return session.fetch(pathToFileURL(file).href);
        }
      }
    }
    if (url.origin === 'https://www.youtube-nocookie.com' &&
        /^\/embed\/[A-Za-z0-9_-]{11}$/.test(url.pathname) &&
        url.searchParams.get('origin') === appOrigin.origin) {
      // The bundled renderer is served at this origin. Preserve its identity
      // when forwarding the official embedded player through Electron.
      const headers = new Headers(request.headers);
      headers.set('Referer', appOrigin.origin + '/');
      return session.fetch(request, {
        bypassCustomProtocolHandlers: true,
        headers,
        referrer: appOrigin.origin + '/',
        referrerPolicy: 'origin'
      });
    }
    return session.fetch(request, { bypassCustomProtocolHandlers: true });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 820,
    minHeight: 600,
    title: 'KMusic',
    icon: ICON,
    backgroundColor: '#08080c',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      partition: 'persist:kmusic'
    }
  });

  // Look like a regular browser to the site: layout-fit.js treats unknown
  // user agents as "web" and applies the desktop layout.
  mainWindow.webContents.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  );

  mainWindow.once('ready-to-show', () => {
    if (backgroundTest) return;
    const window = mainWindow;
    const show = () => {
      if (!window || window.isDestroyed()) return;
      window.show();
      window.focus();
    };
    if (process.platform !== 'win32' || !app.isPackaged) return show();
    const handle = window.getNativeWindowHandle().readBigUInt64LE();
    const helper = spawn(MEDIA_HELPER, ['--taskbar-window', handle.toString(), process.execPath], {
      windowsHide: true, stdio: 'ignore'
    });
    helper.once('error', () => {});
    helper.once('close', show);
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Watchdog: if the renderer crashes, reload automatically (capped) instead
  // of leaving the user with a dead window. Successful loads reset the budget.
  let rendererFailures = 0;
  mainWindow.webContents.on('did-finish-load', () => {
    rendererFailures = 0;
  });
  const recoverRenderer = () => {
    rendererFailures += 1;
    if (rendererFailures > 3) return;
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.reload();
    }, 1200);
  };
  mainWindow.webContents.on('crashed', () => recoverRenderer());
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (details?.reason && details.reason !== 'clean-exit') recoverRenderer();
  });

  // External links go to the default browser, never replace the player.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Custom CSS injection: <userData>/custom.css (user-provided overrides).
  mainWindow.webContents.on('dom-ready', () => {
    discord.update(null);
    try {
      const cssPath = path.join(app.getPath('userData'), 'custom.css');
      if (fs.existsSync(cssPath)) {
        const css = fs.readFileSync(cssPath, 'utf8');
        if (css.trim()) mainWindow.webContents.insertCSS(css);
      }
    } catch {
      // Custom CSS is optional; failures must not break the player.
    }
  });

  // Flush cold-start deep links only after the renderer has loaded and the
  // preload bridge has registered its listener, otherwise the IPC is lost.
  // Register BEFORE loadURL: a cached local page can finish loading instantly.
  mainWindow.webContents.once('did-finish-load', () => {
    if (!pendingDeepLinkVideoId) return;
    const videoId = pendingDeepLinkVideoId;
    pendingDeepLinkVideoId = null;
    mainWindow.webContents.send('kmusic-deep-link', { videoId });
  });

  installBundledWeb(mainWindow.webContents.session);
  if (backgroundTest) mainWindow.webContents.setAudioMuted(true);
  mainWindow.loadURL(APP_URL);
}

function toggleWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
}

function buildTray() {
  tray = new Tray(ICON);
  tray.setToolTip('KMusic');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir KMusic', click: toggleWindow },
      { label: 'Recarregar', click: () => mainWindow && mainWindow.reload() },
      { label: 'Presença no Discord…', click: () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        mainWindow.show();
        mainWindow.webContents.send('kmusic-discord-open');
      } },
      { label: 'Play/Pause', click: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('kmusic-media-control', 'playPause'); } },
      { label: 'Próxima faixa', click: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('kmusic-media-control', 'next'); } },
      { label: 'Faixa anterior', click: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('kmusic-media-control', 'prev'); } },
      { label: 'Curtir/Descurtir', click: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('kmusic-media-control', 'like'); } },
      { type: 'separator' },
      {
        label: 'Sair',
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ])
  );
  tray.on('click', toggleWindow);
}

function sendMediaControl(action) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('kmusic-media-control', action);
  }
}

function registerTransportKeys() {
  const bindings = {
    MediaPlayPause: 'playPause',
    MediaNextTrack: 'next',
    MediaPreviousTrack: 'prev',
    MediaStop: 'stop'
  };
  for (const [key, action] of Object.entries(bindings)) {
    try { globalShortcut.register(key, () => sendMediaControl(action)); } catch {}
  }
}

function publishWindowsMedia(state) {
  if (process.platform !== 'win32' || windowsMediaUnavailable || !state) return;
  if (!windowsMedia) {
    if (!state.title) return;
    const thumbnail = path.join(WEB_ROOT, 'assets', 'icon-512.png');
    const child = spawn(MEDIA_HELPER, [thumbnail], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    windowsMedia = child;
    const actions = { Play: 'play', Pause: 'pause', Stop: 'stop', Next: 'next', Previous: 'prev' };
    readline.createInterface({ input: child.stdout }).on('line', line => {
      if (Object.hasOwn(actions, line)) sendMediaControl(actions[line]);
    });
    const recover = () => {
      if (windowsMedia !== child) return;
      windowsMedia = null;
      windowsMediaUnavailable = true;
      if (!isQuitting && !backgroundTest) registerTransportKeys();
    };
    child.once('error', recover);
    child.once('exit', recover);
    child.stdin.on('error', recover);
  }
  windowsMedia.stdin.write(JSON.stringify(state) + '\n');
}

function registerMediaKeys() {
  if (process.platform !== 'win32') registerTransportKeys();
  const customBindings = [
    { key: 'Control+Shift+L', action: 'like' },
    { key: 'Control+Shift+D', action: 'dislike' },
    { key: 'Control+Shift+S', action: 'shuffle' },
    { key: 'Control+Shift+R', action: 'repeat' },
    { key: 'Control+Shift+M', action: 'mute' },
    { key: 'Control+Shift+ArrowUp', action: 'volumeUp' },
    { key: 'Control+Shift+ArrowDown', action: 'volumeDown' }
  ];
  for (const { key, action } of customBindings) {
    try {
      globalShortcut.register(key, () => sendMediaControl(action));
    } catch { /* atalho indisponível */ }
  }

  // Graceful exit: flushes the persistent session (cookies/localStorage).
  globalShortcut.register('CommandOrControl+Q', () => {
    isQuitting = true;
    app.quit();
  });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);

  // Cold start via kmusic://... on Windows arrives in argv (open-url only
  // covers macOS). Resolve it BEFORE createWindow() so the videoId is queued
  // and flushed after the renderer is ready, instead of being sent too early.
  const startupDeepLink = (Array.isArray(process.argv) ? process.argv : [])
    .find((arg) => typeof arg === 'string' && arg.startsWith('kmusic://'));
  if (startupDeepLink) handleDeepLink(startupDeepLink);

  createWindow();
  if (backgroundTest) return;
  buildTray();
  registerMediaKeys();
  checkForUpdates();
  discord.configure(discordSettings.enabled ? discordSettings.clientId : null);
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  } else {
    mainWindow.show();
  }
});

// Deep link handling: kmusic://play/<videoId> (Windows/Linux via second-instance,
// macOS via open-url).
app.on('open-url', (event, url) => {
  event.preventDefault();
  handleDeepLink(url);
});

app.on('second-instance', (event, argv) => {
  console.log('[kmusic] second-instance argv:', JSON.stringify(argv));
  const deepLink = (Array.isArray(argv) ? argv : []).find((arg) => typeof arg === 'string' && arg.startsWith('kmusic://'));
  if (deepLink) handleDeepLink(deepLink);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    isQuitting = true;
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  windowsMedia?.stdin.end();
  discord.configure(null);
});

ipcMain.on('kmusic-open-external', (event, url) => {
  if (!isPlayerFrame(event)) return;
  if (typeof url === 'string' && /^https?:\/\//.test(url)) {
    shell.openExternal(url);
  }
});

function isPlayerFrame(event) {
  return Boolean(mainWindow && event.sender === mainWindow.webContents && event.senderFrame &&
    !event.senderFrame.parent && URL.canParse(event.senderFrame.url) &&
    new URL(event.senderFrame.url).origin === new URL(APP_URL).origin);
}

ipcMain.handle('kmusic-discord-status', event => {
  if (!isPlayerFrame(event)) return null;
  return { ...discordSettings, status: discord.state };
});

ipcMain.handle('kmusic-discord-save', (event, input) => {
  if (!isPlayerFrame(event)) return { error: 'Operação indisponível.' };
  const clientId = typeof input?.clientId === 'string' ? input.clientId.trim() : '';
  const enabled = input?.enabled === true;
  if ((enabled || clientId) && !validClientId(clientId)) return { error: 'Informe um Application ID válido.' };
  const settings = { clientId, enabled };
  try {
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath + '.tmp', JSON.stringify(settings));
    fs.renameSync(settingsPath + '.tmp', settingsPath);
  } catch {
    return { error: 'Não foi possível salvar as preferências.' };
  }
  discordSettings = settings;
  if (!backgroundTest) discord.configure(enabled ? clientId : null);
  return { ...settings, status: discord.state };
});

ipcMain.on('kmusic-now-playing', (event, data) => {
  if (!isPlayerFrame(event)) return;
  const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
  data = {
    title: text(data?.title, 256),
    artist: text(data?.artist, 256),
    artwork: text(data?.artwork, 2048),
    playing: data?.playing === true,
    canNext: data?.canNext === true,
    canPrevious: data?.canPrevious === true,
    duration: Number.isFinite(data?.duration) ? data.duration : 0,
    position: Number.isFinite(data?.position) ? data.position : 0,
    roomInvite: /^[A-Za-z0-9_-]{22}$/.test(data?.roomInvite || '') ? data.roomInvite : null
  };
  publishWindowsMedia(data);
  const previous = lastNowPlaying;
  lastNowPlaying = data;
  const origin = new URL(APP_URL);
  const roomUrl = origin.protocol === 'https:' && data.roomInvite
    ? new URL('/#ouvir-junto=' + data.roomInvite, origin).href : null;
  const cover = data.artwork && URL.canParse(data.artwork, APP_URL) ? new URL(data.artwork, APP_URL) : null;
  discord.update({ ...data, artwork: cover?.href, roomUrl });
  try {
    if (!data.playing || backgroundTest || (previous?.playing && previous.title === data.title && previous.artist === data.artist)) return;
    const notification = new Notification({
      title: data.title || 'KMusic',
      body: data.artist ? `${data.artist} — tocando agora` : 'Tocando agora'
    });
    notification.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
      }
    });
    notification.show();
  } catch {
    // Notification unsupported in this environment; ignore.
  }
});
