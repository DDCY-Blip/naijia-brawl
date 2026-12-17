/*
 * 奶家乱斗 · Windows 桌面版入口（Electron）
 * 把 game/ 下的纯静态游戏装进独立窗口：离线运行、本地存档、无地址栏/菜单栏。
 * 快捷键：F11 全屏 / 退出全屏；F12 或 Ctrl+Shift+I 打开开发者工具；Esc 仍由游戏内处理（暂停）。
 */
const { app, BrowserWindow, Menu, screen, shell } = require('electron');
const path = require('path');

let win = null;

function createWindow() {
  let area = { width: 1440, height: 920 };
  try { area = screen.getPrimaryDisplay().workAreaSize; } catch (e) { /* 默认尺寸 */ }
  const w = Math.min(1440, Math.max(1024, area.width - 80));
  const h = Math.min(920, Math.max(660, area.height - 70));

  win = new BrowserWindow({
    width: w,
    height: h,
    minWidth: 960,
    minHeight: 620,
    title: '奶家乱斗',
    backgroundColor: '#2a1f24',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.once('ready-to-show', () => { win.show(); });
  win.loadFile(path.join(__dirname, 'game', 'index.html'));

  // 不打开外部页面；外链用系统浏览器
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });

  // F11 全屏切换；F12 / Ctrl+Shift+I 开发者工具
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const key = String(input.key || '');
    if (key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); return; }
    if (key === 'F12' || (input.control && input.shift && key.toLowerCase() === 'i')) {
      win.webContents.toggleDevTools(); e.preventDefault();
    }
  });
  win.on('closed', () => { win = null; });
}

// 桌面版允许 BGM 无需先点击就自动播放（游戏内仍保留 BGM / 音效开关）
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
