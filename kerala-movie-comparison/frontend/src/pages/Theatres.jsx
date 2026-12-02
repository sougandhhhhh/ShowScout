import { useSearchParams } from 'react-router-dom';
import { Check, Info, Minus } from 'lucide-react';
import PageHeader from '../components/PageHeader.jsx';
import FilterBar from '../components/FilterBar.jsx';
import DataTable from '../components/DataTable.jsx';
import Pagination from '../components/Pagination.jsx';
import ExportButtons from '../components/ExportButtons.jsx';
import { Badge, StatusBadge } from '../components/Badge.jsx';
import { useApi } from '../hooks/useApi.js';
import { useFilters } from '../hooks/useFilters.js';
import { api } from '../services/api.js';
import { formatDateTime, formatNumber, relativeTime } from '../services/format.js';

const STATUS_OPTIONS = [
  { value: 'matched', label: 'Matched on both' },
  { value: 'bms_only', label: 'BookMyShow only' },
  { value: 'district_only', label: 'District only' },
  { value: 'pending_review', label: 'Needs review' },
];

function AvailabilityCell({ available }) {
  return available ? (
    <span className="inline-flex items-center gap-1 text-positive">
      <Check className="size-3.5" aria-hidden="true" /> Yes
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-muted-2">
      <Minus className="size-3.5" aria-hidden="true" /> No
    </span>
  );
}

function ConfidenceCell({ value, status }) {
  if (status === 'pending_review') {
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="font-mono text-[11px] text-amber-300">{value}%</span>
        <Badge tone="warning">review</Badge>
      </span>
    );
  }
  const tone = value >= 95 ? 'bg-positive' : value >= 80 ? 'bg-amber-400' : 'bg-negative';
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-panel-2">
        <span className={`block h-full ${tone}`} style={{ width: `${Math.min(100, value)}%` }} />
      </span>
      <span className="font-mono text-[11px] text-muted">{value}%</span>
    </span>
  );
}

export default function Theatres() {
  const { filters, update, reset, queryParams } = useFilters({ pageSize: '25', page: '1' });
  const [searchParams] = useSearchParams();

  const { data, loading, error, refresh } = useApi(
    (options) => api.theatres({ ...queryParams, sort: filters.sort, order: filters.order }, options),
    [searchParams.toString()],
  );

  const totals = data?.totals;

  const columns = [
    {
      key: 'name',
      header: 'Theatre',
      sortable: true,
      render: (row) => (
        <div>
          <p className="font-medium text-ink-text">{row.theatre}</p>
          <p className="mt-0.5 text-[11px] text-muted-2">{row.showtimes} showtime observations</p>
        </div>
      ),
    },
    { key: 'city', header: 'City', sortable: true, render: (row) => row.city },
    { key: 'district', header: 'District', sortable: true, render: (row) => <span className="text-muted">{row.district}</span> },
    { key: 'bmsAvailability', header: 'On BMS', render: (row) => <AvailabilityCell available={row.onBms} /> },
    { key: 'districtAvailability', header: 'On District', render: (row) => <AvailabilityCell available={row.onDistrict} /> },
    {
      key: 'confidence',
      header: 'Match confidence',
      sortable: true,
      render: (row) => <ConfidenceCell value={row.confidence} status={row.matchingStatus} />,
    },
    { key: 'matchingStatus', header: 'Matching', render: (row) => <StatusBadge status={row.matchingStatus} /> },
    {
      key: 'lastUpdated',
      header: 'Last updated',
      sortable: true,
      render: (row) => (
        <span className="whitespace-nowrap text-muted" title={row.lastUpdated ? formatDateTime(row.lastUpdated) : ''}>
          {row.lastUpdated ? relativeTime(row.lastUpdated) : '—'}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Theatre comparison"
        description="Same theatre, different names. Matched records merge automatically only above the confidence threshold; everything uncertain stays separate for manual review."
        actions={<ExportButtons dataset="theatres" params={queryParams} disabled={!data?.items?.length} />}
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[
          { label: 'All theatres', value: totals?.total, tone: 'text-ink-text' },
          { label: 'On both', value: totals?.common, tone: 'text-positive' },
          { label: 'BMS only', value: totals?.bmsOnly, tone: 'text-bms' },
          { label: 'District only', value: totals?.districtOnly, tone: 'text-district' },
          { label: 'Needs review', value: totals?.pendingReview, tone: 'text-amber-300' },
        ].map((item) => (
          <div key={item.label} className="card px-4 py-3">
            <p className="stat-label">{item.label}</p>
            <p className={`mt-1 font-mono text-lg font-semibold ${item.tone}`}>{formatNumber(item.value ?? 0)}</p>
          </div>
        ))}
      </div>

      <FilterBar
        filters={filters}
        update={update}
        reset={reset}
        show={{ status: true, statusKey: 'matchingStatus' }}
        statusOptions={STATUS_OPTIONS}
      />

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h2 className="card-title">Theatre availability</h2>
            <p className="card-subtitle mt-0.5">
              {data?.pagination ? `${formatNumber(data.pagination.total)} theatres match the current filters` : 'Loading…'}
            </p>
          </div>
          <span className="flex items-center gap-1.5 text-[11px] text-muted-2">
            <Info className="size-3.5" aria-hidden="true" /> Confidence reflects the weakest platform alias
          </span>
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
          emptyMessage="No theatres match these filters."
        />
        <Pagination
          pagination={data?.pagination}
          onPage={(page) => update({ page }, { resetPage: false })}
          onPageSize={(pageSize) => update({ pageSize, page: 1 })}
        />
      </div>

      <p className="mt-3 flex items-start gap-2 text-[11px] leading-relaxed text-muted-2">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        A theatre is counted as available on a platform when that platform's listing has been mapped to it. Pending fuzzy matches are
        shown separately and can be confirmed on the Settings page.
      </p>
    </>
  );
}
