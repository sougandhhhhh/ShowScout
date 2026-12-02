import { useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, IndianRupee, Info, TrendingDown } from 'lucide-react';
import PageHeader from '../components/PageHeader.jsx';
import FilterBar from '../components/FilterBar.jsx';
import DataTable from '../components/DataTable.jsx';
import Pagination from '../components/Pagination.jsx';
import ExportButtons from '../components/ExportButtons.jsx';
import ChartCard from '../components/ChartCard.jsx';
import StatCard from '../components/StatCard.jsx';
import { Badge } from '../components/Badge.jsx';
import { useApi } from '../hooks/useApi.js';
import { useFilters } from '../hooks/useFilters.js';
import { api } from '../services/api.js';
import { formatDate, formatNumber, formatPercent, formatPrice, formatSignedPrice, formatTime } from '../services/format.js';

function CheapestBadge({ cheapest }) {
  if (cheapest === 'equal') return <Badge tone="neutral">Equal</Badge>;
  if (cheapest === 'bms') return <Badge tone="bms">BookMyShow</Badge>;
  if (cheapest === 'district') return <Badge tone="district">District</Badge>;
  return <span className="text-muted-2">—</span>;
}

export default function Prices() {
  const { filters, update, reset, queryParams } = useFilters({ pageSize: '25', page: '1' });
  const [searchParams] = useSearchParams();

  const { data, loading, error, refresh } = useApi(
    (options) => api.prices({ ...queryParams, sort: filters.sort, order: filters.order }, options),
    [searchParams.toString()],
  );

  const summary = data?.summary;
  const cityChart = (data?.byCity || []).slice(0, 10).map((row) => ({
    city: row.city,
    BookMyShow: Number(row.avg_bms || 0),
    District: Number(row.avg_district || 0),
  }));

  const columns = [
    {
      key: 'movie',
      header: 'Movie',
      sortable: true,
      render: (row) => (
        <div>
          <p className="font-medium text-ink-text">{row.movie}</p>
          <p className="mt-0.5 text-[11px] text-muted-2">
            {[row.language, row.format].filter(Boolean).join(' · ') || '—'}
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
          <p>{row.theatre}</p>
          <p className="text-[11px] text-muted-2">{row.city}</p>
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Date',
      sortable: true,
      render: (row) => (
        <span className="whitespace-nowrap">
          {formatDate(row.date)} <span className="text-muted-2">· {formatTime(row.time)}</span>
        </span>
      ),
    },
    { key: 'bmsPrice', header: 'BMS', sortable: true, className: 'text-right', render: (row) => <span className="font-mono">{formatPrice(row.bmsPrice)}</span> },
    {
      key: 'districtPrice',
      header: 'District',
      sortable: true,
      className: 'text-right',
      render: (row) => <span className="font-mono">{formatPrice(row.districtPrice)}</span>,
    },
    {
      key: 'difference',
      header: 'Difference',
      sortable: true,
      className: 'text-right',
      render: (row) => (
        <span className={`font-mono ${row.difference === 0 ? 'text-muted' : row.difference > 0 ? 'text-negative' : 'text-positive'}`}>
          {formatSignedPrice(row.difference)}
        </span>
      ),
    },
    {
      key: 'percent',
      header: '% diff',
      sortable: true,
      className: 'text-right',
      render: (row) => <span className="font-mono text-muted">{formatPercent(row.percentDifference)}</span>,
    },
    { key: 'cheapest', header: 'Cheapest', render: (row) => <CheapestBadge cheapest={row.cheapest} /> },
  ];

  return (
    <>
      <PageHeader
        title="Price comparison"
        description="Equivalent slots only: same movie, theatre, date, time, language and format. Listed prices are indicative — fees and taxes may differ."
        actions={<ExportButtons dataset="prices" params={queryParams} disabled={!data?.items?.length} />}
      />

      <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/5 px-4 py-3 text-[11px] leading-relaxed text-amber-200/90">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{data?.warnings?.[0] || 'Listed prices may not be directly comparable because convenience fees, taxes and seat categories can differ.'}</span>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Comparable slots" value={formatNumber(summary?.pairs ?? 0)} icon={IndianRupee} hint="Slots priced on both platforms" />
        <StatCard label="Avg BMS price" value={formatPrice(summary?.averageBmsPrice)} icon={IndianRupee} accent="bms" hint="Listed price, INR" />
        <StatCard
          label="Avg District price"
          value={formatPrice(summary?.averageDistrictPrice)}
          icon={IndianRupee}
          accent="district"
          hint="Listed price, INR"
        />
        <StatCard
          label="Cheaper platform"
          value={summary ? (summary.cheapestPlatform === 'tie' ? 'Tie' : summary.cheapestPlatform === 'bms' ? 'BookMyShow' : 'District') : '—'}
          icon={TrendingDown}
          accent="positive"
          hint={`Avg gap ${formatPrice(summary?.averageAbsoluteDifference)} · ${formatNumber(summary?.equal ?? 0)} equal`}
        />
      </div>

      <FilterBar filters={filters} update={update} reset={reset} show={{ date: true, language: true }} />

      <div className="grid gap-4 xl:grid-cols-2">
        <ChartCard title="Average listed price by city" subtitle="Same-slot averages in INR" height={280}>
          <BarChart data={cityChart} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid stroke="#1e2a3d" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="city" tickLine={false} axisLine={false} angle={-18} textAnchor="end" height={58} interval={0} />
            <YAxis tickLine={false} axisLine={false} />
            <Tooltip cursor={{ fill: 'rgba(45,212,191,0.06)' }} formatter={(value) => formatPrice(value)} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="BookMyShow" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={26} />
            <Bar dataKey="District" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={26} />
          </BarChart>
        </ChartCard>

        <div className="card overflow-hidden">
          <div className="card-header">
            <div>
              <h2 className="card-title">Movie-wise price gap</h2>
              <p className="card-subtitle mt-0.5">Average listed price per movie across matched slots</p>
            </div>
          </div>
          <div className="table-wrap max-h-[280px] overflow-y-auto scrollbar-thin">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Movie</th>
                  <th className="text-right">Pairs</th>
                  <th className="text-right">BMS</th>
                  <th className="text-right">District</th>
                  <th className="text-right">Gap</th>
                </tr>
              </thead>
              <tbody>
                {(data?.byMovie || []).map((row) => (
                  <tr key={row.movie}>
                    <td className="font-medium">{row.movie}</td>
                    <td className="text-right font-mono">{formatNumber(row.pairs)}</td>
                    <td className="text-right font-mono">{formatPrice(row.avg_bms)}</td>
                    <td className="text-right font-mono">{formatPrice(row.avg_district)}</td>
                    <td className="text-right font-mono text-muted">{formatPrice(row.avg_abs_diff)}</td>
                  </tr>
                ))}
                {!data?.byMovie?.length && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-muted">
                      No matched prices yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card mt-4 overflow-hidden">
        <div className="card-header">
          <div>
            <h2 className="card-title">Equivalent slot prices</h2>
            <p className="card-subtitle mt-0.5">
              {data?.pagination ? `${formatNumber(data.pagination.total)} matched pairs` : 'Loading…'}
            </p>
          </div>
          <span className="flex items-center gap-1.5 text-[11px] text-muted-2">
            <Info className="size-3.5" aria-hidden="true" /> Cheapest column ignores fees and seat categories
          </span>
        </div>
        <DataTable
          columns={columns}
          rows={data?.items || []}
          loading={loading}
          error={error}
          onRetry={refresh}
          sort={filters.sort || 'movie'}
          order={filters.order || 'asc'}
          onSort={(key) =>
            update({
              sort: key,
              order: filters.sort === key && filters.order === 'desc' ? 'asc' : filters.sort === key ? 'desc' : 'asc',
            })
          }
          emptyMessage="No comparable prices for these filters."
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
