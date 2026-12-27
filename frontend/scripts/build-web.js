/* global __dirname */
// Builds the installable web app into dist/.
// Usage: node scripts/build-web.js [folder it is published under, no slash, e.g. wardmatch-app]
const { execSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const folder = (process.argv[2] || "").replace(/\/$/, "");
if (/[:\\/]/.test(folder)) throw new Error("Give just the folder name, without slashes");
const base = folder && `/${folder}`;

execSync('npx expo export --platform web --output-dir dist', { cwd: root, stdio: 'inherit', env: { ...process.env, WARDMATCH_WEB_BASE: base } });
fs.cpSync(path.join(root, 'web-app'), dist, { recursive: true });

const index = path.join(dist, 'index.html');
const html = fs.readFileSync(index, 'utf8').replace('</head>', `
    <link rel="manifest" href="${base}/manifest.webmanifest" />
    <link rel="apple-touch-icon" href="${base}/icons/icon-192.png" />
    <meta name="theme-color" content="#FFFFFF" />
    <script>if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('${base}/sw.js'));</script>
  </head>`);
if (!html.includes('manifest.webmanifest')) throw new Error('Could not add the install tags to index.html');
fs.writeFileSync(index, html);
fs.writeFileSync(path.join(dist, '404.html'), html); // GitHub Pages serves this for inner pages
fs.writeFileSync(path.join(dist, '.nojekyll'), '');  // or it drops the _expo folder

const skip = new Set(['sw.js', '404.html', '.nojekyll', 'metadata.json']);
const files = fs.readdirSync(dist, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
  .map(f => path.relative(dist, path.join(f.parentPath || f.path, f.name)).replaceAll('\\', '/')).filter(f => !skip.has(f)).sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(fs.readFileSync(path.join(dist, f)));
const sw = path.join(dist, 'sw.js');
fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace('__VERSION__', hash.digest('hex').slice(0, 12))
  .replace('__FILES__', JSON.stringify(['./', ...files.map(f => './' + f.split('/').map(encodeURIComponent).join('/'))])));
console.log(`Built ${files.length} files for ${base || '/'}`);
