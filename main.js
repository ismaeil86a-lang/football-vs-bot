const { app, BrowserWindow, ipcMain, Menu, safeStorage, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('fs'), path = require('path');
app.setPath('userData', process.env.FVB_DATA /* the test */ || path.join(app.getPath('appData'), 'Football vs bot')); // the first name of the game: every save is in there. The lock below belongs to this folder
if (!app.requestSingleInstanceLock()) app.quit();
const file = () => path.join(app.getPath('userData'), 'save.json');
const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// The login of the player lies in the save file locked with the key of this Windows user. On another computer it opens to nothing, and the player logs in again.
// On Windows that key itself is written to the disk some seconds after the very first start. Until it is there the login stays open, or a sudden power cut would lock the player out.
const keyKept = () => process.platform !== 'win32' || !!read(path.join(app.getPath('userData'), 'Local State'))?.os_crypt?.encrypted_key;
let later = null;
const lock = o => {
  if (o?._acct && !o._acct.box && !keyKept()) { later ??= setInterval(() => { if (keyKept()) { clearInterval(later); later = null; for (let i = 0; i < 2; i++) keep(JSON.stringify(unlock(read(file())))); } }, 1000); return o; } // twice: the safety copy too
  try { if (o?._acct && !o._acct.box && safeStorage.isEncryptionAvailable()) o._acct = { name: o._acct.name, uid: o._acct.uid, box: safeStorage.encryptString(JSON.stringify(o._acct)).toString('base64') }; } catch { /* no key store: the save matters more */ }
  return o;
};
if (process.platform === 'linux' && process.env.FVB_LOCK) app.whenReady().then(() => safeStorage.setUsePlainTextEncryption(true)); // only for test.js: the build machine has no key store
const unlock = o => { const a = o?._acct; if (a?.box) try { o._acct = JSON.parse(safeStorage.decryptString(Buffer.from(a.box, 'base64'))); } catch { o._acct = { name: a.name, uid: a.uid, again: 1 }; } return o; };
ipcMain.on('load', e => { e.returnValue = unlock(read(file()) || read(file() + '.bak')); });
// Every change is on the disk before the game carries on. A crash mid-write keeps the previous save.
function keep(text) {
  try {
    if (typeof text !== 'string' || text.length > 1e6) throw Error('bad save');
    text = JSON.stringify(lock(JSON.parse(text)));
    const f = file(), t = f + '.tmp', h = fs.openSync(t, 'w');
    fs.writeSync(h, text); fs.fsyncSync(h); fs.closeSync(h);
    if (read(f)) fs.copyFileSync(f, f + '.bak');
    fs.renameSync(t, f);
    return true;
  } catch { return false; }
}
ipcMain.on('save', (e, text) => { e.returnValue = keep(text); });

// Updates come only from this game's own GitHub releases, and only when the player presses the button in Settings.
const PAGE = 'https://github.com/ismaeil86a-lang/football-vs-bot/releases/latest';
autoUpdater.autoDownload = false; autoUpdater.autoInstallOnAppQuit = false; autoUpdater.logger = null;
autoUpdater.on('error', () => {}); // the promise below reports it
autoUpdater.on('download-progress', p => win?.webContents.send('progress', Math.floor(p.percent)));
ipcMain.on('version', e => { e.returnValue = app.getVersion(); });
ipcMain.handle('update', async (e, what) => {
  try {
    if (what === 'page') { await shell.openExternal(PAGE); return { state: 'opened' }; }
    if (what === 'check') {
      const r = await autoUpdater.checkForUpdates();
      if (!r) return { state: 'error' }; // not a built game
      if (!r.isUpdateAvailable) return { state: 'same' };
      return { state: process.env.PORTABLE_EXECUTABLE_FILE ? 'page' : 'new', version: r.updateInfo.version };
    }
    if (what === 'get') { await autoUpdater.downloadUpdate(); return { state: 'ready' }; }
    if (what === 'install') { setImmediate(() => autoUpdater.quitAndInstall(true, true)); return { state: 'closing' }; }
  } catch { }
  return { state: 'error' };
});

// Accounts appear once server.json names a Firebase project.
const SERVER = require('./server.json');
const EMU = !app.isPackaged && process.env.FVB_EMU ? { auth: '127.0.0.1:9099', db: '127.0.0.1:8080' } : null; // Google's local emulators, for the test only
const online = EMU || SERVER.apiKey && SERVER.projectId ? require('./server.js')(EMU ? { apiKey: 'test', projectId: 'demo-fvb' } : SERVER, EMU) : null;
ipcMain.on('accounts', e => { e.returnValue = !!online; });
ipcMain.handle('server', (e, op, ...x) => online ? online(String(op), ...x) : { ok: false, error: 'offline' });

// A match with somebody on the same network. The page never learns an address, only the code of the room.
const lan = require('./lan.js')((what, data) => {
  if (what === 'up') win?.webContents.setBackgroundThrottling(false); // the friend keeps playing while this window is behind another one
  if (what === 'end') win?.webContents.setBackgroundThrottling(true);
  win?.webContents.send('lan', what, data);
});
ipcMain.handle('lan', (e, op, code) => op === 'host' ? lan.host() : op === 'join' ? lan.join(String(code).slice(0, 40)) : (lan.leave(), win?.webContents.setBackgroundThrottling(true), { ok: true }));
ipcMain.on('lan-send', (e, text) => lan.send(text));

let win;
function open() {
  win = new BrowserWindow({
    width: 1280, height: 760, minWidth: 480, minHeight: 400, backgroundColor: '#3fb5cc', title: 'Rusty Striker',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: true },
  });
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('before-input-event', (e, k) => { if (k.type === 'keyDown' && k.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => { Menu.setApplicationMenu(null); open(); });
app.on('window-all-closed', () => { lan.leave(); app.quit(); });
