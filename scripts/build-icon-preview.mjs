// Builds assets/icons/preview.html with every icon inlined, so the grid renders
// from a single file (file://, the Freebuff preview tab, or any static host).
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const dir = path.resolve('assets/icons');
const files = (await readdir(dir)).filter((file) => file.endsWith('.svg') && !file.endsWith('-active.svg')).sort();
const label = (slug) => slug.replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
const read = async (file) => {
  const svg = (await readFile(path.join(dir, file), 'utf8')).trim();
  if (!svg.startsWith('<svg')) throw new Error(`${file}: unexpected contents`);
  return svg;
};

const tile = (svg, name, state, surface) =>
  `<div class="tile ${surface}">${svg}<span>${state} · ${surface}</span></div>`;

const cards = [];
for (const file of files) {
  const slug = file.replace(/\.svg$/, '');
  const base = await read(file);
  const active = await read(`${slug}-active.svg`);
  const name = label(slug);
  cards.push(`<figure class="card">
  <figcaption>${name}</figcaption>
  <div class="states">${tile(base, name, 'inactive', 'light')}${tile(active, name, 'active', 'light')}</div>
  <div class="states">${tile(base, name, 'inactive', 'dark')}${tile(active, name, 'active', 'dark')}</div>
</figure>`);
}

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ShowScout district icons — preview</title>
<style>
  body { margin: 0; padding: 32px; font: 14px/1.5 ui-sans-serif, system-ui, "Segoe UI", sans-serif; background: #0d0d0f; color: #e9e9ee; }
  header { max-width: 1180px; margin: 0 auto 24px; }
  h1 { margin: 0 0 4px; font-size: 20px; letter-spacing: -0.01em; }
  header p { margin: 0; color: #9ba0ab; font-size: 13px; }
  .grid { max-width: 1180px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(232px, 1fr)); gap: 16px; }
  .card { margin: 0; border: 1px solid #26262c; border-radius: 12px; background: #141418; padding: 12px; }
  .card figcaption { font-size: 12px; font-weight: 600; letter-spacing: 0.02em; margin-bottom: 10px; color: #cfd3dc; }
  .states { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 8px; }
  .states:last-child { margin-bottom: 0; }
  .tile { display: flex; flex-direction: column; align-items: center; gap: 6px; border-radius: 8px; padding: 10px 6px 6px; }
  .tile span { font-size: 10px; letter-spacing: 0.06em; text-transform: uppercase; opacity: 0.65; }
  .tile.light { background: #f4f5f7; color: #474b54; }
  .tile.dark { background: #101012; color: #cfd3dc; }
  .tile svg { width: 48px; height: 48px; display: block; }
</style>
</head>
<body>
<header>
  <h1>ShowScout district icons</h1>
  <p>64×64 viewBox · 2px stroke #474B54 · rounded caps and joins · active fill #2CE6C5 · ${files.length} districts, inactive and active on light and dark surfaces</p>
</header>
<main class="grid">
${cards.join('\n')}
</main>
</body>
</html>
`;

await writeFile(path.join(dir, 'preview.html'), html);
console.log(`Wrote assets/icons/preview.html (${files.length} icons, ${(html.length / 1024).toFixed(1)} KB)`);
