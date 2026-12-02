/**
 * Small RFC 4180 CSV reader used by the manual import path.
 *
 * Handles a UTF-8 BOM, CRLF/LF line endings and quoted fields with embedded
 * commas, quotes ("") and newlines. Returns objects keyed by the header row.
 */
export function parseCsv(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];

    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      continue;
    }
    if (char === ',') {
      row.push(field);
      field = '';
      continue;
    }
    if (char === '\r') continue;
    if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      continue;
    }
    field += char;
  }

  if (inQuotes) throw new Error('CSV contains an unterminated quoted field');
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }

  const nonEmpty = rows.filter((entry) => entry.some((cell) => String(cell).trim() !== ''));
  if (!nonEmpty.length) return { headers: [], rows: [] };

  const headers = nonEmpty[0].map((cell) => String(cell).trim());
  const records = nonEmpty.slice(1).map((cells) => {
    const record = {};
    headers.forEach((header, index) => {
      record[header] = cells[index] === undefined ? '' : String(cells[index]).trim();
    });
    return record;
  });

  return { headers, rows: records };
}

/** Resolves a column by any of its accepted names, case-insensitively. */
export function pickField(record, names) {
  const keys = Object.keys(record);
  for (const name of names) {
    const key = keys.find((candidate) => candidate.toLowerCase().replace(/[\s_-]+/g, '') === name.toLowerCase().replace(/[\s_-]+/g, ''));
    if (key !== undefined && String(record[key]).trim() !== '') return String(record[key]).trim();
  }
  return '';
}

export default parseCsv;
