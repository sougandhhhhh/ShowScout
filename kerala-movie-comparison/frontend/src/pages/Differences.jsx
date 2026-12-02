import { useSearchParams } from 'react-router-dom';
import { ArrowRightLeft, Building2, Clock3, Film } from 'lucide-react';
import PageHeader from '../components/PageHeader.jsx';
import FilterBar from '../components/FilterBar.jsx';
import ExportButtons from '../components/ExportButtons.jsx';
import StatCard from '../components/StatCard.jsx';
import { Badge, StatusBadge } from '../components/Badge.jsx';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../components/States.jsx';
import { useApi } from '../hooks/useApi.js';
import { useFilters } from '../hooks/useFilters.js';
import { api } from '../services/api.js';
import { formatDate, formatNumber, formatTime } from '../services/format.js';

function SectionCard({ title, subtitle, count, children, tone }) {
  return (
    <section className="card overflow-hidden">
      <div className="card-header">
        <div>
          <h2 className="card-title flex items-center gap-2">
            {title}
            {count !== undefined && <Badge tone={tone || 'neutral'}>{formatNumber(count)}</Badge>}
          </h2>
          {subtitle && <p className="card-subtitle mt-0.5">{subtitle}</p>}
        </div>
      </div>
      <div className="table-wrap max-h-[22rem] overflow-y-auto scrollbar-thin">{children}</div>
    </section>
  );
}

function TheatreRows({ rows, platform }) {
  if (!rows.length) return <EmptyBlock message={`No ${platform} theatres are missing from the other platform.`} />;
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th>Theatre</th>
          <th>City</th>
          <th>District</th>
          <th className="text-right">Showtimes</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="font-medium">{row.theatre}</td>
            <td>{row.city}</td>
            <td className="text-muted">{row.district}</td>
            <td className="text-right font-mono">{formatNumber(row.showtimes)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MovieRows({ rows }) {
  if (!rows.length) return <EmptyBlock message="No exclusive movies on this platform." />;
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th>Movie</th>
          <th>Language</th>
          <th>Cities</th>
          <th className="text-right">Showtimes</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="font-medium">{row.movie}</td>
            <td className="text-muted">{row.language || '—'}</td>
            <td className="max-w-[16rem] truncate text-muted" title={row.cities.join(', ')}>
              {row.cities.join(', ') || '—'}
            </td>
            <td className="text-right font-mono">{formatNumber(row.showtimes)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Differences() {
  const { filters, update, reset, queryParams } = useFilters({ page: '1' });
  const [searchParams] = useSearchParams();

  const { data, loading, error, refresh } = useApi((options) => api.differences(queryParams, options), [searchParams.toString()]);

  return (
    <>
      <PageHeader
        title="Platform differences"
        description="Everything listed on one platform but not the other, plus theatres where both list the same movie but never the same showtime."
        actions={<ExportButtons dataset="differences" params={queryParams} disabled={loading} />}
      />

      <FilterBar filters={filters} update={update} reset={reset} show={{ date: true }} />

      {error && (
        <div className="card">
          <ErrorBlock error={error} onRetry={refresh} />
        </div>
      )}

      {loading && (
        <div className="grid gap-4 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="card h-64">
              <LoadingBlock rows={5} />
            </div>
          ))}
        </div>
      )}

      {data && (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="BMS-only theatres" value={formatNumber(data.theatres.counts.bmsOnly)} icon={Building2} accent="bms" />
            <StatCard label="District-only theatres" value={formatNumber(data.theatres.counts.districtOnly)} icon={Building2} accent="district" />
            <StatCard label="BMS-only movies" value={formatNumber(data.movies.counts.bmsOnly)} icon={Film} accent="bms" />
            <StatCard label="District-only movies" value={formatNumber(data.movies.counts.districtOnly)} icon={Film} accent="district" />
            <StatCard
              label="Different showtimes"
              value={formatNumber(data.showtimes.mismatches.length)}
              icon={Clock3}
              accent="muted"
              hint={`${data.showtimes.bmsOnlyCount} BMS-only slots · ${data.showtimes.districtOnlyCount} District-only slots`}
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <SectionCard title="BMS-only theatres" subtitle="Listed on BookMyShow, absent from District" count={data.theatres.bmsOnly.length} tone="bms">
              <TheatreRows rows={data.theatres.bmsOnly} platform="BookMyShow" />
            </SectionCard>
            <SectionCard
              title="District-only theatres"
              subtitle="Listed on District, absent from BookMyShow"
              count={data.theatres.districtOnly.length}
              tone="district"
            >
              <TheatreRows rows={data.theatres.districtOnly} platform="District" />
            </SectionCard>
            <SectionCard title="BMS-only movies" subtitle="No District listing in the current snapshot" count={data.movies.bmsOnly.length} tone="bms">
              <MovieRows rows={data.movies.bmsOnly} />
            </SectionCard>
            <SectionCard
              title="District-only movies"
              subtitle="No BookMyShow listing in the current snapshot"
              count={data.movies.districtOnly.length}
              tone="district"
            >
              <MovieRows rows={data.movies.districtOnly} />
            </SectionCard>
          </div>

          <div className="card mt-4 overflow-hidden">
            <div className="card-header">
              <div>
                <h2 className="card-title flex items-center gap-2">
                  <ArrowRightLeft className="size-4 text-brand" aria-hidden="true" />
                  Different showtimes at the same theatre
                </h2>
                <p className="card-subtitle mt-0.5">
                  Both platforms list the movie on that date, but no showtime matches. Language and format must still agree.
                </p>
              </div>
              <Badge tone="warning">{data.showtimes.mismatches.length} groups</Badge>
            </div>
            {data.showtimes.mismatches.length === 0 ? (
              <EmptyBlock message="Every shared movie/theatre/date has at least one identical showtime." />
            ) : (
              <div className="table-wrap max-h-[26rem] overflow-y-auto scrollbar-thin">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Movie</th>
                      <th>Theatre</th>
                      <th>Date</th>
                      <th>BookMyShow times</th>
                      <th>District times</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.showtimes.mismatches.map((row, index) => (
                      <tr key={`${row.theatre}-${row.movie}-${row.date}-${index}`}>
                        <td>
                          <p className="font-medium">{row.movie}</p>
                          <p className="text-[11px] text-muted-2">
                            {[row.language, row.format].filter(Boolean).join(' · ') || '—'}
                          </p>
                        </td>
                        <td>
                          <p>{row.theatre}</p>
                          <p className="text-[11px] text-muted-2">
                            {row.city} · {row.district}
                          </p>
                        </td>
                        <td className="whitespace-nowrap">{formatDate(row.date)}</td>
                        <td>
                          <span className="flex flex-wrap gap-1">
                            {row.bmsTimes.map((time) => (
                              <Badge key={`b-${time}`} tone="bms">
                                {formatTime(time)}
                              </Badge>
                            ))}
                          </span>
                        </td>
                        <td>
                          <span className="flex flex-wrap gap-1">
                            {row.districtTimes.map((time) => (
                              <Badge key={`d-${time}`} tone="district">
                                {formatTime(time)}
                              </Badge>
                            ))}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3 text-[11px] text-muted">
            <span className="flex items-center gap-1.5">
              <StatusBadge status="bms_only" /> {formatNumber(data.showtimes.bmsOnlyCount)} showtime slots
            </span>
            <span className="flex items-center gap-1.5">
              <StatusBadge status="district_only" /> {formatNumber(data.showtimes.districtOnlyCount)} showtime slots
            </span>
            <span className="flex items-center gap-1.5">
              <StatusBadge status="both" /> {formatNumber(data.showtimes.commonCount)} identical slots
            </span>
            <span className="ml-auto">Generated {new Date(data.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span>
          </div>
        </>
      )}
    </>
  );
}
