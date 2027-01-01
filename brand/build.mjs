import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';
fs.mkdirSync('brand/SJ.iconset', { recursive: true });
const icon = sharp('brand/mark.svg');
await icon.png().toFile('brand/icon.png');
for (let s of [16, 32, 128, 256, 512])
  for (const factor of [1, 2]) {
    await icon
      .clone()
      .resize(s * factor)
      .png()
      .toFile('brand/SJ.iconset/icon_' + s + 'x' + s + (factor === 2 ? '@2x' : '') + '.png');
  }
execFileSync('iconutil', ['--convert', 'icns', 'brand/SJ.iconset', '--output', 'brand/icon.icns']);
fs.writeFileSync(
  'brand/icon.ico',
  await pngToIco(['16', '32', '128', '256'].map((s) => 'brand/SJ.iconset/icon_' + s + 'x' + s + '.png')),
);
fs.copyFileSync('brand/mark.svg', 'app/mark.svg');
