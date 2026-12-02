const fs = require('fs');
const path = require('path');
const manifest = path.resolve(__dirname, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifest)) {
  console.error('Android project not found. Run: npx cap add android');
  process.exit(1);
}
let xml = fs.readFileSync(manifest, 'utf8');
if (!xml.includes('android.permission.INTERNET')) {
  xml = xml.replace(/<manifest([^>]*)>/, '<manifest$1>\n    <uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />');
}
xml = xml.replace(/<application\b([^>]*)>/, (match, attrs) => {
  let updated = attrs;
  if (!/android:usesCleartextTraffic=/.test(updated)) updated += ' android:usesCleartextTraffic="true"';
  return `<application${updated}>`;
});
fs.writeFileSync(manifest, xml);
console.log('Android manifest configured for local Wi-Fi / Hotspot connections.');
