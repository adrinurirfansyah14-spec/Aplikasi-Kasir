const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const selfsigned = require('selfsigned');

let pairingPin = String(crypto.randomInt(1000, 10000));
let ioInstance = null;
const mobileClients = new Map(); // socketId -> { connectedAt }
const desktopClients = new Set();

function getPin() {
  return pairingPin;
}

function regeneratePin() {
  pairingPin = String(crypto.randomInt(1000, 10000));
  return pairingPin;
}

function setIo(io) {
  ioInstance = io;
}

function getIo() {
  return ioInstance;
}

function getScannerStatus() {
  return {
    connected: mobileClients.size > 0,
    count: mobileClients.size,
  };
}

function broadcastScannerStatus() {
  if (!ioInstance) return;
  ioInstance.to('desktop').emit('scanner-status', getScannerStatus());
}

function addMobileClient(socketId) {
  mobileClients.set(socketId, { connectedAt: new Date().toISOString() });
  broadcastScannerStatus();
}

function removeMobileClient(socketId) {
  if (mobileClients.delete(socketId)) {
    broadcastScannerStatus();
  }
}

function addDesktopClient(socketId) {
  desktopClients.add(socketId);
}

function removeDesktopClient(socketId) {
  desktopClients.delete(socketId);
}

/**
 * Score network interface so physical Wi-Fi / Ethernet / Hotspot LAN adapters
 * rank higher than virtual adapters (WSL, Hyper-V, VirtualBox, VMware, etc.).
 */
function scoreInterface(name, address) {
  const lower = String(name || '').toLowerCase();
  let score = 0;

  // Prefer typical LAN subnets
  if (address.startsWith('192.168.')) score += 50;
  else if (address.startsWith('10.')) score += 40;
  else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(address)) score += 20;

  // Prefer Wi-Fi / Hotspot / Ethernet adapter names
  if (/(wi-?fi|wlan|wireless|hotspot|local area connection)/.test(lower)) score += 40;
  if (/(ethernet|en0|eth0)/.test(lower)) score += 30;

  // Penalize virtual / VPN adapters
  if (/(vethernet|wsl|hyper-v|vmware|virtualbox|vbox|docker|tailscale|zerotier|hamachi|loopback|tunnel|npcap|bluetooth)/.test(lower)) {
    score -= 100;
  }

  return score;
}

/**
 * Detect active local IPv4 LAN addresses via os.networkInterfaces().
 */
function getLanIps() {
  const nets = os.networkInterfaces();
  const candidates = [];

  for (const [name, addrs] of Object.entries(nets)) {
    if (!Array.isArray(addrs)) continue;
    for (const addr of addrs) {
      const isIPv4 = addr.family === 'IPv4' || addr.family === 4;
      if (!isIPv4 || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue; // skip link-local APIPA
      candidates.push({
        name,
        address: addr.address,
        score: scoreInterface(name, addr.address),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const interfaces = candidates.map(({ name, address }) => ({ name, address }));
  const primaryIp = interfaces.length > 0 ? interfaces[0].address : '127.0.0.1';

  return { primaryIp, interfaces };
}

/**
 * Load cached self-signed SSL cert/key from CONFIG_DIR or generate and persist new ones.
 */
async function getOrCreateSslCredentials(configDir) {
  const resolvedDir = configDir || path.join(__dirname, '..');
  const certPath = path.join(resolvedDir, 'scanner-cert.pem');
  const keyPath = path.join(resolvedDir, 'scanner-key.pem');

  try {
    if (fs.existsSync(certPath) && fs.existsSync(keyPath)) {
      const cert = fs.readFileSync(certPath, 'utf8');
      const key = fs.readFileSync(keyPath, 'utf8');
      if (cert && key) {
        return { cert, key, certPath, keyPath, cached: true };
      }
    }
  } catch (err) {
    console.warn('⚠️ Failed to read cached SSL certificate:', err.message);
  }

  const { interfaces } = getLanIps();
  const altNames = [
    { type: 2, value: 'localhost' },
    { type: 7, ip: '127.0.0.1' },
    ...interfaces.map((iface) => ({ type: 7, ip: iface.address })),
  ];

  const attrs = [{ name: 'commonName', value: 'Aplikasi Kasir POS Scanner' }];
  const notAfterDate = new Date(Date.now() + 825 * 24 * 60 * 60 * 1000);

  const pems = await selfsigned.generate(attrs, {
    keySize: 2048,
    algorithm: 'sha256',
    notAfterDate,
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames },
    ],
  });

  try {
    if (!fs.existsSync(resolvedDir)) {
      fs.mkdirSync(resolvedDir, { recursive: true });
    }
    fs.writeFileSync(certPath, pems.cert, 'utf8');
    fs.writeFileSync(keyPath, pems.private, 'utf8');
  } catch (err) {
    console.warn('⚠️ Could not persist SSL certificate to CONFIG_DIR:', err.message);
  }

  return { cert: pems.cert, key: pems.private, certPath, keyPath, cached: false };
}

module.exports = {
  getPin,
  regeneratePin,
  setIo,
  getIo,
  getScannerStatus,
  broadcastScannerStatus,
  addMobileClient,
  removeMobileClient,
  addDesktopClient,
  removeDesktopClient,
  getLanIps,
  getOrCreateSslCredentials,
  mobileClients,
};
