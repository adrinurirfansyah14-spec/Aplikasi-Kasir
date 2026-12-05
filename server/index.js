const express = require('express');
const cors = require('cors');
const session = require('express-session');
const http = require('http');
const https = require('https');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const { initializeDatabase, queryOne } = require('./db');
const scannerState = require('./scannerState');

const app = express();

// Config
let config = {};
const configPaths = [
  process.env.CONFIG_DIR ? path.join(process.env.CONFIG_DIR, 'config.json') : null,
  path.join(path.dirname(process.execPath || ''), 'config.json'),
  path.join(process.cwd(), 'config.json'),
  path.join(__dirname, '../config.json'),
].filter(Boolean);
for (const cfgPath of configPaths) {
  if (fs.existsSync(cfgPath)) {
    try { config = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); break; } catch (e) {}
  }
}
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const PORT = parseInt(config.PORT || process.env.PORT || '5000', 10);
const HTTPS_PORT = parseInt(config.HTTPS_PORT || process.env.HTTPS_PORT || '5443', 10);
const SESSION_SECRET = config.SESSION_SECRET || process.env.SESSION_SECRET || 'pos-secret-key';
const CONFIG_DIR = process.env.CONFIG_DIR || path.join(__dirname, '..');

// Upload dir (external writable folder next to .exe in production)
const uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

// Middleware
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 }
}));

// Static uploads
app.use('/uploads', express.static(uploadDir));

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/products', require('./routes/products'));
app.use('/api/transactions', require('./routes/transactions'));
app.use('/api/expenses', require('./routes/expenses'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/users', require('./routes/users'));
app.use('/api/backup', require('./routes/backup'));
app.use('/api/scanner', require('./routes/scanner'));

// Health check
app.get('/api/health', async (req, res) => {
  try {
    const { getPool } = require('./db');
    const pool = await getPool();
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected' });
  } catch (e) {
    res.status(503).json({ status: 'error', db: 'disconnected', message: e.message });
  }
});

// Normalize trailing slash on /scanner/ so relative Vite ./assets resolves cleanly
app.use((req, res, next) => {
  if (req.method === 'GET' && req.path === '/scanner/') {
    const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    return res.redirect(302, `/scanner${qs}`);
  }
  next();
});

// Serve frontend in production
const distPath = path.join(__dirname, '../dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res) => {
    if (!req.path.startsWith('/api')) {
      res.sendFile(path.join(distPath, 'index.html'));
    }
  });
}

function setupSocketIO(io) {
  app.set('io', io);
  app.set('httpPort', PORT);
  app.set('httpsPort', HTTPS_PORT);
  scannerState.setIo(io);

  io.on('connection', (socket) => {
    const auth = socket.handshake.auth || {};
    const role = auth.role === 'mobile' ? 'mobile' : 'desktop';

    if (role === 'mobile') {
      const submittedPin = auth.pin != null ? String(auth.pin).trim() : '';
      if (!submittedPin || submittedPin !== scannerState.getPin()) {
        socket.emit('auth-error', { message: 'PIN pairing tidak valid atau sudah berubah' });
        socket.disconnect(true);
        return;
      }

      socket.join('mobile-scanners');
      scannerState.addMobileClient(socket.id);

      socket.on('mobile-scan-checkout', async (payload, callback) => {
        const rawCode = typeof payload === 'string' ? payload : payload?.code;
        const code = rawCode != null ? String(rawCode).trim() : '';
        if (!code) {
          if (typeof callback === 'function') callback({ ok: false, message: 'Kode barcode/QR kosong' });
          return;
        }

        try {
          const product = await queryOne('SELECT * FROM products WHERE qr_code = ?', [code]);

          // Forward to desktop Dashboard Kasir to execute exact existing scan logic
          io.to('desktop').emit('mobile-scan-checkout', {
            code,
            product: product || null,
            timestamp: Date.now(),
          });

          if (product) {
            if (typeof callback === 'function') {
              callback({ ok: true, product });
            }
          } else {
            if (typeof callback === 'function') {
              callback({ ok: false, code, message: `Produk belum terdaftar: ${code}` });
            }
          }
        } catch (err) {
          if (typeof callback === 'function') {
            callback({ ok: false, code, message: err.message || 'Gagal membaca data produk' });
          }
        }
      });

      socket.on('products-updated', (payload) => {
        io.to('desktop').emit('products-updated', payload || { timestamp: Date.now() });
      });

      socket.on('disconnect', () => {
        scannerState.removeMobileClient(socket.id);
      });
    } else {
      socket.join('desktop');
      scannerState.addDesktopClient(socket.id);
      socket.emit('scanner-status', scannerState.getScannerStatus());

      socket.on('disconnect', () => {
        scannerState.removeDesktopClient(socket.id);
      });
    }
  });
}

// Start
async function start() {
  try {
    await initializeDatabase();

    const httpServer = http.createServer(app);
    const sslCreds = await scannerState.getOrCreateSslCredentials(CONFIG_DIR);
    const httpsServer = https.createServer({ key: sslCreds.key, cert: sslCreds.cert }, app);

    const io = new Server({
      cors: { origin: true, credentials: true },
    });
    io.attach(httpServer);
    io.attach(httpsServer);
    setupSocketIO(io);

    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log(`🚀 POS Server running on http://0.0.0.0:${PORT}`);
    });

    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
      const { primaryIp } = scannerState.getLanIps();
      console.log(`🔒 POS HTTPS Scanner Server running on https://${primaryIp}:${HTTPS_PORT}/scanner`);
    });
  } catch (err) {
    console.error('❌ Failed to start server:', err.message);
    process.exit(1);
  }
}

start();

module.exports = app;
