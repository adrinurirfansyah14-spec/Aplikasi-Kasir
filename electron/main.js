const { app, BrowserWindow, ipcMain, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { fork } = require('child_process');

const { formatReceiptEscPos, formatTestReceiptEscPos } = require('./escpos');
const { sendRawToPrinter } = require('./rawPrint');

const isDev = !app.isPackaged;
let mainWindow = null;
let serverProcess = null;
const activePrintWindows = new Set();
let serverPort = 5000;

function getConfigPath() {
  if (isDev) {
    return path.join(__dirname, '../config.json');
  }
  return path.join(path.dirname(app.getPath('exe')), 'config.json');
}

// Load config
function loadConfig() {
  const configPaths = [
    getConfigPath(),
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

// Save updates to external config.json
function saveConfig(updates = {}) {
  const targetPath = getConfigPath();
  let current = {};
  if (fs.existsSync(targetPath)) {
    try { current = JSON.parse(fs.readFileSync(targetPath, 'utf8')); } catch (e) {}
  } else {
    current = loadConfig();
  }
  const merged = { ...current, ...updates };
  fs.writeFileSync(targetPath, JSON.stringify(merged, null, 2), 'utf8');
  return merged;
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

async function getPhysicalPrinters() {
  if (!mainWindow || mainWindow.isDestroyed()) return [];
  const printers = await mainWindow.webContents.getPrintersAsync();
  return printers.filter(
    (p) => !isVirtualPrinter(p.name) && !isVirtualPrinter(p.displayName)
  );
}

async function selectPhysicalPrinter(preferredDeviceName) {
  const physicalPrinters = await getPhysicalPrinters();
  if (physicalPrinters.length === 0) return null;

  const savedName = loadConfig().PRINTER_NAME || '';
  const requestedName = preferredDeviceName || savedName;

  if (requestedName) {
    const requested = physicalPrinters.find(
      (p) => p.name === requestedName || p.displayName === requestedName
    );
    if (requested) return requested;
  }

  const autoThermal = physicalPrinters.find((p) =>
    /(rongta|rpp02|pos-58)/i.test(`${p.name} ${p.displayName || ''}`)
  );
  if (autoThermal) return autoThermal;

  return physicalPrinters[0];
}

// Always fetch latest store_name fresh from store_settings (id = 1) via local API
function fetchLatestStoreName() {
  return new Promise((resolve) => {
    try {
      const http = require('http');
      const req = http.get(`http://127.0.0.1:${serverPort}/api/settings/public`, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            resolve(parsed?.store_name ? String(parsed.store_name).trim() : '');
          } catch {
            resolve('');
          }
        });
      });
      req.on('error', () => resolve(''));
      req.setTimeout(2000, () => {
        req.destroy();
        resolve('');
      });
    } catch {
      resolve('');
    }
  });
}

async function printReceiptRaw(payload = {}) {
  const targetPrinter = await selectPhysicalPrinter(payload?.deviceName);

  if (!targetPrinter) {
    return {
      success: false,
      failureReason: 'Tidak ada printer fisik/thermal yang terdeteksi',
      printerName: null,
    };
  }

  try {
    // Always fetch latest store_name from DB right before formatting bytes
    const freshDbStoreName = await fetchLatestStoreName();
    const resolvedStoreName =
      freshDbStoreName ||
      (payload?.storeName && String(payload.storeName).trim()) ||
      (payload?.receipt?.storeName && String(payload.receipt.storeName).trim()) ||
      'TOKO';

    const escposBuffer = payload?.isTest
      ? formatTestReceiptEscPos(resolvedStoreName)
      : formatReceiptEscPos({
          ...(payload?.receipt || {}),
          storeName: resolvedStoreName,
        });

    console.log(
      `[RAW Print] Target="${targetPrinter.name}", storeName="${resolvedStoreName}", bytes=${escposBuffer.length}, isTest=${Boolean(payload?.isTest)}`
    );

    const res = await sendRawToPrinter(targetPrinter.name, escposBuffer);
    if (!res.success) {
      console.error('[RAW Print] Gagal:', res.failureReason);
    } else {
      console.log(`[RAW Print] Berhasil dikirim ke "${targetPrinter.name}"`);
    }
    return res;
  } catch (err) {
    console.error('[RAW Print] Exception:', err);
    return {
      success: false,
      failureReason: err?.message || 'Kesalahan saat memformat/mengirim data ESC/POS',
      printerName: targetPrinter.name,
    };
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Hidden receipt window for silent thermal printing
function createReceiptWindow({ html, targetPrinter }) {
  return new Promise((resolve) => {
    const printerName = targetPrinter.name;
    const win = new BrowserWindow({
      width: 260,
      height: 600,
      show: false,
      webPreferences: {
        backgroundThrottling: false,
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    activePrintWindows.add(win);

    let settled = false;
    const destroyWindowSafely = () => {
      if (win && !win.isDestroyed()) {
        win.destroy();
      }
      activePrintWindows.delete(win);
    };

    const finish = async (result, waitBeforeDestroyMs = 0) => {
      if (settled) return;
      settled = true;
      if (waitBeforeDestroyMs > 0) {
        await delay(waitBeforeDestroyMs);
      }
      destroyWindowSafely();
      resolve(result);
    };

    const runPrint = (printOpts) =>
      new Promise((resPrint) => {
        if (!win || win.isDestroyed()) {
          resPrint({ success: false, failureReason: 'Jendela cetak sudah tertutup' });
          return;
        }
        try {
          win.webContents.print(printOpts, (success, failureReason) => {
            resPrint({
              success: Boolean(success),
              failureReason: success ? '' : (failureReason || 'Printer gagal mencetak tanpa keterangan'),
            });
          });
        } catch (err) {
          resPrint({
            success: false,
            failureReason: err?.message || 'Gagal memanggil fungsi print',
          });
        }
      });

    win.webContents.once('did-fail-load', (_e, _code, desc) => {
      finish(
        {
          success: false,
          failureReason: desc || 'Gagal memuat dokumen struk',
          printerName,
        },
        0
      );
    });

    win.webContents.once('did-finish-load', async () => {
      try {
        await win.webContents.executeJavaScript(
          'document.fonts && document.fonts.ready ? document.fonts.ready.then(() => true) : true'
        );
        await delay(400);

        const rawHeight = await win.webContents.executeJavaScript(
          'document.documentElement.scrollHeight'
        );
        const scrollHeight = Number(rawHeight) || 0;
        const heightMicrons = Math.max(50000, Math.ceil(scrollHeight * 264.58) + 12000);

        console.log(
          `[Print] Target="${printerName}", scrollHeight=${scrollHeight}px, heightMicrons=${heightMicrons}`
        );

        const basePrintOpts = {
          silent: true,
          printBackground: true,
          color: false,
          deviceName: printerName,
          margins: { marginType: 'none' },
        };

        const primaryPrintOpts = {
          ...basePrintOpts,
          pageSize: { width: 58000, height: heightMicrons },
        };

        let result = await runPrint(primaryPrintOpts);

        if (!result.success) {
          console.warn(
            `[Print] Print dengan pageSize gagal (${result.failureReason}). Mencoba ulang tanpa pageSize...`
          );
          result = await runPrint(basePrintOpts);
        }

        if (!result.success) {
          console.error('[Print] Print gagal:', result.failureReason);
        } else {
          console.log(`[Print] Print berhasil dikirim ke "${printerName}"`);
        }

        await finish(
          {
            success: result.success,
            failureReason: result.failureReason,
            printerName,
          },
          1000
        );
      } catch (err) {
        console.error('[Print] Exception saat mencetak:', err);
        await finish(
          {
            success: false,
            failureReason: err?.message || 'Kesalahan saat memproses cetak struk',
            printerName,
          },
          1000
        );
      }
    });

    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  });
}

async function printReceiptSafe(payload) {
  const receiptHtml = typeof payload === 'string' ? payload : payload?.html;
  const requestedDevice = typeof payload === 'object' ? payload?.deviceName : undefined;

  if (!receiptHtml) {
    return {
      success: false,
      failureReason: 'Konten struk kosong',
      printerName: null,
    };
  }

  const targetPrinter = await selectPhysicalPrinter(requestedDevice);

  if (!targetPrinter) {
    return {
      success: false,
      failureReason: 'Tidak ada printer fisik/thermal yang terdeteksi',
      printerName: null,
    };
  }
  return await createReceiptWindow({ html: receiptHtml, targetPrinter });
}

// IPC Handlers
ipcMain.on('print-receipt', async (event, payload) => {
  await printReceiptSafe(payload);
});

ipcMain.handle('print-receipt-silent', async (event, payload) => {
  if (payload && (payload.receipt || payload.isTest)) {
    return await printReceiptRaw(payload);
  }
  return await printReceiptSafe(payload);
});

ipcMain.handle('print-receipt-raw', async (event, payload) => {
  return await printReceiptRaw(payload);
});

ipcMain.handle('print-test-receipt-raw', async (event, payload) => {
  return await printReceiptRaw({
    isTest: true,
    storeName: payload?.storeName,
    deviceName: payload?.deviceName,
  });
});

ipcMain.handle('get-printers', async () => {
  if (!mainWindow) return [];
  return await mainWindow.webContents.getPrintersAsync();
});

ipcMain.handle('get-physical-printers', async () => {
  return await getPhysicalPrinters();
});

ipcMain.handle('get-printer-config', () => {
  const cfg = loadConfig();
  return { printerName: cfg.PRINTER_NAME || '' };
});

ipcMain.handle('set-printer-config', (event, printerName) => {
  const cleanName = typeof printerName === 'string' ? printerName.trim() : '';
  saveConfig({ PRINTER_NAME: cleanName });
  return { success: true, printerName: cleanName };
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
