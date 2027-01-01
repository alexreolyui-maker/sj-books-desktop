// Run from the source tree on macOS. Keep downloads and temporary files here.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import path from 'node:path';
import { packager } from '@electron/packager';
import { listPackage, extractFile, getRawHeader } from '@electron/asar';
import { flipFuses, FuseV1Options, FuseVersion, FuseState, getCurrentFuseWire } from '@electron/fuses';
import sharp from 'sharp';

process.chdir(import.meta.dirname);
const output = '.build';
const app = path.resolve('../app');
const branding = path.resolve('../brand');
const version = JSON.parse(fs.readFileSync(path.join(app, 'package.json'))).version;
assert.match(version, /^\d+\.\d+\.\d+$/);
const electron = '45.8.3';
const installer = output + '/SJ-Books-' + version + '-Windows-x64-Setup.exe';
const sha = (data) => createHash('sha256').update(data).digest('hex');
const digest = (f) => sha(fs.readFileSync(f));
const run = (file, args) => execFileSync(file, args, { stdio: 'inherit' });
fs.mkdirSync(output, { recursive: true });
function download(url, hash) {
  const file = path.join(output, path.basename(url));
  if (!fs.existsSync(file) || digest(file) !== hash) {
    run('curl', ['--proto', '=https', '-fsSL', '--retry', '3', '-o', file + '.tmp', url]);
    assert.equal(digest(file + '.tmp'), hash, 'Unexpected checksum for ' + file);
    fs.renameSync(file + '.tmp', file);
  }
  return file;
}
download(
  'https://github.com/electron/electron/releases/download/v' +
    electron +
    '/electron-v' +
    electron +
    '-win32-x64.zip',
  'ecd177071a451c969516cc945187ea1c9dcd5c95804c852081e8d36a994c7600',
);
const nsis = download(
  'https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis%402.0.4/nsis-bundle-3.13.tar.gz',
  'c18e9ad9684cf4c5bbd7b768cbf1b056d40771d7bd9ae1b513346452decf89d2',
);
run('tar', ['-xzf', nsis, '-C', output]);
assert.equal(process.platform, 'darwin', 'Use a Mac to run this cross-build script.');
const sevenzip =
  process.arch === 'arm64'
    ? download(
        'https://github.com/ip7z/7zip/releases/download/26.07/7z2607-mac.tar.xz',
        'c3278c141c50d4dbd3a6e884a88ef25802f1b64bdbdd49ee1525c180c58cf400',
      )
    : download(
        'https://github.com/ip7z/7zip/releases/download/26.07/7z2607-mac-x64.tar.xz',
        '83490a0d33191e104116c885673b9f1174e78884e70d981dbdc513e027dac359',
      );
run('tar', ['-xf', sevenzip, '-C', output, '7zz']);

// Create a 24-bit bitmap for the native Welcome and Finish wizard panels.
async function wizardArt() {
  const w = 164,
    h = 314;
  const icon = await sharp(path.join(branding, 'icon.png')).resize(94, 94).png().toBuffer();
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="164" height="314">' +
    '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#faf9ff"/><stop offset="1" stop-color="#ded5ff"/></linearGradient></defs>' +
    '<path fill="url(#bg)" d="M0 0h164v314H0z"/>' +
    '<g fill="none" stroke="#ffffff" stroke-opacity=".75">' +
    [62, 85, 109, 134, 162, 192].map((r) => '<circle cx="82" cy="146" r="' + r + '"/>').join('') +
    '</g></svg>';
  const rgb = await sharp(Buffer.from(svg))
    .composite([{ input: icon, top: 99, left: 35 }])
    .removeAlpha()
    .raw()
    .toBuffer();
  assert.equal(rgb.length, w * h * 3);
  const bmp = Buffer.alloc(54 + rgb.length);
  bmp.write('BM');
  bmp.writeUInt32LE(bmp.length, 2);
  bmp.writeUInt32LE(54, 10);
  bmp.writeUInt32LE(40, 14);
  bmp.writeUInt32LE(w, 18);
  bmp.writeUInt32LE(h, 22);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(24, 28);
  bmp.writeUInt32LE(rgb.length, 34);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const src = (y * w + x) * 3,
        dest = 54 + ((h - 1 - y) * w + x) * 3;
      bmp[dest] = rgb[src + 2];
      bmp[dest + 1] = rgb[src + 1];
      bmp[dest + 2] = rgb[src];
    }
  fs.writeFileSync(output + '/wizard.bmp', bmp);
  fs.copyFileSync(path.join(branding, 'icon.ico'), output + '/icon.ico');
}
await wizardArt();
function assertAppFile(file) {
  if (file === 'update-public.pem') {
    assert.match(
      fs.readFileSync(path.join(app, file), 'utf8'),
      /^-----BEGIN PUBLIC KEY-----\s+[a-zA-Z0-9/+\r\n=]+\s+-----END PUBLIC KEY-----\s*$/,
    );
    return;
  }
  assert(
    !/(^|\/)\.|node_modules|\.(db|sqlite3?|sqlite-wal|sqlite-shm|pem|key|pfx|log|env)$/i.test(file),
    'Unexpected entry ' + file,
  );
}
const appFiles = fs.readdirSync(app, { recursive: true }).filter((file) => !file.endsWith('.DS_Store'));
const sourceHashes = new Map();
for (const file of appFiles) {
  assertAppFile(file);
  const src = path.join(app, file);
  const stat = fs.lstatSync(src);
  assert(!stat.isSymbolicLink());
  if (stat.isFile()) sourceHashes.set(file, digest(src));
}
const html = fs.readFileSync(path.join(app, 'index.html'), 'utf8');
for (const [, asset] of html.matchAll(/(?:src|href)=["']\.\/([^"']+)["']/g)) {
  assert(sourceHashes.has(asset) && fs.statSync(path.join(app, asset)).size > 0, 'Missing asset ' + asset);
}
const [dir] = await packager({
  dir: app,
  out: path.resolve(output),
  tmpdir: path.resolve(output, 'tmp'),
  platform: 'win32',
  arch: 'x64',
  name: 'SJ Books Preview',
  appVersion: version,
  electronVersion: electron,
  electronZipDir: path.resolve(output),
  icon: path.join(branding, 'icon.ico'),
  win32metadata: { CompanyName: 'SJ Books' },
  appCopyright: 'Copyright SJ Books',
  asar: true,
  overwrite: true,
  prune: false,
  ignore: [/(^|\/)\.DS_Store$/],
});
const exe = path.join(dir, 'SJ Books Preview.exe');
const archive = path.join(dir, 'resources', 'app.asar');
const F = FuseV1Options;
const fuses = {
  [F.RunAsNode]: false,
  [F.EnableNodeOptionsEnvironmentVariable]: false,
  [F.EnableNodeCliInspectArguments]: false,
  [F.EnableEmbeddedAsarIntegrityValidation]: true,
  [F.OnlyLoadAppFromAsar]: true,
};
await flipFuses(exe, { version: FuseVersion.V1, ...fuses });
const flags = await getCurrentFuseWire(exe);
for (const [key, active] of Object.entries(fuses)) {
  assert.equal(flags[key], active ? FuseState.ENABLE : FuseState.DISABLE);
}
const binary = fs.readFileSync(exe);
assert.equal(binary.readUInt16LE(binary.readUInt32LE(0x3c) + 4), 0x8664, 'Expected an x64 PE');
const integrity = JSON.stringify([
  { file: 'resources\\app.asar', alg: 'SHA256', value: sha(getRawHeader(archive).headerString) },
]);
assert(binary.includes(integrity), 'Missing embedded integrity record');
const packed = new Set();
for (const entry of listPackage(archive)) {
  const file = entry.replace(/^\//, '');
  assertAppFile(file);
  packed.add(file);
  const src = path.join(app, file);
  assert(!fs.lstatSync(src).isSymbolicLink());
  if (fs.statSync(src).isFile() && file !== 'package.json') {
    assert.equal(
      sha(extractFile(archive, file)),
      sourceHashes.get(file),
      'Archive differs from source ' + file,
    );
  }
}
for (const file of appFiles) assert(packed.has(file), 'Missing ' + file);
const pkg = JSON.parse(extractFile(archive, 'package.json'));
assert.equal(pkg.version, version);
for (const required of [pkg.main, 'desktop.js', 'preload.js', 'update-public.pem']) {
  assert(extractFile(archive, required).length > 0, 'Missing or empty ' + required);
}
fs.copyFileSync(output + '/nsis-bundle/LICENSE', path.join(dir, 'LICENSE.nsis.txt'));

// Uninstall by manifest only. Directory removal is non-recursive.
const files = [],
  dirs = [];
let size = 0;
for (const rel of fs.readdirSync(dir, { recursive: true })) {
  assert.match(rel, /^[a-zA-Z0-9_+. /-]+$/);
  const stat = fs.statSync(path.join(dir, rel));
  if (stat.isFile()) {
    files.push(rel);
    size += stat.size;
  } else dirs.push(rel);
}
const target = (rel) => '"$INSTDIR\\' + rel.replaceAll('/', '\\') + '"';
fs.writeFileSync(output + '/remove-files.nsh', files.map((rel) => 'Delete ' + target(rel)).join('\n') + '\n');
fs.writeFileSync(
  output + '/remove-dirs.nsh',
  dirs
    .sort()
    .reverse()
    .map((rel) => 'RMDir ' + target(rel))
    .join('\n') + '\n',
);
fs.rmSync(installer, { force: true });
run(output + '/nsis-bundle/makensis', [
  '-V3',
  '-WX',
  '-DVERSION=' + version,
  '-DSIZE_KIB=' + Math.ceil(size / 1024),
  'setup.nsi',
]);

// Extract a fresh copy of the finished payload and compare every packed file.
const verify = output + '/verify';
fs.rmSync(verify, { force: true, recursive: true });
run(output + '/7zz', ['x', '-y', '-o' + verify, installer]);
for (const rel of files) {
  assert.equal(digest(path.join(verify, rel)), digest(path.join(dir, rel)), 'Payload mismatch ' + rel);
}
for (const file of [installer, path.join(verify, 'Uninstall.exe')]) {
  const data = fs.readFileSync(file);
  assert.equal(data.toString('ascii', 0, 2), 'MZ');
  assert.equal(crc32(data.subarray(512, -4)), data.readUInt32LE(data.length - 4), 'NSIS CRC ' + file);
}
console.log('Verified', files.length, 'program files and the uninstaller.');
for (const [file, hash] of sourceHashes) {
  assert.equal(digest(path.join(app, file)), hash, 'Source changed during build. Run again. ' + file);
}
console.log(digest(installer), installer);
