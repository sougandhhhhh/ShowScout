import ExcelJS from 'exceljs';

function escapeCsv(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** CSV with a UTF-8 BOM so Excel opens Malayalam names correctly. */
export function toCsv({ columns, rows }) {
  const header = columns.map((column) => escapeCsv(column.label)).join(',');
  const body = rows.map((row) => columns.map((column) => escapeCsv(row[column.key])).join(','));
  return `\uFEFF${[header, ...body].join('\r\n')}\r\n`;
}

export async function toXlsx({ label, columns, rows }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Kerala Movie Comparison';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(label.slice(0, 30) || 'Export');

  sheet.columns = columns.map((column) => ({
    header: column.label,
    key: column.key,
    width: column.width || 18,
  }));
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  for (const row of rows) sheet.addRow(row);
  sheet.autoFilter = { from: 'A1', to: { row: 1, column: columns.length } };

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export function csvFilename(dataset) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return `kerala-${dataset}-${stamp}.csv`;
}

export default { toCsv, toXlsx, csvFilename };
