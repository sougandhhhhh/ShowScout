import { Download, FileSpreadsheet } from 'lucide-react';
import { exportUrl } from '../services/api.js';

export default function ExportButtons({ dataset, params = {}, disabled = false }) {
  if (disabled) {
    return (
      <span className="flex items-center gap-2">
        <span className="btn opacity-50">
          <Download className="size-3.5" aria-hidden="true" /> CSV
        </span>
        <span className="btn opacity-50">
          <FileSpreadsheet className="size-3.5" aria-hidden="true" /> Excel
        </span>
      </span>
    );
  }

  return (
    <span className="flex items-center gap-2">
      <a className="btn" href={exportUrl(dataset, 'csv', params)}>
        <Download className="size-3.5" aria-hidden="true" /> CSV
      </a>
      <a className="btn" href={exportUrl(dataset, 'xlsx', params)}>
        <FileSpreadsheet className="size-3.5" aria-hidden="true" /> Excel
      </a>
    </span>
  );
}
