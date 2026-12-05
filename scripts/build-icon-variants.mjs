// Generates the active/selected variant of every icon in assets/icons/.
// Base icons keep a transparent "fill" layer; the active copy bakes in #2CE6C5.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const dir = path.resolve('assets/icons');
const files = (await readdir(dir)).filter((file) => file.endsWith('.svg') && !file.endsWith('-active.svg'));

for (const file of files) {
  const svg = await readFile(path.join(dir, file), 'utf8');
  if (!svg.includes('class="fill"')) throw new Error(`${file}: no class="fill" layer found`);
  const active = svg
    .replace('<style>.fill{fill:transparent}</style>\n', '')
    .replaceAll('class="fill"', 'fill="#2CE6C5"');
  await writeFile(path.join(dir, file.replace(/\.svg$/, '-active.svg')), active);
}

console.log(`Wrote ${files.length} active variants to assets/icons/`);
