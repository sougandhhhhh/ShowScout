import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink, Info } from 'lucide-react';
import PageHeader from '../components/PageHeader.jsx';
import FilterBar from '../components/FilterBar.jsx';
import DataTable from '../components/DataTable.jsx';
import Pagination from '../components/Pagination.jsx';
import ExportButtons from '../components/ExportButtons.jsx';
import { Badge, StatusBadge } from '../components/Badge.jsx';
import { useApi } from '../hooks/useApi.js';
import { useFilters } from '../hooks/useFilters.js';
import { api } from '../services/api.js';
import { formatDate, formatDateTime, formatNumber, formatPrice, formatSignedPrice, formatTime } from '../services/format.js';

const STATUS_OPTIONS = [
  { value: 'both', label: 'Identical showtime' },
  { value: 'bms_only', label: 'BookMyShow only' },
  { value: 'district_only', label: 'District only' },
];

function PriceCell({ entry }) {
  if (!entry) return <span className="text-muted-2">—</span>;
  return (
    <div>
      <p className="font-mono text-ink-text">{formatPrice(entry.price)}</p>
      <p className="flex items-center gap-1 text-[10px] text-muted-2">
        <span>{entry.seats || 'Seat data n/a'}</span>
        {entry.bookingUrl && (
          <a
            href={entry.bookingUrl}
            target="_blank"
            rel="noreferrer nofollow"
            className="inline-flex items-center text-brand hover:underline"
            title="Open the captured booking URL in a new tab"
          >
            <ExternalLink className="size-2.5" aria-hidden="true" />
          </a>
        )}
      </p>
    </div>
  );
}

export default function Showtimes() {
  const [view, setView] = useState('paired');
  const { filters, update, reset, queryParams } = useFilters({ pageSize: '25', page: '1' });
  const [searchParams] = useSearchParams();
  const filterKey = searchParams.toString();

  const compared = useApi(
    (options) => api.showtimes({ ...queryParams, sort: filters.sort, order: filters.order }, options),
    [filterKey],
  );
  const raw = useApi(
    (options) => api.rawShowtimes({ ...queryParams, sort: filters.sort, order: filters.order }, options),
    [filterKey],
    { enabled: view === 'raw' },
  );

  const active = view === 'paired' ? compared : raw;

  const pairedColumns = [
    {
      key: 'movie',
      header: 'Movie',
      sortable: true,
      render: (row) => (
        <div>
          <p className="font-medium text-ink-text">{row.movie}</p>
          <p className="mt-0.5 text-[11px] text-muted-2">
            {[row.language, row.format].filter(Boolean).join(' · ') || 'Language/format unknown'}
          </p>
        </div>
      ),
    },
    {
      key: 'theatre',
      header: 'Theatre',
      sortable: true,
      render: (row) => (
        <div>
          <p className="text-ink-text">{row.theatre}</p>
          <p className="text-[11px] text-muted-2">{row.city}</p>
        </div>
      ),
    },
    { key: 'date', header: 'Date', sortable: true, render: (row) => <span className="whitespace-nowrap">{formatDate(row.date)}</span> },
    { key: 'time', header: 'Showtime', sortable: true, render: (row) => <span className="font-mono">{formatTime(row.time)}</span> },
    { key: 'bms', header: 'BookMyShow', render: (row) => <PriceCell entry={row.bms} /> },
    { key: 'district', header: 'District', render: (row) => <PriceCell entry={row.district} /> },
    {
      key: 'difference',
      header: 'Price diff',
      render: (row) =>
        row.priceDiff === null ? (
          <span className="text-muted-2">—</span>
        ) : (
          <span className={row.priceDiff === 0 ? 'text-muted' : row.priceDiff > 0 ? 'text-negative' : 'text-positive'}>
            <span className="font-mono">{formatSignedPrice(row.priceDiff)}</span>
            {row.priceDiffPercent !== null && <span className="ml-1 text-[10px]">({row.priceDiffPercent.toFixed(1)}%)</span>}
          </span>
        ),
    },
    { key: 'status', header: 'Availability', sortable: true, render: (row) => <StatusBadge status={row.status} /> },
  ];

  const rawColumns = [
    {
      key: 'movie',
      header: 'Movie',
      sortable: true,
      render: (row) => (
        <div>
          <p className="font-medium text-ink-text">{row.movie}</p>
          <p className="mt-0.5 text-[11px] text-muted-2">{[row.language, row.format].filter(Boolean).join(' · ') || '—'}</p>
        </div>
      ),
    },
    {
      key: 'theatre',
      header: 'Theatre',
      sortable: true,
      render: (row) => (
        <div>
          <p>{row.theatre}</p>
          <p className="text-[11px] text-muted-2">
            {row.city} · {row.district}
          </p>
        </div>
      ),
    },
    { key: 'date', header: 'Date', sortable: true, render: (row) => formatDate(row.date) },
    { key: 'time', header: 'Time', sortable: true, render: (row) => <span className="font-mono">{formatTime(row.time)}</span> },
    {
      key: 'platform',
      header: 'Platform',
      render: (row) => <Badge tone={row.platform === 'bms' ? 'bms' : 'district'}>{row.platform === 'bms' ? 'BookMyShow' : 'District'}</Badge>,
    },
    { key: 'price', header: 'Price', sortable: true, className: 'text-right', render: (row) => <span className="font-mono">{formatPrice(row.price)}</span> },
    { key: 'seatAvailability', header: 'Seats', render: (row) => <span className="text-muted">{row.seatAvailability || '—'}</span> },
    {
      key: 'lastSeenAt',
      header: 'Collected',
      sortable: true,
      render: (row) => <span className="whitespace-nowrap text-[11px] text-muted-2">{formatDateTime(row.lastSeenAt)}</span>,
    },
  ];

  const counts = compared.data?.counts;

  return (
    <>
      <PageHeader
        title="Showtime comparison"
        description="Rows pair only when movie, theatre, date, time, language and format all match. Different formats or languages are never treated as equivalent."
        actions={
          <ExportButtons
            dataset={view === 'paired' ? 'showtime-comparison' : 'showtimes'}
            params={queryParams}
            disabled={!active.data?.items?.length}
          />
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" className={`btn ${view === 'paired' ? 'btn-primary' : ''}`} onClick={() => setView('paired')}>
          Paired comparison
        </button>
        <button type="button" className={`btn ${view === 'raw' ? 'btn-primary' : ''}`} onClick={() => setView('raw')}>
          All captured showtimes
        </button>
        {counts && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Badge tone="success">{formatNumber(counts.both)} identical</Badge>
            <Badge tone="bms">{formatNumber(counts.bmsOnly)} BMS only</Badge>
            <Badge tone="district">{formatNumber(counts.districtOnly)} District only</Badge>
          </div>
        )}
      </div>

      <FilterBar filters={filters} update={update} reset={reset} show={{ status: true, date: true, language: true }} statusOptions={STATUS_OPTIONS}>
        <label className="block">
          <span className="label">Movie</span>
          <input
            type="text"
            className="input"
            placeholder="Filter by movie"
            defaultValue={filters.movie || ''}
            onBlur={(event) => update({ movie: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter') update({ movie: event.target.value });
            }}
          />
        </label>
        <label className="block">
          <span className="label">Theatre</span>
          <input
            type="text"
            className="input"
            placeholder="Filter by theatre"
            defaultValue={filters.theatre || ''}
            onBlur={(event) => update({ theatre: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter') update({ theatre: event.target.value });
            }}
          />
        </label>
      </FilterBar>

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h2 className="card-title">{view === 'paired' ? 'Matched showtime slots' : 'Raw platform showtimes'}</h2>
            <p className="card-subtitle mt-0.5">
              {view === 'paired'
                ? 'One row per equivalent slot. A missing side means that platform does not list the slot.'
                : 'Every showtime captured from each platform in the latest collection.'}
            </p>
          </div>
          <span className="flex items-center gap-1.5 text-[11px] text-muted-2">
            <Info className="size-3.5" aria-hidden="true" /> Times in Asia/Kolkata
          </span>
        </div>

        {view === 'paired' ? (
          <DataTable
            columns={pairedColumns}
            rows={compared.data?.items || []}
            loading={compared.loading}
            error={compared.error}
            onRetry={compared.refresh}
            sort={filters.sort || 'date'}
            order={filters.order || 'asc'}
            onSort={(key) =>
              update({
                sort: key,
                order: filters.sort === key && filters.order === 'desc' ? 'asc' : filters.sort === key ? 'desc' : 'asc',
              })
            }
            emptyMessage="No showtime pairs match these filters."
          />
        ) : (
          <DataTable
            columns={rawColumns}
            rows={raw.data?.items || []}
            loading={raw.loading}
            error={raw.error}
            onRetry={raw.refresh}
            sort={filters.sort || 'date'}
            order={filters.order || 'asc'}
            onSort={(key) =>
              update({
                sort: key,
                order: filters.sort === key && filters.order === 'desc' ? 'asc' : filters.sort === key ? 'desc' : 'asc',
              })
            }
            emptyMessage="No showtimes match these filters."
          />
        )}

        <Pagination
          pagination={active.data?.pagination}
          onPage={(page) => update({ page }, { resetPage: false })}
          onPageSize={(pageSize) => update({ pageSize, page: 1 })}
        />
      </div>

      <p className="mt-3 text-[11px] leading-relaxed text-muted-2">
        Booking links point to the authorized platform URL captured in the feed. In DEMO mode these URLs use the reserved
        <span className="font-mono"> .invalid</span> domain and are not live booking pages.
      </p>
    </>
  );
}
