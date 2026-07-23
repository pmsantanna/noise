const { app, BrowserWindow, ipcMain, session } = require('electron');
const path = require('path');

// Transparência exige desabilitar aceleração composta em alguns Linux/WMs;
// no Windows/macOS funciona nativamente.
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-transparent-visuals');
}

function createWindow() {
  const win = new BrowserWindow({
    width: 900,
    height: 900,
    transparent: true,          // janela totalmente transparente
    frame: false,               // sem moldura — só o orbe visível
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Autoriza captura do microfone sem prompt
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
    cb(permission === 'media');
  });

  win.loadFile('index.html');

  ipcMain.on('app:quit', () => app.quit());
  ipcMain.on('win:minimize', () => win.minimize());
}

app.whenReady().then(() => {
  // pequeno atraso ajuda o compositor no Linux a aplicar transparência
  setTimeout(createWindow, process.platform === 'linux' ? 300 : 0);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
