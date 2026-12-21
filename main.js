const { app, BrowserWindow, ipcMain, screen, shell, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { recentSessions } = require('./sessions');

const LOGO = 64;                       // collapsed window size (px)
const PANEL = { width: 380, height: 460 };

let win = null;
let tray = null;
let expanded = false;
let logoPos = null;                    // where the logo sits when collapsed

const statePath = () => path.join(app.getPath('userData'), 'state.json');

function loadState() {
  try { return JSON.parse(fs.readFileSync(statePath(), 'utf8')); } catch { return {}; }
}
function saveState() {
  try { fs.writeFileSync(statePath(), JSON.stringify({ logoPos })); } catch { /* ignore */ }
}

// Keep a rectangle fully inside the work area of the display it is on.
function clampToScreen(x, y, w, h) {
  const area = screen.getDisplayNearestPoint({ x: Math.round(x + w / 2), y: Math.round(y + h / 2) }).workArea;
  return {
    x: Math.round(Math.min(Math.max(x, area.x), area.x + area.width - w)),
    y: Math.round(Math.min(Math.max(y, area.y), area.y + area.height - h)),
  };
}

function createWindow() {
  const saved = loadState().logoPos;
  const area = screen.getPrimaryDisplay().workArea;
  logoPos = saved
    ? clampToScreen(saved.x, saved.y, LOGO, LOGO)
    : { x: area.x + area.width - LOGO - 24, y: area.y + area.height - LOGO - 24 };

  win = new BrowserWindow({
    x: logoPos.x, y: logoPos.y, width: LOGO, height: LOGO,
    frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
    minimizable: false, maximizable: false, fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);
  win.loadFile('index.html');

  // Clicking anywhere outside the widget closes the panel.
  win.on('blur', () => collapse());
}

function expand() {
  if (expanded) return;
  expanded = true;
  const area = screen.getDisplayNearestPoint(logoPos).workArea;
  // Open the panel toward the side of the screen with more room.
  const openLeft = logoPos.x + LOGO / 2 > area.x + area.width / 2;
  const openUp = logoPos.y + LOGO / 2 > area.y + area.height / 2;
  const x = openLeft ? logoPos.x + LOGO - PANEL.width : logoPos.x;
  const y = openUp ? logoPos.y + LOGO - PANEL.height : logoPos.y;
  const p = clampToScreen(x, y, PANEL.width, PANEL.height);
  win.setBounds({ x: p.x, y: p.y, width: PANEL.width, height: PANEL.height });
  win.webContents.send('layout', {
    expanded: true,
    logo: { x: logoPos.x - p.x, y: logoPos.y - p.y },
    openLeft, openUp,
  });
  win.focus();
}

function collapse() {
  if (!expanded) return;
  expanded = false;
  win.webContents.send('layout', { expanded: false });
  // Let the panel fade out before shrinking the window.
  setTimeout(() => {
    if (!expanded) win.setBounds({ x: logoPos.x, y: logoPos.y, width: LOGO, height: LOGO });
  }, 160);
}

ipcMain.on('drag-move', (_e, { dx, dy }) => {
  if (expanded) return;
  logoPos = clampToScreen(logoPos.x + dx, logoPos.y + dy, LOGO, LOGO);
  win.setBounds({ x: logoPos.x, y: logoPos.y, width: LOGO, height: LOGO });
});
ipcMain.on('drag-end', () => saveState());
ipcMain.on('toggle', () => (expanded ? collapse() : expand()));
ipcMain.on('collapse', () => collapse());
ipcMain.handle('sessions', () => recentSessions(5));
ipcMain.on('open-folder', (_e, p) => {
  if (typeof p === 'string' && fs.existsSync(p)) shell.openPath(p);
});

// ---- tray icon -----------------------------------------------------------
// A tiny PNG (orange dot) built in code, so no image file is needed.
function makeDotPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const c = (size - 1) / 2, r = size / 2 - 0.5;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c);
      const a = Math.max(0, Math.min(1, r - d + 0.5));
      const i = y * (size * 4 + 1) + 1 + x * 4;
      raw[i] = 0xd9; raw[i + 1] = 0x77; raw[i + 2] = 0x57; raw[i + 3] = Math.round(a * 255);
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let k = n; for (let j = 0; j < 8; j++) k = k & 1 ? 0xedb88320 ^ (k >>> 1) : k >>> 1; return k >>> 0;
  });
  const crc = b => { let v = 0xffffffff; for (const x of b) v = crcTable[(v ^ x) & 0xff] ^ (v >>> 8); return (v ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, cr]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildTrayMenu() {
  const startup = app.getLoginItemSettings().openAtLogin;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show recent work', click: () => expand() },
    { label: 'Reset position', click: () => {
      const a = screen.getPrimaryDisplay().workArea;
      logoPos = { x: a.x + a.width - LOGO - 24, y: a.y + a.height - LOGO - 24 };
      collapse(); win.setBounds({ ...logoPos, width: LOGO, height: LOGO }); saveState();
    } },
    { label: 'Start with Windows', type: 'checkbox', checked: startup, click: (item) => {
      app.setLoginItemSettings({ openAtLogin: item.checked, path: process.execPath, args: [path.resolve(__dirname)] });
      buildTrayMenu();
    } },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(() => {
    createWindow();
    tray = new Tray(nativeImage.createFromBuffer(makeDotPng(32)));
    tray.setToolTip('Claude Buddy');
    tray.on('click', () => expand());
    buildTrayMenu();
    screen.on('display-removed', () => {
      logoPos = clampToScreen(logoPos.x, logoPos.y, LOGO, LOGO);
      if (!expanded) win.setBounds({ ...logoPos, width: LOGO, height: LOGO });
    });
  });
  app.on('window-all-closed', () => app.quit());
}
