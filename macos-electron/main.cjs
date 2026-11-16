const { app, BrowserWindow, Menu, shell, nativeTheme } = require('electron');
const path = require('path');

nativeTheme.themeSource = 'dark';

const CLOUD_BACKEND_URL =
  process.env.CAPITAL_RENKO_BACKEND_URL ||
  'https://ais-pre-ukiwoxzq7gyn342x7gid2o-327306794524.europe-west2.run.app';

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1560,
    height: 960,
    minWidth: 1024,
    minHeight: 680,
    title: 'Youtra Multi Portfolio Bot',
    backgroundColor: '#050811',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 14 },
    fullscreenable: true,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'icons', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  // Load bundled local UI if present, otherwise connect directly to cloud backend in dedicated native window
  const localIndex = path.join(__dirname, 'app-dist', 'index.html');
  const fs = require('fs');
  if (fs.existsSync(localIndex)) {
    mainWindow.loadFile(localIndex);
  } else {
    mainWindow.loadURL(CLOUD_BACKEND_URL);
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function buildMacMenu() {
  const template = [
    {
      label: 'Youtra Multi Portfolio Bot',
      submenu: [
        { role: 'about', label: 'About Youtra Multi Portfolio Bot' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit', label: 'Quit Youtra Multi Portfolio Bot (Backend Remains Running 24/7)' },
      ],
    },
    {
      label: 'View & Chart',
      submenu: [
        {
          label: 'Toggle Full-Screen Renko Chart',
          accelerator: 'Ctrl+Cmd+F',
          click: () => {
            if (mainWindow) {
              mainWindow.setFullScreen(!mainWindow.isFullScreen());
            }
          },
        },
        { type: 'separator' },
        { role: 'reload', label: 'Sync with Cloud Backend' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  buildMacMenu();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  // Closing the MacBook application never stops the cloud Renko trading worker
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
