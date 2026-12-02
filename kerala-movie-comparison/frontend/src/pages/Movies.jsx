import { useSearchParams } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import PageHeader from '../components/PageHeader.jsx';
import FilterBar from '../components/FilterBar.jsx';
import DataTable from '../components/DataTable.jsx';
import Pagination from '../components/Pagination.jsx';
import ExportButtons from '../components/ExportButtons.jsx';
import { PlatformBadges, StatusBadge, Badge } from '../components/Badge.jsx';
import { useApi } from '../hooks/useApi.js';
import { useFilters } from '../hooks/useFilters.js';
import { api } from '../services/api.js';
import { formatNumber, formatPrice } from '../services/format.js';

const STATUS_OPTIONS = [
  { value: 'both', label: 'On both platforms' },
  { value: 'bms_only', label: 'BookMyShow only' },
  { value: 'district_only', label: 'District only' },
];

export default function Movies() {
  const { filters, update, reset, queryParams } = useFilters({ pageSize: '25', page: '1' });
  const [searchParams] = useSearchParams();

  const { data, loading, error, refresh } = useApi(
    (options) => api.movies({ ...queryParams, sort: filters.sort, order: filters.order }, options),
    [searchParams.toString()],
  );

  const columns = [
    {
      key: 'name',
      header: 'Movie',
      sortable: true,
      render: (row) => (
        <div>
          <p className="font-medium text-ink-text">{row.movie}</p>
          <p className="mt-0.5 text-[11px] text-muted-2">{row.language || 'Language unknown'}</p>
        </div>
      ),
    },
    {
      key: 'language',
      header: 'Language',
      sortable: true,
      render: (row) => <span className="text-muted">{row.language || '—'}</span>,
    },
    { key: 'platforms', header: 'Available on', render: (row) => <PlatformBadges platforms={row.platforms} /> },
    {
      key: 'theatres',
      header: 'Theatres',
      sortable: true,
      className: 'text-right',
      render: (row) => (
        <div className="text-right">
          <p className="font-mono text-ink-text">{formatNumber(row.theatres)}</p>
          <p className="text-[10px] text-muted-2">
            BMS {row.bmsTheatres} · Districts {row.districtTheatres}
          </p>
        </div>
      ),
    },
    {
      key: 'showtimes',
      header: 'Showtimes',
      sortable: true,
      className: 'text-right',
      render: (row) => (
        <div className="text-right">
          <p className="font-mono text-ink-text">{formatNumber(row.showtimes)}</p>
          <p className="text-[10px] text-muted-2">
            BMS {row.bmsShowtimes} · District {row.districtShowtimes}
          </p>
        </div>
      ),
    },
    {
      key: 'cities',
      header: 'Cities',
      render: (row) =>
        row.cities.length ? (
          <span className="flex max-w-[22rem] flex-wrap items-center gap-1">
            {row.cities.slice(0, 4).map((city) => (
              <Badge key={city} tone="neutral">
                <MapPin className="size-2.5" aria-hidden="true" /> {city}
              </Badge>
            ))}
            {row.cities.length > 4 && <span className="text-[11px] text-muted">+{row.cities.length - 4} more</span>}
          </span>
        ) : (
          <span className="text-muted-2">—</span>
        ),
    },
    {
      key: 'price',
      header: 'Price range',
      sortable: true,
      render: (row) =>
        row.minPrice === null ? (
          <span className="text-muted-2">—</span>
        ) : (
          <span className="font-mono text-[11px] text-muted">
            {formatPrice(row.minPrice)} – {formatPrice(row.maxPrice)}
          </span>
        ),
    },
    { key: 'status', header: 'Availability', render: (row) => <StatusBadge status={row.status} /> },
  ];

  return (
    <>
      <PageHeader
        title="Movie comparison"
        description="Movies tracked across Kerala, with the theatre and showtime footprint on each platform. Same title in a different language is treated as a different movie."
        actions={<ExportButtons dataset="movies" params={queryParams} disabled={!data?.items?.length} />}
      />

      <FilterBar filters={filters} update={update} reset={reset} show={{ status: true, language: true }} statusOptions={STATUS_OPTIONS} />

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h2 className="card-title">Movies</h2>
            <p className="card-subtitle mt-0.5">
              {data?.pagination ? `${formatNumber(data.pagination.total)} movies · ${data.totals?.common ?? 0} on both platforms` : 'Loading…'}
            </p>
          </div>
          <div className="flex gap-2 text-[11px]">
            <Badge tone="bms">{data?.totals?.bmsOnly ?? 0} BMS only</Badge>
            <Badge tone="district">{data?.totals?.districtOnly ?? 0} District only</Badge>
          </div>
        </div>
        <DataTable
          columns={columns}
          rows={data?.items || []}
          loading={loading}
          error={error}
          onRetry={refresh}
          sort={filters.sort || 'name'}
          order={filters.order || 'asc'}
          onSort={(key) =>
            update({
              sort: key,
              order: filters.sort === key && filters.order === 'desc' ? 'asc' : filters.sort === key ? 'desc' : 'asc',
            })
          }
          emptyMessage="No movies match these filters."
        />
        <Pagination
          pagination={data?.pagination}
          onPage={(page) => update({ page }, { resetPage: false })}
          onPageSize={(pageSize) => update({ pageSize, page: 1 })}
        />
      </div>
    </>
  );
}
