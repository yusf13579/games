const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'node_modules', 'socket.io', 'client-dist', 'socket.io.min.js');
const destinationDir = path.join(root, 'public', 'vendor');
if (!fs.existsSync(source)) {
  console.error('Socket.IO browser client was not found. Complete npm install first.');
  process.exit(1);
}
fs.mkdirSync(destinationDir, { recursive: true });
fs.copyFileSync(source, path.join(destinationDir, 'socket.io.min.js'));
