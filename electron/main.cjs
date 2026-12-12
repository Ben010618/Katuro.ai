const { app, BrowserWindow, ipcMain, dialog, shell, Tray, Menu, Notification, nativeImage, screen } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const defaultFolders = require('./defaultFolders.cjs');

// QA only: run on a separate profile (e.g. to test updates without touching the teacher's data).
if (process.env.KATURO_DESK_USER_DATA) app.setPath('userData', process.env.KATURO_DESK_USER_DATA);

let mainWindow = null;
let tray = null;
let isQuitting = false;

// Scheduled tasks run inside the window, so only ONE KaTuroDesk may run at a time
// (two copies would run every task twice). A second launch just shows the first window.
const hasInstanceLock = app.requestSingleInstanceLock();
if (!hasInstanceLock) app.quit();

// Theme colors of the top studio bar, used for the window controls area.
const TITLE_BAR = { color: '#e4ebe6', symbolColor: '#3f5046', height: 40 };
let titleBarColors = { color: TITLE_BAR.color, symbolColor: TITLE_BAR.symbolColor };

// How big KaTuroDesk looks (Ctrl + / Ctrl − / Ctrl 0, Ctrl + wheel, Settings › Screen size).
const { cleanZoom, nextZoom, zoomKeyDirection } = require('./windowZoom.cjs');
const zoomFile = () => path.join(app.getPath('userData'), 'zoom.json');
let zoomFactor = 1;
function loadZoom() {
  try {
    zoomFactor = cleanZoom(JSON.parse(fs.readFileSync(zoomFile(), 'utf8')).factor);
  } catch (e) {}
}
// The window buttons' strip is as tall as the app's top bar at this size.
const titleBarOverlay = () => ({ ...titleBarColors, height: Math.round(TITLE_BAR.height * zoomFactor) });
// The smallest window still leaves the page 480 x 420 at this size (zoomed in = a bigger minimum).
const MIN_PAGE = { width: 480, height: 420 };
const minWindowSize = () => [Math.round(MIN_PAGE.width * Math.max(1, zoomFactor)), Math.round(MIN_PAGE.height * Math.max(1, zoomFactor))];
function setZoom(factor) {
  zoomFactor = cleanZoom(factor);
  try {
    fs.writeFileSync(zoomFile(), JSON.stringify({ factor: zoomFactor }));
  } catch (e) {}
  if (!mainWindow || mainWindow.isDestroyed()) return zoomFactor;
  mainWindow.webContents.setZoomFactor(zoomFactor);
  try {
    if (typeof mainWindow.setTitleBarOverlay === 'function') mainWindow.setTitleBarOverlay(titleBarOverlay());
    const [minW, minH] = minWindowSize();
    mainWindow.setMinimumSize(minW, minH);
    // Zooming in on a small window makes it big enough right away (not at the next resize).
    const [w, h] = mainWindow.getSize();
    if (!mainWindow.isMaximized() && !mainWindow.isFullScreen() && (w < minW || h < minH)) mainWindow.setSize(Math.max(w, minW), Math.max(h, minH));
  } catch (e) {}
  mainWindow.webContents.send('app:zoom', zoomFactor);
  return zoomFactor;
}

// Background mode: keep running in the tray when the window is closed, so messages
// and scheduled tasks still arrive on time. Saved on this PC. On by default (until the
// teacher turns it off in Settings); starting with Windows stays off until they choose it.
const backgroundFile = () => path.join(app.getPath('userData'), 'background.json');
function readBackgroundSettings() {
  try {
    const s = JSON.parse(fs.readFileSync(backgroundFile(), 'utf-8'));
    return { keepRunning: s.keepRunning === true, openAtLogin: s.keepRunning === true && s.openAtLogin === true };
  } catch (e) {
    return { keepRunning: true, openAtLogin: false };
  }
}
// Shown once: the first time closing the window keeps KaTuroDesk in the tray.
const trayNoticeFile = () => path.join(app.getPath('userData'), 'tray-notice.json');
function showTrayNoticeOnce() {
  try {
    if (fs.existsSync(trayNoticeFile())) return;
    fs.writeFileSync(trayNoticeFile(), JSON.stringify({ shownAt: new Date().toISOString() }));
  } catch (e) {
    return;
  }
  if (!Notification.isSupported()) return;
  const n = new Notification({
    title: 'KaTuroDesk is still running',
    body: 'It stays near the clock so your messages and scheduled tasks arrive. Quit from the tray icon, or turn this off in Settings > Notifications.',
    icon: appIconPath(),
  });
  n.on('click', showMainWindow);
  n.show();
}
let backgroundSettings = { keepRunning: true, openAtLogin: false };
const startedHidden = process.argv.includes('--background');

// ── Auto-update (GitHub Releases) ─────────────────────────────
// New versions download quietly in the background. They install when the teacher
// clicks "Restart to update" or the next time KaTuroDesk quits, never mid-task.
// Each download is checked against the SHA-512 published with the release.
const UPDATE_CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
let updater = null;
let updateStatus = { state: app.isPackaged ? 'idle' : 'unsupported', version: null, percent: 0, error: null };

function sendUpdateStatus(patch) {
  updateStatus = { ...updateStatus, ...patch };
  // Small log for support: what the updater did and when (kept under ~50 KB).
  try {
    const logFile = path.join(app.getPath('userData'), 'update.log');
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 50000) fs.writeFileSync(logFile, '');
    if (patch.state !== 'downloading' || patch.percent === 0 || patch.percent === 100 || patch.percent % 25 === 0) {
      fs.appendFileSync(logFile, `${new Date().toISOString()} v${app.getVersion()} ${JSON.stringify(updateStatus)}\n`);
    }
  } catch (e) {}
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update:status', updateStatus);
  if (tray) refreshTrayMenu();
}

function setupAutoUpdate() {
  if (!app.isPackaged || process.platform !== 'win32') return;
  try {
    ({ autoUpdater: updater } = require('./vendor/updater.cjs'));
  } catch (e) {
    sendUpdateStatus({ state: 'unsupported', error: 'Updater not bundled' });
    return;
  }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.logger = null;
  updater.on('checking-for-update', () => sendUpdateStatus({ state: 'checking', error: null }));
  updater.on('update-available', (info) => sendUpdateStatus({ state: 'downloading', version: info.version, percent: 0 }));
  updater.on('update-not-available', () => sendUpdateStatus({ state: 'current', percent: 0 }));
  updater.on('download-progress', (p) => sendUpdateStatus({ state: 'downloading', percent: Math.round(p.percent || 0) }));
  updater.on('update-downloaded', (info) => sendUpdateStatus({ state: 'ready', version: info.version, percent: 100 }));
  updater.on('error', (err) => {
    // Offline or GitHub unreachable: stay quiet, try again at the next check.
    if (updateStatus.state !== 'ready') sendUpdateStatus({ state: 'error', error: String((err && err.message) || err).slice(0, 200) });
  });
  const check = () => {
    if (updateStatus.state === 'ready' || updateStatus.state === 'downloading') return;
    updater.checkForUpdates().catch(() => {});
  };
  setTimeout(check, 15000);
  setInterval(check, UPDATE_CHECK_EVERY_MS);
}

function installUpdateNow() {
  if (!updater || updateStatus.state !== 'ready') return false;
  isQuitting = true;
  // Silent install, then KaTuroDesk opens again on the new version.
  setImmediate(() => updater.quitAndInstall(true, true));
  return true;
}

// Every fs IPC call must target a folder the teacher picked in this session
// (or the one restored from last session). The renderer never gets raw disk access.
const allowedRoots = new Set();
const lastFolderFile = () => path.join(app.getPath('userData'), 'last-folder.json');

// Skip noise that would bloat the tree (and the AI file index) on real school drives.
const IGNORED_NAMES = new Set(['node_modules', '.git', '$RECYCLE.BIN', 'System Volume Information', 'desktop.ini', 'Thumbs.db', '.DS_Store']);
const MAX_TREE_ENTRIES = 5000;

function resolveInsideRoot(targetPath) {
  if (typeof targetPath !== 'string' || !targetPath) throw new Error('Invalid path');
  const resolved = path.resolve(targetPath);
  for (const root of allowedRoots) {
    if (defaultFolders.isInsideFolder(resolved, root)) return resolved;
  }
  throw new Error('Access denied: path is outside the opened classroom folder');
}

async function readDirectoryRecursive(dirPath, relativeRoot = '', counter = { n: 0 }) {
  const entries = [];
  try {
    const items = await fs.promises.readdir(dirPath, { withFileTypes: true });
    for (const item of items) {
      if (counter.n >= MAX_TREE_ENTRIES) break;
      // ~$ = Office lock files; .katuro-tmp = a save that was cut off (fs:writeFile writes those first).
      if (IGNORED_NAMES.has(item.name) || item.name.startsWith('~$') || item.name.endsWith('.katuro-tmp')) continue;
      const fullPath = path.join(dirPath, item.name);
      const relPath = relativeRoot ? `${relativeRoot}/${item.name}` : item.name;
      counter.n += 1;

      if (item.isDirectory()) {
        const children = await readDirectoryRecursive(fullPath, relPath, counter);
        entries.push({ name: item.name, path: relPath, fullPath, kind: 'directory', children });
      } else if (item.isFile()) {
        const stats = await fs.promises.stat(fullPath);
        entries.push({
          name: item.name,
          path: relPath,
          fullPath,
          kind: 'file',
          size: stats.size,
          lastModified: stats.mtimeMs,
          extension: item.name.includes('.') ? item.name.split('.').pop().toLowerCase() : '',
        });
      }
    }
  } catch (err) {
    console.error('Error reading directory:', err);
  }
  return entries.sort((a, b) => {
    if (a.kind === b.kind) return a.name.localeCompare(b.name);
    return a.kind === 'directory' ? -1 : 1;
  });
}

async function openFolder(selectedPath) {
  const resolved = path.resolve(selectedPath);
  allowedRoots.add(resolved);
  try {
    fs.writeFileSync(lastFolderFile(), JSON.stringify({ path: resolved }));
  } catch (e) {}
  return {
    canceled: false,
    path: resolved,
    name: path.basename(resolved),
    // The KaTuro folder: class records in its Records are edited in place (localFileSystem.editsInPlace).
    isHome: defaultFolders.isHomeFolder(resolved, homePath()),
    files: await readDirectoryRecursive(resolved),
  };
}

function toBuffer(content) {
  if (typeof content === 'string') return Buffer.from(content, 'utf-8');
  if (content instanceof ArrayBuffer) return Buffer.from(new Uint8Array(content));
  if (ArrayBuffer.isView(content)) return Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  throw new Error('Unsupported file content type');
}

const appIconPath = () => path.join(__dirname, '../dist/favicon.png');
const APP_ID = app.isPackaged ? 'ai.katuro.desk' : 'ai.katuro.desk.dev';

function showMainWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function ensureTray() {
  if (tray || !backgroundSettings.keepRunning) return;
  const icon = nativeImage.createFromPath(appIconPath()).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip(trayTooltip());
  refreshTrayMenu();
  tray.on('click', showMainWindow);
}

let unreadCount = 0;
function trayTooltip() {
  return unreadCount > 0
    ? `KaTuroDesk: ${unreadCount} unread`
    : 'KaTuroDesk: running in the background for your messages and scheduled tasks';
}

function refreshTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open KaTuroDesk', click: showMainWindow },
    ...(updateStatus.state === 'ready' ? [{ label: `Restart to update (v${updateStatus.version})`, click: installUpdateNow }] : []),
    { type: 'separator' },
    { label: 'Quit KaTuroDesk', click: () => { isQuitting = true; app.quit(); } },
  ]));
}

function removeTray() {
  if (tray) {
    tray.destroy();
    tray = null;
  }
}

function applyBackgroundSettings(next) {
  backgroundSettings = {
    keepRunning: next.keepRunning === true,
    openAtLogin: next.keepRunning === true && next.openAtLogin === true,
  };
  try {
    fs.writeFileSync(backgroundFile(), JSON.stringify(backgroundSettings));
  } catch (e) {}
  if (app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: backgroundSettings.openAtLogin, args: ['--background'] });
  }
  if (backgroundSettings.keepRunning) ensureTray();
  else removeTray();
  return backgroundSettings;
}

function createWindow() {
  loadZoom();
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    // Small windows work too: below 768 px wide KaTuroDesk shows one panel at a time.
    minWidth: minWindowSize()[0],
    minHeight: minWindowSize()[1],
    title: 'KaTuroDesk',
    backgroundColor: '#e4ebe6',
    icon: appIconPath(),
    // The Windows title bar is replaced by the app's own dark top bar (same theme);
    // the minimize / maximize / close buttons stay, drawn in the bar's colors.
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarOverlay(),
    show: !(startedHidden && backgroundSettings.keepRunning),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      plugins: true, // built-in Chromium PDF viewer for the Canvas preview
      backgroundThrottling: false, // scheduled tasks keep their timing while hidden in the tray
    },
  });

  // Remove default menu bar for clean app feel
  mainWindow.setMenuBarVisibility(false);

  // The taskbar button always shows the KaTuroDesk logo from the installed program
  // (not an icon Windows may have cached for this app ID).
  if (process.platform === 'win32' && app.isPackaged) {
    try {
      mainWindow.setAppDetails({ appId: APP_ID, appIconPath: process.execPath, appIconIndex: 0, relaunchDisplayName: 'KaTuroDesk' });
    } catch (e) {}
  }

  // Keep "KaTuroDesk" as the window/taskbar name instead of the web page title.
  mainWindow.on('page-title-updated', (event) => event.preventDefault());

  // In background mode, closing the window hides it to the tray (tasks keep running).
  mainWindow.on('close', (event) => {
    if (backgroundSettings.keepRunning && !isQuitting) {
      event.preventDefault();
      mainWindow.hide();
      showTrayNoticeOnce();
    }
  });
  // A flashing taskbar button stops once the teacher comes back to the window.
  mainWindow.on('focus', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.flashFrame(false);
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const consoleLogFile = path.join(app.getPath('userData'), 'desk-console.log');
  try {
    fs.writeFileSync(consoleLogFile, `--- KaTuroDesk Started: ${new Date().toISOString()} ---\n`);
  } catch (e) {}

  // Electron 35+: the details are on the event object (the old separate arguments are deprecated).
  mainWindow.webContents.on('console-message', (event) => {
    try {
      fs.appendFileSync(consoleLogFile, `[Level ${event.level}] ${event.message} (${event.sourceId}:${event.lineNumber})\n`);
    } catch (e) {}
  });

  // Zoom: Ctrl + / Ctrl − / Ctrl 0 and Ctrl + mouse wheel, remembered on this PC.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const direction = zoomKeyDirection(input);
    if (!direction) return;
    event.preventDefault();
    setZoom(nextZoom(zoomFactor, direction));
  });
  mainWindow.webContents.on('zoom-changed', (_event, direction) => setZoom(nextZoom(zoomFactor, direction)));

  mainWindow.webContents.on('did-finish-load', async () => {
    mainWindow.webContents.setZoomFactor(zoomFactor);
    const statusFile = path.join(app.getPath('userData'), 'desk-status.json');
    try {
      // Allow React to mount
      await new Promise(r => setTimeout(r, 600));
      const probe = await mainWindow.webContents.executeJavaScript(`({
        hasKaturoDeskApi: typeof window.katuroDeskApi !== 'undefined',
        hasRoot: Boolean(document.getElementById('root')),
        rootChildCount: document.getElementById('root')?.children?.length || 0,
        htmlPreview: document.getElementById('root')?.innerText?.slice(0, 150) || ''
      })`);
      fs.writeFileSync(statusFile, JSON.stringify({
        loaded: true,
        probe,
        timestamp: new Date().toISOString()
      }, null, 2));
    } catch (e) {
      fs.writeFileSync(statusFile, JSON.stringify({ error: e.message }, null, 2));
    }
  });

  // A reload drops the page's phone-request listener until it registers again; requests it was
  // working on will never be answered, so the phone hears it now instead of after a timeout.
  // Only a real (re)load of the page counts, not a PDF or file preview loading in a frame.
  mainWindow.webContents.on('did-start-navigation', (e, _url, isInPlace, isMainFrame) => {
    const mainFrame = e?.isMainFrame ?? isMainFrame;
    const sameDocument = e?.isSameDocument ?? isInPlace;
    if (!mainFrame || sameDocument) return;
    deskAnswering = false;
    for (const [id, ask] of deskAsks) {
      clearTimeout(ask.timer);
      ask.reject(Object.assign(new Error('KaTuroDesk restarted its window. Try again in a moment.'), { code: 'DESK_STARTING' }));
      deskAsks.delete(id);
    }
  });

  // Links in AI answers open in the real browser, never inside the app window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  const distHtml = path.join(__dirname, '../dist/index.html');
  const isDev = process.env.KATURO_DESK_DEV === '1';

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173/desk');
  } else {
    mainWindow.loadFile(distHtml);
  }
}

// Setup IPC Handlers
ipcMain.handle('dialog:selectFolder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    title: 'Select DepEd Classroom Folder',
  });

  if (result.canceled || !result.filePaths.length) {
    return { canceled: true };
  }
  return openFolder(result.filePaths[0]);
});

// The KaTuro home folder (Desktop\Katuro Teaching Assistant with Records, Lessons and Templates, or
// wherever the teacher moved it), see defaultFolders.cjs.
const homeSettingsFile = () => path.join(app.getPath('userData'), 'katuro-home.json');
let homeDir = null;
function homePath() {
  if (!homeDir) {
    homeDir = defaultFolders.chooseHome({ settingsFile: homeSettingsFile(), desktopDir: app.getPath('desktop'), documentsDir: app.getPath('documents') });
  }
  return homeDir;
}
const ensureHome = () => defaultFolders.ensureHomeFolder(homePath());
let homeMoving = false;
// Phone requests wait while the KaTuro folder moves, so nothing is written into the old place.
const homeForPhone = () => {
  if (homeMoving) throw Object.assign(new Error('Your KaTuro folder is being moved on the computer. Try again in a minute.'), { code: 'FOLDER_MOVING' });
  return ensureHome();
};
async function openHomeFolder() {
  return openFolder(ensureHome());
}

// Startup: the folder from last time; on a first run (or if that folder is gone), the
// KaTuro home folder, made on the spot.
ipcMain.handle('workspace:reopenLast', async () => {
  try {
    const { path: lastPath } = JSON.parse(fs.readFileSync(lastFolderFile(), 'utf-8'));
    if (lastPath && fs.existsSync(lastPath) && fs.statSync(lastPath).isDirectory()) {
      // Records, Lessons and Templates come back if the teacher deleted them from the home folder.
      if (defaultFolders.isHomeFolder(lastPath, homePath())) return openHomeFolder();
      return openFolder(lastPath);
    }
  } catch (e) {}
  try {
    return await openHomeFolder();
  } catch (e) {
    console.error('Could not make the KaTuro folder:', e);
    return { canceled: true };
  }
});

ipcMain.handle('workspace:openHome', async () => openHomeFolder());

ipcMain.handle('fs:readDirectory', async (_, dirPath) => {
  return await readDirectoryRecursive(resolveInsideRoot(dirPath));
});

ipcMain.handle('fs:readFile', async (_, filePath) => {
  return await fs.promises.readFile(resolveInsideRoot(filePath), 'utf-8');
});

// Binary-safe read: returns a Uint8Array (structured-clone friendly) for docx/xlsx/pptx/pdf/images.
ipcMain.handle('fs:readBinary', async (_, filePath) => {
  const buf = await fs.promises.readFile(resolveInsideRoot(filePath));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
});

ipcMain.handle('fs:writeFile', async (_, filePath, content) => {
  const target = resolveInsideRoot(filePath);
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  // Written beside it first, then swapped in: a power cut or a full drive never leaves the
  // teacher's file half-written. A file open in Word/Excel refuses the swap (EBUSY/EPERM).
  const temp = `${target}.katuro-tmp`;
  try {
    await fs.promises.writeFile(temp, toBuffer(content));
    await folderBackup.renameWithRetry(temp, target);
  } catch (err) {
    await fs.promises.rm(temp, { force: true }).catch(() => {});
    throw err;
  }
  // Files received in Messages are marked as downloaded from the internet (Windows
  // Zone.Identifier), so Office opens them in Protected View, like a browser download.
  if (process.platform === 'win32' && target.split(path.sep).includes('KaTuro Messages')) {
    await fs.promises.writeFile(`${target}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => {});
  }
  return { success: true };
});

ipcMain.handle('fs:exists', async (_, filePath) => {
  try {
    await fs.promises.access(resolveInsideRoot(filePath));
    return true;
  } catch (e) {
    return false;
  }
});

ipcMain.handle('fs:createDirectory', async (_, dirPath) => {
  await fs.promises.mkdir(resolveInsideRoot(dirPath), { recursive: true });
  return { success: true };
});

ipcMain.handle('shell:openPath', async (_, filePath) => {
  const err = await shell.openPath(resolveInsideRoot(filePath));
  if (err) throw new Error(err);
  return { success: true };
});

ipcMain.handle('shell:showItemInFolder', async (_, filePath) => {
  shell.showItemInFolder(resolveInsideRoot(filePath));
  return { success: true };
});

// Explorer right-click. The KaTuro folder, its Records, Lessons and Templates, and the open folder itself
// are never renamed or deleted here (defaultFolders.isProtectedPath).
const isProtected = (target) => defaultFolders.isProtectedPath(target, { home: homePath(), roots: [...allowedRoots] });
ipcMain.handle('fs:rename', async (e, filePath, newName) => {
  if (!fromMainWindow(e)) throw new Error('Not allowed');
  const target = resolveInsideRoot(filePath);
  if (isProtected(target)) throw new Error('This folder cannot be renamed. KaTuroDesk and the KaTuro App use it.');
  const name = defaultFolders.cleanName(newName);
  const dest = resolveInsideRoot(path.join(path.dirname(target), name));
  if (dest === target) return { success: true, path: target };
  // A new letter case of the same name is fine; any other existing name is not overwritten.
  if (!defaultFolders.samePath(dest, target) && fs.existsSync(dest)) throw new Error(`There is already something named "${name}" here.`);
  try {
    await fs.promises.rename(target, dest);
  } catch (err) {
    if (['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw new Error('It is open in another program (Word, Excel...). Close it and try again.');
    throw err;
  }
  return { success: true, path: dest };
});
// A file into another folder of the open folder (the agent's "sort my Inbox", after the teacher said yes).
// Never overwrites: a taken name becomes "name (2).ext".
ipcMain.handle('fs:move', async (e, filePath, destDir) => {
  if (!fromMainWindow(e)) throw new Error('Not allowed');
  const target = resolveInsideRoot(filePath);
  if (isProtected(target)) throw new Error('This folder cannot be moved. KaTuroDesk and the KaTuro App use it.');
  if (!(await fs.promises.stat(target)).isFile()) throw new Error('Only files are moved here.');
  const dir = resolveInsideRoot(destDir);
  await fs.promises.mkdir(dir, { recursive: true });
  const ext = path.extname(target);
  const base = path.basename(target, ext);
  // A hard link claims the new name only if it is free (EEXIST otherwise: the next name is tried),
  // then the old name goes. A drive without hard links: a check, then a rename.
  for (let n = 1; n < 1000; n++) {
    const dest = resolveInsideRoot(path.join(dir, n === 1 ? `${base}${ext}` : `${base} (${n})${ext}`));
    try {
      try {
        await fs.promises.link(target, dest);
      } catch (err) {
        if (err.code === 'EEXIST') continue;
        if (!['EXDEV', 'ENOTSUP', 'EPERM', 'ENOSYS'].includes(err.code)) throw err;
        if (fs.existsSync(dest)) continue;
        await fs.promises.rename(target, dest);
        return { success: true, path: dest };
      }
      await fs.promises.unlink(target).catch(async (err) => {
        await fs.promises.unlink(dest).catch(() => {});
        throw err;
      });
      return { success: true, path: dest };
    } catch (err) {
      if (['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw new Error('It is open in another program (Word, Excel...). Close it and try again.');
      throw err;
    }
  }
  throw new Error('Too many files with this name in that folder.');
});
ipcMain.handle('fs:trash', async (e, filePath) => {
  if (!fromMainWindow(e)) throw new Error('Not allowed');
  const target = resolveInsideRoot(filePath);
  if (isProtected(target)) throw new Error('This folder cannot be deleted. KaTuroDesk and the KaTuro App use it.');
  if (!fs.existsSync(target)) return { success: true };
  try {
    await shell.trashItem(target);
  } catch (err) {
    throw new Error('Windows could not move it to the Recycle Bin. Close it if it is open in another program, then try again.');
  }
  return { success: true };
});

// Settings → Documents → KaTuro folder location.
ipcMain.handle('home:info', async (e) => {
  if (!fromMainWindow(e)) return null;
  return { path: ensureHome() };
});
ipcMain.handle('home:show', async (e) => {
  if (!fromMainWindow(e)) return false;
  const err = await shell.openPath(ensureHome());
  return !err;
});
ipcMain.handle('home:move', async (e) => {
  if (!fromMainWindow(e)) return { canceled: true };
  if (homeMoving || backupRunning) return { ok: false, error: 'Wait for the backup or the other move to finish.' };
  const from = homePath();
  const pick = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose where your KaTuro folder goes',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: path.dirname(from),
  });
  if (pick.canceled || !pick.filePaths.length) return { canceled: true };
  if (homeMoving || backupRunning) return { ok: false, error: 'Wait for the backup or the other move to finish.' };
  const problem = linkService?.homePlaceProblem(path.join(pick.filePaths[0], path.basename(from)));
  if (problem) return { ok: false, code: 'NOT_ALLOWED', error: problem };
  homeMoving = true;
  try {
    const to = await defaultFolders.moveHome(from, pick.filePaths[0]);
    // The files have moved: from here on the new place is home, even if saving the setting fails.
    homeDir = to;
    let warning = '';
    try { defaultFolders.saveHome(homeSettingsFile(), to); } catch { warning = 'KaTuroDesk could not save the new place; it may look for the folder in the old place next time.'; }
    ensureHome();
    // The old place is gone: drop it (and folders inside it) from what the window may reach,
    // and point "last folder" at the new place.
    for (const root of [...allowedRoots]) if (defaultFolders.isInsideFolder(root, from)) allowedRoots.delete(root);
    try {
      const { path: last } = JSON.parse(fs.readFileSync(lastFolderFile(), 'utf-8'));
      if (last && defaultFolders.isInsideFolder(last, from)) fs.writeFileSync(lastFolderFile(), JSON.stringify({ path: path.join(to, path.relative(from, last)) }));
    } catch { /* none saved */ }
    return { ok: true, from, path: to, warning };
  } catch (err) {
    return { ok: false, error: err.message, code: err.code || 'ERROR' };
  } finally {
    homeMoving = false;
  }
});

// iPhone photos (HEIC/HEIF) -> JPEG bytes. The decoder is bundled in vendor/heic.cjs
// (loaded on first use; it is large). Bytes in, bytes out; nothing touches the disk.
let heicConvert = null;
ipcMain.handle('image:heicToJpeg', async (_, bytes, quality = 0.85) => {
  if (!heicConvert) {
    const mod = require('./vendor/heic.cjs');
    heicConvert = mod.default || mod;
  }
  const input = Buffer.from(bytes);
  if (input.length > 60 * 1024 * 1024) throw new Error('This photo is too large to convert (over 60 MB).');
  const out = await heicConvert({ buffer: input, format: 'JPEG', quality: Math.min(1, Math.max(0.3, Number(quality) || 0.85)) });
  return new Uint8Array(out);
});

// Renders print-ready HTML (a generated document, or a docx converted by mammoth)
// to a real PDF using Chromium's print engine. Long bond paper = 8.5" x 13".
ipcMain.handle('doc:htmlToPdf', async (_, html, options = {}) => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true },
  });
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(String(html))}`);
    // KaTuro documents carry their own paper, orientation and margins (@page): use them exactly.
    if (options.cssPage === true) {
      const pdf = await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
      return new Uint8Array(pdf.buffer, pdf.byteOffset, pdf.byteLength);
    }
    const pageSize = options.pageSize === 'a4' ? 'A4'
      : options.pageSize === 'letter' ? 'Letter'
      : options.pageSize === 'legal' ? 'Legal'
      : { width: 8.5, height: 13 };
    const pdf = await win.webContents.printToPDF({
      pageSize,
      landscape: options.landscape === true,
      printBackground: true,
      margins: { marginType: 'custom', top: 0.5, bottom: 0.5, left: 0.6, right: 0.6 },
    });
    return new Uint8Array(pdf.buffer, pdf.byteOffset, pdf.byteLength);
  } finally {
    win.destroy();
  }
});

// ── Background mode, notifications, window ───────────────────
ipcMain.handle('app:getBackground', async () => ({ ...backgroundSettings, supported: true }));

ipcMain.handle('app:setBackground', async (_, next = {}) => applyBackgroundSettings(next || {}));

// Only these fields come back to the page when a notification is clicked.
function cleanNotifyTarget(target) {
  if (!target || typeof target !== 'object') return null;
  if (typeof target.cid === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(target.cid)) return { cid: target.cid };
  if (target.invites === true) return { invites: true };
  return null;
}

ipcMain.handle('app:notify', async (_, title, body, target) => {
  const open = cleanNotifyTarget(target);
  // Open but behind other windows (or minimized): the taskbar button flashes too.
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isFocused()) mainWindow.flashFrame(true);
  if (!Notification.isSupported()) return { shown: false };
  const n = new Notification({
    title: String(title || 'KaTuroDesk').slice(0, 120),
    body: String(body || '').slice(0, 300),
    icon: appIconPath(),
    // Messages and invites: the page plays the KaTuroDesk tone (or stays silent if muted).
    silent: Boolean(open),
  });
  n.on('click', () => {
    showMainWindow();
    if (open && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('notification:click', open);
  });
  n.show();
  return { shown: true };
});

// Calendar alarm: the notification stays on screen (no timeout) and the taskbar button
// flashes; the page plays the alarm tone until Dismiss / Snooze. A click opens the window.
ipcMain.handle('app:alarm', async (_, title, body, id) => {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) mainWindow.flashFrame(true);
  if (!Notification.isSupported()) return { shown: false };
  const n = new Notification({
    title: String(title || 'KaTuroDesk reminder').slice(0, 120),
    body: String(body || '').slice(0, 300),
    icon: appIconPath(),
    silent: true,
    timeoutType: 'never',
    urgency: 'critical',
  });
  n.on('click', () => {
    showMainWindow();
    if (typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id) && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('alarm:click', { id });
  });
  n.show();
  return { shown: true };
});

// Unread count on the taskbar button (a small badge drawn by the page) and in the tray.
ipcMain.handle('app:setUnreadBadge', async (event, count, pngDataUrl) => {
  const n = Math.max(0, Math.min(9999, Number(count) || 0));
  unreadCount = n;
  if (tray) tray.setToolTip(trayTooltip());
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return { success: false };
  try {
    if (process.platform === 'win32') {
      const ok = n > 0 && typeof pngDataUrl === 'string' && pngDataUrl.startsWith('data:image/png;base64,') && pngDataUrl.length < 60000;
      win.setOverlayIcon(ok ? nativeImage.createFromDataURL(pngDataUrl) : null, n > 0 ? `${n} unread` : '');
    } else {
      app.setBadgeCount(n);
    }
  } catch (e) {
    return { success: false };
  }
  return { success: true };
});

ipcMain.handle('app:showWindow', async () => {
  showMainWindow();
  return { success: true };
});

// ── Teaching assistant bubble ─────────────────────────────────────────────
// A small round persona head that floats above all apps (like a chat head). The page
// (main window) decides what it shows; the bubble only displays it and sends back clicks.
// It never takes the focus, never shows in the taskbar, and hides when KaTuroDesk quits.
let bubbleWindow = null;
let bubbleState = { visible: false, expanded: false };
const BUBBLE_SIZE = { small: 84, wideW: 380, wideH: 330 };
const bubbleFile = () => path.join(app.getPath('userData'), 'bubble.json');

function savedBubbleCorner() {
  try {
    const p = JSON.parse(fs.readFileSync(bubbleFile(), 'utf8'));
    if (Number.isFinite(p.right) && Number.isFinite(p.bottom)) return p;
  } catch (e) {}
  return null;
}

/** Keeps the bubble's bottom-right corner on a visible screen (the teacher's own screen first). */
function bubbleBounds(width, height) {
  const corner = savedBubbleCorner();
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const shown = corner && displays.find((d) => corner.right > d.workArea.x + 40 && corner.right <= d.workArea.x + d.workArea.width + 1 && corner.bottom > d.workArea.y + 40 && corner.bottom <= d.workArea.y + d.workArea.height + 1);
  const area = (shown || primary).workArea;
  const right = shown ? corner.right : area.x + area.width - 16;
  const bottom = shown ? corner.bottom : area.y + area.height - 96;
  const x = Math.min(Math.max(area.x, right - width), area.x + area.width - width);
  const y = Math.min(Math.max(area.y, bottom - height), area.y + area.height - height);
  return { x: Math.round(x), y: Math.round(y), width, height };
}

function ensureBubble() {
  if (bubbleWindow && !bubbleWindow.isDestroyed()) return bubbleWindow;
  bubbleWindow = new BrowserWindow({
    ...bubbleBounds(BUBBLE_SIZE.small, BUBBLE_SIZE.small),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    title: 'KaTuro assistant',
    webPreferences: {
      preload: path.join(__dirname, 'bubble', 'bubble-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  bubbleWindow.setAlwaysOnTop(true, 'floating');
  bubbleWindow.setMenuBarVisibility(false);
  bubbleWindow.loadFile(path.join(__dirname, 'bubble', 'bubble.html'));
  bubbleWindow.webContents.on('did-finish-load', () => {
    if (bubbleWindow && !bubbleWindow.isDestroyed()) bubbleWindow.webContents.send('bubble:state', bubbleState);
  });
  bubbleWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  bubbleWindow.webContents.on('will-navigate', (e) => e.preventDefault());
  bubbleWindow.on('closed', () => { bubbleWindow = null; });
  return bubbleWindow;
}

function applyBubble() {
  if (!bubbleState.visible) {
    if (bubbleWindow && !bubbleWindow.isDestroyed()) bubbleWindow.hide();
    return;
  }
  const win = ensureBubble();
  const w = bubbleState.expanded ? BUBBLE_SIZE.wideW : BUBBLE_SIZE.small;
  const h = bubbleState.expanded ? BUBBLE_SIZE.wideH : BUBBLE_SIZE.small;
  // Grow up and to the left from the head's corner, so the head stays where the teacher put it.
  const now = win.getBounds();
  const corner = win.isVisible() ? { right: now.x + now.width, bottom: now.y + now.height } : null;
  if (corner) {
    try { fs.writeFileSync(bubbleFile(), JSON.stringify(corner)); } catch (e) {}
  }
  win.setBounds(bubbleBounds(w, h));
  if (!win.webContents.isLoading()) win.webContents.send('bubble:state', bubbleState);
  if (!win.isVisible()) win.showInactive();
}

// From the page: what the bubble shows (visible, expanded, mood, avatar, message, actions…).
ipcMain.handle('bubble:set', async (event, state = {}) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  bubbleState = { ...state, visible: state.visible === true, expanded: state.expanded === true };
  applyBubble();
  return true;
});

// From the bubble: a click on a button, the head, or a question typed in it.
ipcMain.on('bubble:action', (event, action = {}) => {
  if (!bubbleWindow || event.sender !== bubbleWindow.webContents) return;
  const id = String(action.id || '').slice(0, 40);
  if (id === 'openApp') showMainWindow();
  // Hidden at once here (KaTuroDesk then remembers it, see assistantEngine 'hide').
  if (id === 'hide') {
    bubbleState = { ...bubbleState, visible: false, expanded: false };
    applyBubble();
  }
  if (id === 'toggle') {
    bubbleState = { ...bubbleState, expanded: !bubbleState.expanded };
    applyBubble();
  }
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('bubble:action', { id, text: typeof action.text === 'string' ? action.text.slice(0, 1000) : undefined, expanded: bubbleState.expanded });
});

// Dragging the head: the window goes to the pointer's place (only moved, never resized, so it
// stays smooth); when let go it settles fully on the screen it is on, and the place is remembered.
ipcMain.on('bubble:drag', (event, d = {}) => {
  if (!bubbleWindow || event.sender !== bubbleWindow.webContents) return;
  const x = Number(d.x);
  const y = Number(d.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 100000 || Math.abs(y) > 100000) return;
  const { width, height } = bubbleWindow.getBounds();
  let nx = Math.round(x);
  let ny = Math.round(y);
  if (d.end) {
    const area = screen.getDisplayMatching({ x: nx, y: ny, width, height }).workArea;
    nx = Math.min(Math.max(area.x, nx), area.x + area.width - width);
    ny = Math.min(Math.max(area.y, ny), area.y + area.height - height);
  }
  bubbleWindow.setPosition(nx, ny);
  if (d.end) {
    try { fs.writeFileSync(bubbleFile(), JSON.stringify({ right: nx + width, bottom: ny + height })); } catch (e) {}
  }
});

// Is a full-screen app showing (a slideshow, a video)? Windows tells: then the bubble stays quiet.
let presentingCache = { at: 0, value: false };
function queryPresenting() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(false);
    const script = "Add-Type -Namespace KT -Name Q -MemberDefinition '[DllImport(\"shell32.dll\")] public static extern int SHQueryUserNotificationState(out int s);'; $s = 0; [void][KT.Q]::SHQueryUserNotificationState([ref]$s); $s";
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true, timeout: 8000 }, (err, stdout) => {
      if (err) return resolve(false);
      // 2 = busy (a full-screen app), 3 = full-screen game/video, 4 = presentation mode.
      resolve([2, 3, 4].includes(Number(String(stdout).trim())));
    });
  });
}
ipcMain.handle('app:isPresenting', async () => {
  if (Date.now() - presentingCache.at < 20000) return presentingCache.value;
  const value = await queryPresenting();
  presentingCache = { at: Date.now(), value };
  return value;
});

ipcMain.handle('app:getVersion', async () => app.getVersion());

// KaturoBot Automation: the Wi-Fi this computer is on (a routine's "When I'm at a place").
const wifiName = require('./wifiName.cjs');
ipcMain.handle('net:wifiNames', async () => wifiName.getWifiNames());
// True when this start is KaTuroDesk's first on this computer (src/pages/desk/tour).
let firstRun = false;
ipcMain.handle('app:firstRun', async () => firstRun);

// Settings › Screen size: 'in', 'out', 'reset' or one of the sizes (0.67 to 2).
ipcMain.handle('app:getZoom', async () => zoomFactor);
ipcMain.handle('app:setZoom', async (_, value) => setZoom(['in', 'out', 'reset'].includes(value) ? nextZoom(zoomFactor, value) : value));

// The window's title-bar buttons follow the Desk theme (light or dark neumorphic surface).
ipcMain.handle('app:setTitleBarColors', async (event, colors = {}) => {
  const hex = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null);
  const color = hex(colors.color);
  const symbolColor = hex(colors.symbolColor);
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || !color || !symbolColor) return { success: false };
  try {
    if (win === mainWindow) titleBarColors = { color, symbolColor };
    if (typeof win.setTitleBarOverlay === 'function') win.setTitleBarOverlay(win === mainWindow ? titleBarOverlay() : { color, symbolColor, height: TITLE_BAR.height });
    win.setBackgroundColor(color);
  } catch {
    return { success: false };
  }
  return { success: true };
});

ipcMain.handle('update:getStatus', async () => updateStatus);

ipcMain.handle('update:check', async () => {
  if (!updater) return updateStatus;
  if (updateStatus.state !== 'ready' && updateStatus.state !== 'downloading') {
    try {
      await updater.checkForUpdates();
    } catch (e) {
      sendUpdateStatus({ state: 'error', error: String((e && e.message) || e).slice(0, 200) });
    }
  }
  return updateStatus;
});

ipcMain.handle('update:install', async () => ({ started: installUpdateNow() }));

// ── Printing KaTuro documents straight to a chosen printer ───
// The printer list comes from Chromium (what it can print to); Windows adds which one is
// the default and whether it is offline or out of paper (best effort: drivers differ).
const PRINTER_ERRORS = { 3: 'Low on paper', 4: 'Out of paper', 5: 'Low on ink or toner', 6: 'Out of ink or toner', 7: 'Cover is open', 8: 'Paper jam', 9: 'Offline', 10: 'Needs attention', 11: 'Output tray full' };
function windowsPrinterStates() {
  if (process.platform !== 'win32') return Promise.resolve({});
  const script = 'Get-CimInstance Win32_Printer | Select-Object Name,Default,WorkOffline,PrinterStatus,DetectedErrorState | ConvertTo-Json -Compress';
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15000 }, (err, stdout) => {
      if (err) return resolve({});
      try {
        const list = [].concat(JSON.parse(String(stdout).trim() || '[]'));
        resolve(Object.fromEntries(list.map((p) => {
          const offline = p.WorkOffline === true || p.PrinterStatus === 7 || p.DetectedErrorState === 9;
          const problem = offline ? 'Offline' : PRINTER_ERRORS[p.DetectedErrorState] || (p.PrinterStatus === 6 ? 'Stopped' : '');
          return [p.Name, { isDefault: p.Default === true, problem }];
        })));
      } catch (e) {
        resolve({});
      }
    });
  });
}

ipcMain.handle('print:printers', async (event) => {
  const [list, states] = await Promise.all([event.sender.getPrintersAsync(), windowsPrinterStates()]);
  return list.map((p) => ({
    name: p.name,
    displayName: p.displayName || p.name,
    isDefault: Boolean(states[p.name]?.isDefault),
    problem: states[p.name]?.problem || '',
    savesFile: /print to pdf|xps document writer|onenote|adobe pdf|fax/i.test(p.name),
  }));
});

// Prints one document's HTML. The HTML already has the chosen paper and orientation
// (@page), and the job asks the printer for the same paper, so nothing is shrunk or cut.
ipcMain.handle('print:document', async (event, html, opts = {}) => {
  const printers = await event.sender.getPrintersAsync();
  const useDialog = opts.dialog === true;
  if (!useDialog && !printers.some((p) => p.name === opts.deviceName)) throw new Error('That printer is no longer installed. Choose another printer.');
  const copies = Math.min(99, Math.max(1, Math.floor(Number(opts.copies) || 1)));
  const pageRanges = (Array.isArray(opts.pageRanges) ? opts.pageRanges : [])
    .filter((r) => Number.isInteger(r?.from) && Number.isInteger(r?.to) && r.from >= 0 && r.to >= r.from)
    .slice(0, 50);
  const size = opts.pageSizeInches || {};
  const win = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true } });
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(String(html))}`);
    return await new Promise((resolve) => {
      win.webContents.print({
        silent: !useDialog,
        ...(useDialog ? {} : { deviceName: opts.deviceName }),
        printBackground: true,
        copies,
        color: opts.color !== false,
        landscape: opts.landscape === true,
        ...(pageRanges.length ? { pageRanges } : {}),
        ...(opts.duplex === 'long' ? { duplexMode: 'longEdge' } : opts.duplex === 'short' ? { duplexMode: 'shortEdge' } : { duplexMode: 'simplex' }),
        ...(size.width > 0 && size.height > 0 ? { pageSize: { width: Math.round(size.width * 25400), height: Math.round(size.height * 25400) } } : {}),
      }, (success, failureReason) => resolve({ success, reason: success ? '' : String(failureReason || '') }));
    });
  } finally {
    setTimeout(() => { if (!win.isDestroyed()) win.destroy(); }, 1500);
  }
});

// ── The teacher's own AI key (hidden Settings tab). Encrypted here; never sent to the page. ──
require('./customBrain.cjs').registerBrainIpc({
  ipcMain,
  file: () => path.join(app.getPath('userData'), 'own-ai.json'),
  isAllowed: (e) => Boolean(mainWindow && !mainWindow.isDestroyed() && e.sender === mainWindow.webContents),
});

// ── Phone photos for bubble-sheet quizzes (same Wi-Fi or the phone's hotspot) ──
const phoneCapture = require('./phoneCapture.cjs');
const sendToWindow = (channel, payload) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
};
ipcMain.handle('capture:start', async (_, dirPath, title) => {
  const dir = resolveInsideRoot(dirPath);
  return phoneCapture.start({
    dir,
    title: String(title || 'Bubble quiz').slice(0, 120),
    onPhoto: (p) => sendToWindow('capture:photo', p),
    onEnd: () => sendToWindow('capture:ended', {}),
  });
});
ipcMain.handle('capture:stop', async () => {
  phoneCapture.stop();
  return { stopped: true };
});
ipcMain.handle('capture:status', async () => phoneCapture.status());

// ── KaTuro App: paired phones see the KaTuro folder over the same Wi-Fi (linkService.cjs) ──
let linkService = null;
// Requests about class records and quizzes are answered by the KaTuroDesk window (it has
// the readers and writers): sent there, answered through 'link:reply'.
const deskAsks = new Map();
let deskAnswering = false;
// An assistant turn that writes documents takes minutes; checkPhotos stops itself at 4 minutes
// (deskAssistant.js) and answers with what it read, so it gets 15 s more to send that back.
const DESK_TIMEOUT_MS = { ask: 5 * 60000, checkPhotos: 4 * 60000 + 15000 };
function askDesk(op, args, device) {
  return new Promise((resolve, reject) => {
    if (!deskAnswering || !mainWindow || mainWindow.isDestroyed()) {
      reject(Object.assign(new Error('KaTuroDesk is still opening on the computer. Try again in a moment.'), { code: 'DESK_STARTING' }));
      return;
    }
    const id = require('crypto').randomUUID();
    const timer = setTimeout(() => {
      deskAsks.delete(id);
      reject(Object.assign(new Error('KaTuroDesk took too long to answer. Try again.'), { code: 'TIMEOUT' }));
    }, DESK_TIMEOUT_MS[op] || 90000);
    deskAsks.set(id, { resolve, reject, timer });
    mainWindow.webContents.send('link:request', { id, op, args, device });
  });
}
const fromMainWindow = (e) => Boolean(mainWindow && !mainWindow.isDestroyed() && e.sender === mainWindow.webContents);
ipcMain.handle('link:answering', (e, on) => { if (fromMainWindow(e)) deskAnswering = Boolean(on); });
ipcMain.handle('link:reply', (e, id, res = {}) => {
  if (!fromMainWindow(e)) return;
  const ask = deskAsks.get(id);
  if (!ask) return;
  deskAsks.delete(id);
  clearTimeout(ask.timer);
  if (res.error) ask.reject(Object.assign(new Error(String(res.error)), { code: res.code || 'ERROR', ...(res.details ? { details: res.details } : {}) }));
  else ask.resolve(res.result);
});
// The KaTuro folder for the phone requests, without changing the folder the teacher has open.
ipcMain.handle('workspace:homeRoot', async () => {
  const home = homeForPhone();
  allowedRoots.add(path.resolve(home));
  return home;
});
function startLinkService() {
  const { safeStorage } = require('electron');
  linkService = require('./linkService.cjs').createLinkService({
    home: () => homeForPhone(),
    storeFile: path.join(app.getPath('userData'), 'linked-phones.json'),
    // Phone keys are saved with Windows DPAPI; without it no phone can be linked.
    protect: {
      encrypt: (buf) => {
        if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows could not protect the phone key.');
        return safeStorage.encryptString(Buffer.from(buf).toString('base64')).toString('base64');
      },
      decrypt: (s) => Buffer.from(safeStorage.decryptString(Buffer.from(s, 'base64')), 'base64'),
    },
    deskName: require('os').hostname(),
    addresses: () => phoneCapture.lanAddresses(),
    onChange: (st) => sendToWindow('link:changed', st),
    askDesk,
    onFileAdded: (info) => sendToWindow('link:fileAdded', info),
    account: linkAccount,
    // Folders added for phones must not be Windows, programs, KaTuroDesk's own files or the whole user folder.
    guard: {
      profile: app.getPath('home'),
      protectedPaths: [app.getPath('userData'), app.getPath('appData')],
      systemPaths: [process.env.WINDIR, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData, process.env.LOCALAPPDATA, app.getPath('appData')],
    },
  });
  linkService.start().catch((err) => console.error('Phone link could not start:', err));
}
const linkReady = () => {
  if (!linkService) throw new Error('The phone link is still starting. Try again in a moment.');
  return linkService;
};
ipcMain.handle('link:status', async () => (linkService ? linkService.status() : { running: false, devices: [] }));
ipcMain.handle('link:pair', async () => linkReady().beginPairing());
ipcMain.handle('link:cancel', async () => linkReady().cancelPairing());
ipcMain.handle('link:remove', async (_, id) => linkReady().removeDevice(String(id || '')));
// What phones can see: a level per folder and per phone, and folders outside KaTuro added for phones.
ipcMain.handle('link:access', async (e, deviceId, key, level) => {
  if (!fromMainWindow(e)) return null;
  return linkReady().setAccess(String(deviceId || ''), String(key || ''), String(level || ''));
});
ipcMain.handle('link:addFolder', async (e) => {
  if (!fromMainWindow(e)) return { canceled: true };
  const pick = await dialog.showOpenDialog(mainWindow, { title: 'Choose a folder your phone may see', properties: ['openDirectory'] });
  if (pick.canceled || !pick.filePaths.length) return { canceled: true };
  return { status: linkReady().addShared(pick.filePaths[0]) };
});
ipcMain.handle('link:removeFolder', async (e, id) => {
  if (!fromMainWindow(e)) return null;
  return linkReady().removeShared(String(id || ''));
});
// Windows Firewall: on a network Windows calls "Public" (school Wi-Fi often is), it blocks the
// phone unless KaTuroDesk is allowed there; and a "Cancel" on Windows' first prompt leaves Block
// rules that stop phones on every network. Settings → Phones shows either case and offers one
// click (Windows asks the teacher's OK) that replaces KaTuroDesk's incoming rules with one Allow
// for the program (electron/phoneFirewall.cjs).
const phoneFirewall = require('./phoneFirewall.cjs');
ipcMain.handle('link:network', async (e) => {
  if (!fromMainWindow(e) || process.platform !== 'win32') return { checked: false };
  return phoneFirewall.check(process.execPath);
});
ipcMain.handle('link:allowNetwork', async (e) => {
  if (!fromMainWindow(e) || process.platform !== 'win32') return { ok: false };
  return phoneFirewall.allow(process.execPath);
});

// The KaTuro account signed in on KaTuroDesk: phones link only to the same account.
let linkAccount = '';
ipcMain.handle('link:account', (e, uid) => {
  if (!fromMainWindow(e)) return;
  linkAccount = String(uid || '');
  linkService?.setAccount(linkAccount);
});

// ── Backup of the KaTuro folder to a USB drive or another folder (never the cloud) ──
const folderBackup = require('./folderBackup.cjs');
const backupInfoFile = () => path.join(app.getPath('userData'), 'last-backup.json');
const readBackupInfo = () => {
  try { return JSON.parse(fs.readFileSync(backupInfoFile(), 'utf8')); } catch { return null; }
};
ipcMain.handle('backup:last', async () => readBackupInfo());
// One backup at a time (Settings may be closed and opened again while one runs).
let backupRunning = false;
ipcMain.handle('backup:run', async (e) => {
  if (!fromMainWindow(e)) return { canceled: true };
  if (backupRunning) return { ok: false, code: 'RUNNING', error: 'A backup is already running. Wait for it to finish.' };
  if (homeMoving) return { ok: false, code: 'RUNNING', error: 'Your KaTuro folder is being moved. Wait for it to finish.' };
  backupRunning = true;
  try {
    const last = readBackupInfo();
    const pick = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose your USB drive or a folder for the backup',
      properties: ['openDirectory', 'createDirectory'],
      ...(last?.dest && fs.existsSync(last.dest) ? { defaultPath: last.dest } : {}),
    });
    if (pick.canceled || !pick.filePaths.length) return { canceled: true };
    if (homeMoving) return { ok: false, code: 'RUNNING', error: 'Your KaTuro folder is being moved. Wait for it to finish.' };
    const dest = pick.filePaths[0];
    const home = ensureHome();
    const res = await folderBackup.backupFolder({ home, dest, onProgress: (p) => sendToWindow('backup:progress', p) });
    const info = { at: new Date().toISOString(), dest, path: res.path, files: res.files, bytes: res.bytes };
    try { fs.writeFileSync(backupInfoFile(), JSON.stringify(info, null, 2)); } catch { /* the backup itself is done */ }
    return { ok: true, ...info };
  } catch (err) {
    return { ok: false, error: err.message, code: err.code || 'ERROR' };
  } finally {
    backupRunning = false;
  }
});

// ── Wake phrase ("Hello Matt"): the offline speech model (Vosk small English, Apache-2.0) ──
// Downloaded once when the teacher turns the wake phrase on (not in the installer), checked
// against its SHA-256, kept in the app's data folder. Listening itself runs in the window.
const WAKE_MODEL = {
  file: 'vosk-model-small-en-us-0.15.tar.gz',
  sha256: 'f0b24bb92a48ca575b6a96500d6b543f0f079c573dfe85bbe16001fc0404e1d8',
  urls: [
    'https://github.com/Ben010618/Katuro.ai/releases/download/v1.15.0/vosk-model-small-en-us-0.15.tar.gz',
    'https://ccoreilly.github.io/vosk-browser/models/vosk-model-small-en-us-0.15.tar.gz',
  ],
};
let wakeDownload = null;
async function ensureWakeModel(sender) {
  const crypto = require('crypto');
  const dir = path.join(app.getPath('userData'), 'voice-models');
  const target = path.join(dir, WAKE_MODEL.file);
  const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
  if (fs.existsSync(target)) {
    const buf = await fs.promises.readFile(target);
    if (sha(buf) === WAKE_MODEL.sha256) return buf;
    await fs.promises.unlink(target).catch(() => {});
  }
  await fs.promises.mkdir(dir, { recursive: true });
  let lastErr = null;
  for (const url of WAKE_MODEL.urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10 * 60 * 1000) });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const total = Number(res.headers.get('content-length')) || 41184862;
      const chunks = [];
      let received = 0;
      let lastSent = 0;
      for await (const chunk of res.body) {
        chunks.push(Buffer.from(chunk));
        received += chunk.length;
        if (received - lastSent > 512 * 1024 && sender && !sender.isDestroyed()) {
          lastSent = received;
          sender.send('wake:progress', { received, total });
        }
      }
      const buf = Buffer.concat(chunks);
      if (sha(buf) !== WAKE_MODEL.sha256) throw new Error('The downloaded voice model did not pass its check.');
      await fs.promises.writeFile(target, buf);
      return buf;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`The voice model could not be downloaded (${lastErr?.message || 'no internet'}). Check the internet connection and try again.`);
}
ipcMain.handle('wake:model', async (event) => {
  if (!wakeDownload) wakeDownload = ensureWakeModel(event.sender).finally(() => { wakeDownload = null; });
  const buf = await wakeDownload;
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
});

app.on('second-instance', () => showMainWindow());

app.on('before-quit', () => {
  isQuitting = true;
  phoneCapture.stop();
  linkService?.stop();
});

app.whenReady().then(() => {
  if (!hasInstanceLock) return;
  // Windows shows notifications and the taskbar button under the app's ID (must match
  // build.appId). A development run (plain electron.exe) uses its own ID, so Windows
  // never files the developer copy's default Electron icon under the real app.
  if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
  backgroundSettings = readBackgroundSettings();
  // A first start on this computer: KaTuroDesk has never opened a folder here (the welcome tour).
  firstRun = !fs.existsSync(lastFolderFile());
  createWindow();
  if (backgroundSettings.keepRunning) ensureTray();
  setupAutoUpdate();
  startLinkService();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !backgroundSettings.keepRunning) app.quit();
});
