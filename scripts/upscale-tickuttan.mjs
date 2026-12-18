// Upscales the Tickuttan mascot poses to a 4K master and a crisp 1024px copy.
// Source: public/tickuttan/<mood>.webp (1024px, alpha). Output:
//   public/tickuttan/<mood>-4k.webp  (4096 x 4096)
//   public/tickuttan/<mood>.webp     (1024 x 1024, sharpened)
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const MOODS = ['greeting', 'thinking', 'searching', 'success', 'sad', 'sleepy'];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'public', 'tickuttan');

const MASTER = 4096;
const SMALL = 1024;

for (const mood of MOODS) {
  const src = path.join(dir, `${mood}.webp`);
  const masterPath = path.join(dir, `${mood}-4k.webp`);
  const smallPath = path.join(dir, `${mood}.webp`);

  const master = sharp(src)
    .resize(MASTER, MASTER, { kernel: 'lanczos3', fit: 'fill' })
    .sharpen({ sigma: 1.4, m1: 1.2, m2: 1.6 });

  const masterBuffer = await master
    .clone()
    .webp({ quality: 84, alphaQuality: 100, effort: 4 })
    .toBuffer();
  await sharp(masterBuffer).toFile(masterPath);

  await sharp(masterBuffer)
    .resize(SMALL, SMALL, { kernel: 'lanczos3', fit: 'fill' })
    .sharpen({ sigma: 0.7, m1: 1, m2: 1.2 })
    .webp({ quality: 92, alphaQuality: 100, effort: 4 })
    .toFile(smallPath);

  console.log(`upscaled ${mood}: 4K master + 1024 copy`);
}
