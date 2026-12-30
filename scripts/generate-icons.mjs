import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const MARK_RED_GROUP = `
  <rect x="186" y="262" width="104" height="500" rx="24" fill="url(#kv-red-grad)" />
  <circle cx="512" cy="512" r="176" fill="none" stroke="url(#kv-red-grad)" stroke-width="76" />
  <path d="M 476 446 Q 476 430 490 438 L 588 498 Q 602 507 602 512 Q 602 517 588 526 L 490 586 Q 476 594 476 578 Z" fill="#FFFFFF" />
  <rect x="734" y="262" width="104" height="500" rx="24" fill="url(#kv-red-grad)" />
`;

const DEFS = `
  <defs>
    <radialGradient id="kv-bg-vignette" cx="50%" cy="48%" r="60%">
      <stop offset="0%" stop-color="#141414" />
      <stop offset="100%" stop-color="#0B0B0F" />
    </radialGradient>
    <linearGradient id="kv-red-grad" x1="20%" y1="15%" x2="80%" y2="88%">
      <stop offset="0%" stop-color="#E50914" />
      <stop offset="100%" stop-color="#B20710" />
    </linearGradient>
    <clipPath id="kv-win-clip">
      <rect x="0" y="0" width="1024" height="1024" rx="225" ry="225" />
    </clipPath>
    <clipPath id="kv-round-clip">
      <circle cx="512" cy="512" r="512" />
    </clipPath>
  </defs>
`;

const SVG_SQUARE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  ${DEFS}
  <rect width="1024" height="1024" fill="url(#kv-bg-vignette)" />
  ${MARK_RED_GROUP}
</svg>`;

const SVG_ROUNDED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  ${DEFS}
  <g clip-path="url(#kv-win-clip)">
    <rect width="1024" height="1024" fill="url(#kv-bg-vignette)" />
    ${MARK_RED_GROUP}
  </g>
</svg>`;

const SVG_CIRCLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  ${DEFS}
  <g clip-path="url(#kv-round-clip)">
    <rect width="1024" height="1024" fill="url(#kv-bg-vignette)" />
    ${MARK_RED_GROUP}
  </g>
</svg>`;

const SVG_FOREGROUND = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  ${DEFS}
  ${MARK_RED_GROUP}
</svg>`;

function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;

  for (const { size, buffer } of entries) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(buffer.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += buffer.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.buffer)]);
}

async function renderPng(svgText, size) {
  return sharp(Buffer.from(svgText), { density: 300 })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

function writeOut(relPath, content) {
  const full = join(ROOT, relPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoEntries = [];
for (const size of icoSizes) {
  icoEntries.push({ size, buffer: await renderPng(SVG_ROUNDED, size) });
}
const icoBuffer = encodeIco(icoEntries);

writeOut('build/icon.ico', icoBuffer);
writeOut('build/icon.png', await renderPng(SVG_ROUNDED, 512));

writeOut('public/icon.svg', SVG_ROUNDED);
writeOut('public/favicon.ico', icoBuffer);
writeOut('public/apple-touch-icon.png', await renderPng(SVG_SQUARE, 180));
writeOut('public/icon-192.png', await renderPng(SVG_ROUNDED, 192));
writeOut('public/icon-512.png', await renderPng(SVG_ROUNDED, 512));

const androidMipmaps = [
  { dir: 'mipmap-mdpi', launcher: 48, foreground: 108 },
  { dir: 'mipmap-hdpi', launcher: 72, foreground: 162 },
  { dir: 'mipmap-xhdpi', launcher: 96, foreground: 216 },
  { dir: 'mipmap-xxhdpi', launcher: 144, foreground: 324 },
  { dir: 'mipmap-xxxhdpi', launcher: 192, foreground: 432 }
];

for (const { dir, launcher, foreground } of androidMipmaps) {
  const base = `android/app/src/main/res/${dir}`;
  writeOut(`${base}/ic_launcher.png`, await renderPng(SVG_ROUNDED, launcher));
  writeOut(`${base}/ic_launcher_round.png`, await renderPng(SVG_CIRCLE, launcher));
  writeOut(`${base}/ic_launcher_foreground.png`, await renderPng(SVG_FOREGROUND, foreground));
}

console.log('Generated 101 icons for Web, Windows PC, and Android.');
