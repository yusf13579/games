const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const socketClient = path.join(root, 'node_modules', 'socket.io', 'client-dist', 'socket.io.min.js');
const vendorDir = path.join(root, 'public', 'vendor');
const webDir = path.join(root, 'www');

if (!fs.existsSync(socketClient)) {
  console.error('Socket.IO client file not found. Run npm install first.');
  process.exit(1);
}
fs.mkdirSync(vendorDir, { recursive: true });
fs.copyFileSync(socketClient, path.join(vendorDir, 'socket.io.min.js'));
if (fs.existsSync(webDir)) fs.rmSync(webDir, { recursive: true, force: true });
fs.cpSync(path.join(root, 'public'), webDir, { recursive: true });
console.log('Mobile web assets prepared in ./www');
