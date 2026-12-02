import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { ErrorBlock, LoadingBlock, EmptyBlock } from './States.jsx';

/**
 * Generic sortable table.
 * columns: [{ key, header, sortable, render(row), className, headerClassName }]
 */
export default function DataTable({
  columns,
  rows = [],
  loading = false,
  error = null,
  onRetry,
  emptyMessage = 'No records match the current filters.',
  sort,
  order,
  onSort,
  rowKey = (row, index) => row.id ?? index,
  maxHeight = 'max-h-[62vh]',
  footer,
}) {
  if (error) return <ErrorBlock error={error} onRetry={onRetry} />;
  if (loading) return <LoadingBlock rows={6} />;
  if (!rows.length) return <EmptyBlock message={emptyMessage} />;

  const sortIcon = (column) => {
    if (!column.sortable) return null;
    if (sort !== column.key) return <ArrowUpDown className="size-3 opacity-40" aria-hidden="true" />;
    return order === 'desc' ? <ArrowDown className="size-3" aria-hidden="true" /> : <ArrowUp className="size-3" aria-hidden="true" />;
  };

  const ariaSort = (column) => {
    if (!column.sortable || sort !== column.key) return 'none';
    return order === 'desc' ? 'descending' : 'ascending';
  };

  return (
    <div className={`table-wrap scrollbar-thin overflow-y-auto ${maxHeight}`}>
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                aria-sort={ariaSort(column)}
                className={column.headerClassName || ''}
                style={column.width ? { width: column.width } : undefined}
              >
                {column.sortable ? (
                  <button type="button" className="sort-button" onClick={() => onSort?.(column.key)}>
                    {column.header}
                    {sortIcon(column)}
                  </button>
                ) : (
                  column.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={rowKey(row, index)}>
              {columns.map((column) => (
                <td key={column.key} className={column.className || ''}>
                  {column.render ? column.render(row) : (row[column.key] ?? '—')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {footer ? <div className="border-t border-line-soft px-4 py-3 text-[11px] text-muted">{footer}</div> : null}
    </div>
  );
}
