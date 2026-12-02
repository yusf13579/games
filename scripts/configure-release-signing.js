'use strict';
const fs = require('fs');
const path = require('path');
const gradleFile = path.resolve(__dirname, '..', 'android', 'app', 'build.gradle');
const required = ['ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD', 'ANDROID_KEYSTORE_FILE'];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing environment variable: ${key}`);
    process.exit(1);
  }
}
if (!fs.existsSync(gradleFile)) {
  console.error('android/app/build.gradle not found. Generate the Android project first.');
  process.exit(1);
}
let source = fs.readFileSync(gradleFile, 'utf8');
if (source.includes('signingConfigs.release')) {
  console.log('Release signing already configured.');
  process.exit(0);
}
function blockBounds(text, marker, from = 0) {
  const start = text.indexOf(marker, from);
  if (start < 0) return null;
  const open = text.indexOf('{', start);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    if (text[i] === '}' && --depth === 0) return { start, open, close: i };
  }
  return null;
}
const android = blockBounds(source, 'android');
if (!android) throw new Error('Could not locate android { } block.');
const buildTypes = blockBounds(source, 'buildTypes', android.open);
if (!buildTypes) throw new Error('Could not locate buildTypes { } block.');
const release = blockBounds(source, 'release', buildTypes.open);
if (!release) throw new Error('Could not locate release { } block.');
const signing = `signingConfigs {\n        release {\n            storeFile file(System.getenv('ANDROID_KEYSTORE_FILE'))\n            storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')\n            keyAlias System.getenv('ANDROID_KEY_ALIAS')\n            keyPassword System.getenv('ANDROID_KEY_PASSWORD')\n        }\n    }\n    `;
source = source.slice(0, buildTypes.start) + signing + source.slice(buildTypes.start);
const updatedBuildTypes = blockBounds(source, 'buildTypes', android.open);
const updatedRelease = blockBounds(source, 'release', updatedBuildTypes.open);
const insertAt = updatedRelease.open + 1;
source = source.slice(0, insertAt) + '\n            signingConfig signingConfigs.release' + source.slice(insertAt);
fs.writeFileSync(gradleFile, source);
console.log('Release signing configured.');
