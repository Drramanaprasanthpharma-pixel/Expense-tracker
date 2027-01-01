const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'www');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const item of ['index.html', 'css', 'js']) {
  const src = path.join(root, item);
  if (!fs.existsSync(src)) throw new Error('Missing web asset: ' + item);
  fs.cpSync(src, path.join(out, item), { recursive: true });
}
console.log('Prepared Capacitor web assets in www/');
