const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const scannerState = require('../scannerState');

function buildPairingInfo(req) {
  const { primaryIp, interfaces } = scannerState.getLanIps();
  const httpPort = req.app.get('httpPort') || 5000;
  const httpsPort = req.app.get('httpsPort') || 5443;
  const pin = scannerState.getPin();
  const status = scannerState.getScannerStatus();

  return {
    pin,
    httpPort,
    httpsPort,
    primaryIp,
    lanIps: interfaces,
    scannerUrl: `https://${primaryIp}:${httpsPort}/scanner?pin=${pin}`,
    ...status,
  };
}

// GET /api/scanner/pairing-info (Desktop authenticated)
router.get('/pairing-info', requireAuth, (req, res) => {
  res.json(buildPairingInfo(req));
});

// POST /api/scanner/regenerate-pin (Desktop authenticated)
router.post('/regenerate-pin', requireAuth, (req, res) => {
  const newPin = scannerState.regeneratePin();
  const io = scannerState.getIo();

  // Disconnect previously paired mobile clients so they re-verify with new PIN
  if (io) {
    for (const socketId of Array.from(scannerState.mobileClients.keys())) {
      const sock = io.sockets.sockets.get(socketId);
      if (sock) {
        sock.emit('auth-error', { message: 'PIN pairing telah diperbarui di desktop. Masukkan PIN baru.' });
        sock.disconnect(true);
      }
    }
  }

  res.json({ ...buildPairingInfo(req), pin: newPin });
});

// POST /api/scanner/verify-pin (Mobile companion)
router.post('/verify-pin', (req, res) => {
  const { pin } = req.body || {};
  const submitted = pin != null ? String(pin).trim() : '';
  if (!submitted || submitted !== scannerState.getPin()) {
    return res.status(401).json({ valid: false, message: 'PIN pairing tidak valid' });
  }
  res.json({ valid: true });
});

module.exports = router;
