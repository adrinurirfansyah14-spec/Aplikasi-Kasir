const { app, BrowserWindow, ipcMain, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { fork } = require('child_process');

const isDev = !app.isPackaged;
let mainWindow = null;
let serverProcess = null;
let receiptWindow = null;
let serverPort = 5000;

// Load config
function loadConfig() {
  const configPaths = [
    path.join(path.dirname(app.getPath('exe')), 'config.json'),
    path.join(app.getAppPath(), '../config.json'),
    path.join(process.cwd(), 'config.json'),
  ];
  for (const p of configPaths) {
    if (fs.existsSync(p)) {
      try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) {}
    }
  }
  return {};
}

// Start Express backend
function startServer() {
  return new Promise((resolve, reject) => {
    const config = loadConfig();
    serverPort = config.PORT || 5000;

    const serverPath = isDev
      ? path.join(__dirname, '../server/index.js')
      : path.join(app.getAppPath(), 'server/index.js');

    const uploadDir = isDev
      ? path.join(__dirname, '../uploads')
      : path.join(path.dirname(app.getPath('exe')), 'uploads');

    const configDir = isDev
      ? path.join(__dirname, '..')
      : path.dirname(app.getPath('exe'));

    serverProcess = fork(serverPath, [], {
      env: {
        ...process.env,
        NODE_ENV: isDev ? 'development' : 'production',
        PORT: String(serverPort),
        UPLOAD_DIR: uploadDir,
        CONFIG_DIR: configDir,
        ELECTRON_RUN_AS_NODE: '1',
      },
      stdio: 'pipe',
    });

    serverProcess.stdout.on('data', (data) => {
      const msg = data.toString();
      console.log('[Server]', msg);
      if (msg.includes('running on')) resolve(serverPort);
    });

    serverProcess.stderr.on('data', (data) => {
      console.error('[Server Error]', data.toString());
    });

    serverProcess.on('error', reject);

    // Timeout fallback
    setTimeout(() => resolve(serverPort), 5000);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 600,
    show: false,
    icon: path.join(__dirname, '../assets/icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,
    },
    titleBarStyle: 'default',
    title: 'Aplikasi Kasir POS',
  });

  // Hide menu bar
  Menu.setApplicationMenu(null);

  const url = isDev
    ? 'http://localhost:5173'
    : `http://127.0.0.1:${serverPort}`;

  mainWindow.loadURL(url);
  mainWindow.maximize();
  mainWindow.show();

  if (isDev) mainWindow.webContents.openDevTools();

  mainWindow.on('closed', () => { mainWindow = null; });
}

const VIRTUAL_PRINTER_PATTERNS = [
  'microsoft print to pdf',
  'microsoft xps document writer',
  'onenote',
  'fax',
  'adobe pdf',
  'foxit',
  'cutepdf',
  'pdf24',
  'nitro pdf',
];

function isVirtualPrinter(name = '') {
  const lower = String(name).toLowerCase();
  return VIRTUAL_PRINTER_PATTERNS.some((pattern) => lower.includes(pattern));
}

async function selectPhysicalPrinter(preferredDeviceName) {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  const printers = await mainWindow.webContents.getPrintersAsync();
  const physicalPrinters = printers.filter(
    (p) => !isVirtualPrinter(p.name) && !isVirtualPrinter(p.displayName)
  );
  if (physicalPrinters.length === 0) return null;

  if (preferredDeviceName) {
    const requested = physicalPrinters.find((p) => p.name === preferredDeviceName);
    if (requested) return requested.name;
  }

  const thermal = physicalPrinters.find((p) =>
    /(thermal|pos|receipt|58|80|xprinter|epson|tm-|bixolon|star|rongta|zywell|gprinter|zj-)/i.test(
      `${p.name} ${p.displayName || ''}`
    )
  );
  if (thermal) return thermal.name;

  const defaultPhysical = physicalPrinters.find((p) => p.isDefault);
  return (defaultPhysical || physicalPrinters[0]).name;
}

// Hidden receipt window for silent printing
function createReceiptWindow({ html, deviceName }) {
  return new Promise((resolve) => {
    if (receiptWindow) {
      receiptWindow.destroy();
      receiptWindow = null;
    }

    receiptWindow = new BrowserWindow({
      width: 320,
      height: 600,
      show: false,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (receiptWindow) {
        receiptWindow.destroy();
        receiptWindow = null;
      }
      resolve(result);
    };

    receiptWindow.webContents.once('did-fail-load', (_e, _code, desc) => {
      finish({ printed: false, reason: 'load_failed', errorType: desc });
    });

    receiptWindow.webContents.once('did-finish-load', () => {
      const printOpts = {
        silent: true,
        printBackground: true,
        margins: { marginType: 'none' },
        pageSize: { width: 80000, height: 297000 }, // 80mm width
        deviceName,
      };

      receiptWindow.webContents.print(printOpts, (success, errorType) => {
        if (!success) console.error('Print failed:', errorType);
        finish({ printed: Boolean(success), deviceName, errorType });
      });
    });

    receiptWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  });
}

async function printReceiptSafe(payload) {
  const receiptHtml = typeof payload === 'string' ? payload : payload?.html;
  const requestedDevice = typeof payload === 'object' ? payload?.deviceName : undefined;
  const deviceName = await selectPhysicalPrinter(requestedDevice);

  if (!deviceName) {
    return { printed: false, reason: 'no_physical_printer' };
  }
  return await createReceiptWindow({ html: receiptHtml, deviceName });
}

// IPC Handlers
ipcMain.on('print-receipt', async (event, payload) => {
  await printReceiptSafe(payload);
});

ipcMain.handle('print-receipt-silent', async (event, payload) => {
  return await printReceiptSafe(payload);
});

ipcMain.handle('get-printers', async () => {
  if (!mainWindow) return [];
  return await mainWindow.webContents.getPrintersAsync();
});

ipcMain.handle('get-server-port', () => serverPort);

ipcMain.handle('check-db-connection', async () => {
  try {
    const http = require('http');
    return await new Promise((resolve) => {
      const req = http.get(`http://127.0.0.1:${serverPort}/api/health`, (res) => {
        let data = '';
        res.on('data', d => data += d);
        res.on('end', () => {
          try { resolve(JSON.parse(data)); } catch { resolve({ status: 'error' }); }
        });
      });
      req.on('error', () => resolve({ status: 'error', db: 'disconnected' }));
      req.setTimeout(3000, () => resolve({ status: 'error', db: 'timeout' }));
    });
  } catch (e) {
    return { status: 'error', message: e.message };
  }
});

ipcMain.handle('save-file-dialog', async (event, { filename, data, mimeType }) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: filename,
    filters: [{ name: 'All Files', extensions: ['*'] }],
  });
  if (!result.canceled && result.filePath) {
    const buf = Buffer.from(data, 'base64');
    fs.writeFileSync(result.filePath, buf);
    return { success: true, filePath: result.filePath };
  }
  return { success: false };
});

// App lifecycle
app.whenReady().then(async () => {
  try {
    await startServer();
  } catch (e) {
    console.error('Server failed to start:', e);
  }
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (serverProcess) {
    serverProcess.kill('SIGTERM');
    serverProcess = null;
  }
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (serverProcess) {
    serverProcess.kill('SIGTERM');
    serverProcess = null;
  }
});
