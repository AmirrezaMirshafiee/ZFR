// The hand-drawn vector is also the favicon. Export lossless assets for print and app launchers.
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const root = new URL('../apps/web/', import.meta.url);
const svg = await readFile(new URL('src/app/icon.svg', root), 'utf8');
const inverse = svg.replace(/fill="#(000|fff)"/g, (_, color) =>
  color === '000' ? 'fill="#fff"' : 'fill="#000"',
);
async function write(source, path, size, opaque = false) {
  const logo = sharp(Buffer.from(source), { density: 576 }).resize(size, size);
  if (opaque) logo.flatten({ background: '#000' });
  await writeFile(new URL(path, root), await logo.png({ compressionLevel: 9 }).toBuffer());
}
await write(svg, 'public/images/logo-black.png', 2048);
await write(inverse, 'public/images/logo-white.png', 2048);
for (const size of [192, 512]) await write(svg, 'public/pwa-' + size + '.png', size);
await write(svg, 'src/app/apple-icon.png', 180, true);
// Keep the monogram within the centered 80% safe circle.
await write(svg.replace('70 16 330 330', '55 1 360 360'), 'public/pwa-maskable.png', 512, true);
