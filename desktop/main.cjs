'use strict';

const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');

app.setName('Nachalo');
if (process.platform === 'win32') {
  app.setAppUserModelId('com.shokovri.nachalo');
}

const HEADLESS = process.env.NACHALO_HEADLESS === '1';
let mainWindow = null;

function buildMenu() {
  const template = [
    {
      label: 'Игра',
      submenu: [
        { label: 'Перезапустить', role: 'reload' },
        { type: 'separator' },
        { label: 'Выход', role: 'quit' },
      ],
    },
    {
      label: 'Правка',
      submenu: [
        { label: 'Отменить', role: 'undo' },
        { label: 'Повторить', role: 'redo' },
        { type: 'separator' },
        { label: 'Вырезать', role: 'cut' },
        { label: 'Копировать', role: 'copy' },
        { label: 'Вставить', role: 'paste' },
        { label: 'Выделить всё', role: 'selectAll' },
      ],
    },
    {
      label: 'Вид',
      submenu: [
        {
          label: 'Полный экран',
          accelerator: 'F11',
          click: (_item, focusedWindow) => {
            const win = focusedWindow || mainWindow;
            if (win) win.setFullScreen(!win.isFullScreen());
          },
        },
        { type: 'separator' },
        { label: 'Инструменты разработчика', role: 'toggleDevTools' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: '#04030a',
    autoHideMenuBar: true,
    title: 'НАЧАЛО — симулятор вселенных',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: HEADLESS ? false : true,
      devTools: true,
    },
  });

  const entry = path.join(__dirname, 'app', 'index.html');

  mainWindow.loadFile(entry).catch(err => {
    console.error('Не удалось загрузить игру:', err);
  });

  mainWindow.once('ready-to-show', () => {
    if (!HEADLESS) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });

  if (typeof mainWindow.webContents.setVisualZoomLevelLimits === 'function') {
    mainWindow.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!HEADLESS) mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    buildMenu();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
