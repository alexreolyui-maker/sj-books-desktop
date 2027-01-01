import { createRequire } from 'node:module';
import { packager } from '@electron/packager';
import { execFileSync as run } from 'node:child_process';
import { copyFileSync, readFileSync, rmSync } from 'node:fs';
import { flipFuses, FuseVersion, FuseV1Options as F } from '@electron/fuses';
import sharp from 'sharp';
// Ensure npm has fetched Electron's platform-specific license bundle.
createRequire(import.meta.url)('electron');
const version = JSON.parse(readFileSync('app/package.json', 'utf8')).version;
const [dist] = await packager({
  dir: 'app',
  out: 'build',
  name: 'SJ Books Preview',
  appBundleId: 'com.sjbooks.desktop.preview',
  appCategoryType: 'public.app-category.finance',
  arch: 'universal',
  platform: 'darwin',
  electronVersion: '45.8.3',
  overwrite: true,
  prune: false,
  icon: 'brand/icon.icns',
  asar: true,
  asarIntegrityDigest: false,
  osxSign: false,
});
const app = dist + '/SJ Books Preview.app';
copyFileSync(
  'node_modules/electron/dist/LICENSES.chromium.html',
  app + '/Contents/Resources/LICENSES.chromium.html',
);
await flipFuses(app, {
  version: FuseVersion.V1,
  [F.RunAsNode]: false,
  [F.EnableNodeOptionsEnvironmentVariable]: false,
  [F.EnableNodeCliInspectArguments]: false,
  [F.OnlyLoadAppFromAsar]: true,
  [F.EnableEmbeddedAsarIntegrityValidation]: true,
});
run('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
run('codesign', ['--verify', '--strict', '--deep', '--verbose=1', app], { stdio: 'inherit' });
run('lipo', ['-archs', app + '/Contents/MacOS/SJ Books Preview'], { stdio: 'inherit' });
const svg =
  '<svg width="620" height="385" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="base" x1=".2" x2=".9" y2="1"><stop stop-color="#fafaff"/><stop offset="1" stop-color="#ebe7ff"/></linearGradient></defs><rect width="620" height="385" fill="url(#base)"/><g font-family="Helvetica Neue,Helvetica,sans-serif" text-anchor="middle"><text x="310" y="62" font-weight="bold" font-size="27" fill="#292344">Install SJ Books Preview</text><text x="310" y="94" font-size="15" fill="#575473">Drag SJ Books Preview to the Applications folder.</text><text x="310" y="341" font-size="13" fill="#726997">Try the preview with sample data only.</text></g><path d="M270 200H350M330 180L350 200L330 220" stroke="#7755da" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
await sharp(Buffer.from(svg)).png().toFile('build/setup.png');
const dmg = 'build/SJ-Books-' + version + '-Mac-Universal.dmg';
rmSync(dmg, { force: true });
run('uv', ['run', '--with', 'dmgbuild==2.0.0', 'dmgbuild', '-s', 'dmg-settings.py', 'SJ Books Preview', dmg], {
  stdio: 'inherit',
});
run('hdiutil', ['verify', dmg], { stdio: 'inherit' });
