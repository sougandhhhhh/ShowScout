import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Building2,
  CalendarClock,
  Clock3,
  Film,
  GitCompareArrows,
  RefreshCw,
  Tags,
  Timer,
} from 'lucide-react';
import PageHeader from '../components/PageHeader.jsx';
import StatCard from '../components/StatCard.jsx';
import ChartCard from '../components/ChartCard.jsx';
import { StatusBadge, Badge } from '../components/Badge.jsx';
import { ErrorBlock, LoadingBlock } from '../components/States.jsx';
import { useApi } from '../hooks/useApi.js';
import { api } from '../services/api.js';
import { formatDateTime, formatNumber, relativeTime } from '../services/format.js';

const CHART_COLORS = ['#2dd4bf', '#f43f5e', '#f59e0b', '#8b5cf6', '#38bdf8'];

export default function Overview() {
  const { data, loading, error, refresh } = useApi((options) => api.summary(options), []);

  if (error) {
    return (
      <>
        <PageHeader title="Overview" description="Kerala-wide comparison of movie listings and showtimes." />
        <div className="card">
          <ErrorBlock error={error} onRetry={refresh} />
        </div>
      </>
    );
  }

  if (loading || !data) {
    return (
      <>
        <PageHeader title="Overview" description="Loading the latest collection snapshot…" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="stat-card">
              <div className="skeleton h-3 w-24" />
              <div className="skeleton mt-3 h-7 w-16" />
              <div className="skeleton mt-4 h-3 w-32" />
            </div>
          ))}
        </div>
        <div className="mt-4 grid gap-4 xl:grid-cols-2">
          <div className="card h-72">
            <LoadingBlock rows={5} />
          </div>
          <div className="card h-72">
            <LoadingBlock rows={5} />
          </div>
        </div>
      </>
    );
  }

  const { totals, theatres, movies, showtimes, lastUpdates, scheduler, charts, recentRuns, pendingAliases } = data;
  const lastSuccess = Object.values(lastUpdates || {})
    .map((entry) => entry.lastSuccess)
    .filter(Boolean)
    .sort()
    .pop();

  const cityData = (charts.cityListings || []).slice(0, 8).map((row) => ({
    city: row.city,
    BookMyShow: row.bms,
    District: row.district,
  }));

  const languageData = (charts.languages || []).map((row) => ({ name: row.language, value: row.movies }));
  const coverageData = (charts.platformCoverage || []).map((row) => ({
    platform: row.platform,
    Theatres: row.theatres,
    Movies: row.movies,
  }));

  return (
    <>
      <PageHeader
        title="Overview"
        description="Coverage, coverage gaps and freshness for both platforms across all 14 Kerala districts."
        meta={<Badge tone={data.dataMode === 'demo' ? 'warning' : 'success'}>{data.dataMode === 'demo' ? 'DEMO DATA' : 'LIVE'}</Badge>}
        actions={
          <button type="button" className="btn" onClick={refresh}>
            <RefreshCw className="size-3.5" aria-hidden="true" /> Refresh
          </button>
        }
      />

      <div className="mb-4 rounded-xl border border-amber-400/25 bg-amber-400/5 px-4 py-2.5 text-[11px] leading-relaxed text-amber-200/90">
        {data.dataNotice}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Movies tracked" value={formatNumber(totals.movies)} icon={Film} hint={`${movies.common} on both platforms`} />
        <StatCard
          label="Theatres"
          value={formatNumber(totals.theatres)}
          icon={Building2}
          hint={`${theatres.common} matched · ${theatres.pendingReview} awaiting review`}
        />
        <StatCard
          label="Showtimes (upcoming)"
          value={formatNumber(totals.showtimes)}
          icon={Clock3}
          accent="district"
          hint={`${showtimes.both} identical slots on both platforms`}
        />
        <StatCard
          label="Cities mapped"
          value={formatNumber(totals.cities)}
          icon={Tags}
          accent="muted"
          hint={`${totals.districts} Kerala districts configured`}
        />
        <StatCard label="Common theatres" value={formatNumber(theatres.common)} icon={GitCompareArrows} accent="positive" hint="Listed on BMS and District" />
        <StatCard label="BMS-only theatres" value={formatNumber(theatres.bmsOnly)} icon={GitCompareArrows} accent="bms" hint="Not found on District" />
        <StatCard
          label="District-only theatres"
          value={formatNumber(theatres.districtOnly)}
          icon={GitCompareArrows}
          accent="district"
          hint="Not found on BookMyShow"
        />
        <StatCard
          label="Last successful update"
          value={lastSuccess ? relativeTime(lastSuccess) : 'never'}
          icon={Timer}
          accent="muted"
          hint={lastSuccess ? formatDateTime(lastSuccess) : 'Run a manual collection'}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <ChartCard
          title="Platform coverage"
          subtitle="Theatres and movies listed per platform (upcoming shows)"
          height={260}
        >
          <BarChart data={coverageData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid stroke="#1e2a3d" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="platform" tickLine={false} axisLine={false} />
            <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
            <Tooltip cursor={{ fill: 'rgba(45,212,191,0.06)' }} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="Theatres" fill="#2dd4bf" radius={[4, 4, 0, 0]} maxBarSize={46} />
            <Bar dataKey="Movies" fill="#8b5cf6" radius={[4, 4, 0, 0]} maxBarSize={46} />
          </BarChart>
        </ChartCard>

        <ChartCard
          title="City-wise listings"
          subtitle="Upcoming showtimes per platform in the busiest cities"
          height={260}
          footer={
            <Link to="/showtimes" className="text-brand hover:underline">
              Open showtime comparison →
            </Link>
          }
        >
          <BarChart data={cityData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid stroke="#1e2a3d" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="city" tickLine={false} axisLine={false} interval={0} angle={-18} textAnchor="end" height={56} />
            <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
            <Tooltip cursor={{ fill: 'rgba(244,63,94,0.06)' }} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="BookMyShow" stackId="a" fill="#f43f5e" radius={[0, 0, 0, 0]} maxBarSize={38} />
            <Bar dataKey="District" stackId="a" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={38} />
          </BarChart>
        </ChartCard>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className="card xl:col-span-2">
          <div className="card-header">
            <div>
              <h2 className="card-title">Recent collection runs</h2>
              <p className="card-subtitle mt-0.5">Independent per-platform results. A failed run never blocks the other platform.</p>
            </div>
            <Link to="/history" className="btn">
              Collection history
            </Link>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Started</th>
                  <th>Platform</th>
                  <th>Trigger</th>
                  <th>Status</th>
                  <th className="text-right">Fetched</th>
                  <th className="text-right">Inserted</th>
                  <th className="text-right">Updated</th>
                  <th className="text-right">Failed</th>
                </tr>
              </thead>
              <tbody>
                {recentRuns.slice(0, 6).map((run) => (
                  <tr key={`${run.id}-${run.platform}`}>
                    <td className="whitespace-nowrap text-muted">{formatDateTime(run.started_at)}</td>
                    <td>
                      <Badge tone={run.platform === 'bms' ? 'bms' : 'district'}>
                        {run.platform === 'bms' ? 'BookMyShow' : 'District'}
                      </Badge>
                    </td>
                    <td className="capitalize text-muted">{run.trigger}</td>
                    <td>
                      <StatusBadge status={run.status} />
                    </td>
                    <td className="text-right font-mono">{formatNumber(run.records_fetched)}</td>
                    <td className="text-right font-mono">{formatNumber(run.records_inserted)}</td>
                    <td className="text-right font-mono">{formatNumber(run.records_updated)}</td>
                    <td className={`text-right font-mono ${run.records_failed ? 'text-negative' : ''}`}>
                      {formatNumber(run.records_failed)}
                    </td>
                  </tr>
                ))}
                {!recentRuns.length && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-muted">
                      No collection runs yet. Use Run now on the collection history page.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <ChartCard title="Languages" subtitle="Distinct movies with upcoming shows" height={190}>
            <PieChart>
              <Pie data={languageData} dataKey="value" nameKey="name" innerRadius={38} outerRadius={64} paddingAngle={3}>
                {languageData.map((entry, index) => (
                  <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} stroke="#0d1421" />
                ))}
              </Pie>
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          </ChartCard>

          <div className="card p-4">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">
              <CalendarClock className="size-3.5" aria-hidden="true" /> Next scheduled collection
            </p>
            <p className="mt-2 font-mono text-sm text-ink-text">
              {scheduler?.nextRunAt ? formatDateTime(scheduler.nextRunAt) : 'Paused'}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              Every {scheduler?.intervalHours ?? 2} hours · cron <span className="font-mono">{scheduler?.cronExpression}</span> ·{' '}
              {scheduler?.timezone || 'Asia/Kolkata'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to="/settings" className="btn btn-primary">
                Schedule settings
              </Link>
              {pendingAliases.theatres + pendingAliases.movies > 0 && (
                <Link to="/settings" className="btn">
                  {pendingAliases.theatres + pendingAliases.movies} alias review{pendingAliases.theatres + pendingAliases.movies === 1 ? '' : 's'}
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
