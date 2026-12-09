function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function posterTitleLines(title) {
  const words = String(title || 'Film').split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > 18 && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.slice(-4);
}

export function createMoviePosterDataUri(movie) {
  const lines = posterTitleLines(movie?.title);
  const title = lines.map((line, index) =>
    `<text x="48" y="${610 + index * 64}" class="title">${escapeXml(line)}</text>`,
  ).join('');
  const language = escapeXml(movie?.languages?.length > 1 ? 'MULTI LANG' : movie?.language || 'KERALA CINEMA');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#111827"/><stop offset="1" stop-color="#273b56"/></linearGradient><radialGradient id="glow"><stop stop-color="#38bdf8" stop-opacity=".85"/><stop offset="1" stop-color="#38bdf8" stop-opacity="0"/></radialGradient><style>.label{font:600 16px Arial,sans-serif;letter-spacing:4px;fill:#d7e8f7}.title{font:800 46px Arial,sans-serif;fill:#fff}</style></defs><rect width="600" height="900" fill="url(#bg)"/><circle cx="390" cy="340" r="290" fill="url(#glow)"/><circle cx="390" cy="340" r="175" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="2"/><circle cx="390" cy="340" r="120" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="2"/><path d="M0 545 600 215v685H0z" fill="#08111f" fill-opacity=".72"/><text x="48" y="550" class="label">${language}</text>${title}<text x="48" y="844" class="label">SHOWSCOUT CINEMA</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}
