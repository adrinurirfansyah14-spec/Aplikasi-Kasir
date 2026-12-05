const scannerState = require('../scannerState');

function isValidScannerPin(req) {
  const headerPin = req.headers['x-scanner-pin'];
  const pin = headerPin != null ? String(headerPin).trim() : '';
  return Boolean(pin && pin === scannerState.getPin());
}

function requireAuth(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ message: 'Silakan login terlebih dahulu' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ message: 'Silakan login terlebih dahulu' });
  }
  if (req.session.user.role !== 'admin') {
    return res.status(403).json({ message: 'Akses ditolak. Hanya Admin yang dapat mengakses fitur ini' });
  }
  next();
}

function requireAuthOrScannerPin(req, res, next) {
  if ((req.session && req.session.user) || isValidScannerPin(req)) {
    return next();
  }
  return res.status(401).json({ message: 'Silakan login atau hubungkan HP Scanner dengan PIN yang valid' });
}

function requireAdminOrScannerPin(req, res, next) {
  if (isValidScannerPin(req)) {
    return next();
  }
  if (!req.session || !req.session.user) {
    return res.status(401).json({ message: 'Silakan login atau hubungkan HP Scanner dengan PIN yang valid' });
  }
  if (req.session.user.role !== 'admin') {
    return res.status(403).json({ message: 'Akses ditolak. Hanya Admin yang dapat mengakses fitur ini' });
  }
  next();
}

module.exports = {
  requireAuth,
  requireAdmin,
  requireAuthOrScannerPin,
  requireAdminOrScannerPin,
  isValidScannerPin,
};
