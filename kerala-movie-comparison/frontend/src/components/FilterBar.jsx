import { useMemo } from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useMeta } from '../hooks/useMeta.js';

/**
 * District / city / platform / status / date filters. Options come from the
 * backend Kerala mapping, never hardcoded in the UI.
 */
export default function FilterBar({
  filters,
  update,
  reset,
  show = {},
  statusOptions = [],
  children,
  className = '',
}) {
  const { meta } = useMeta();
  const districts = meta?.districts || [];

  const cityOptions = useMemo(() => {
    if (filters.district) {
      const entry = districts.find((item) => item.district === filters.district);
      return entry?.cities || [];
    }
    return [...new Set(districts.flatMap((item) => item.cities))].sort();
  }, [districts, filters.district]);

  const config = {
    district: true,
    city: true,
    platform: true,
    status: false,
    date: false,
    language: false,
    ...show,
  };
  const statusKey = config.statusKey || 'status';

  const activeCount = ['district', 'city', 'platform', statusKey, 'date', 'language', 'search'].filter(
    (key) => filters[key] && filters[key] !== 'all',
  ).length;

  return (
    <div className={`card mb-4 p-4 ${className}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">
          <SlidersHorizontal className="size-3.5" aria-hidden="true" />
          Filters
          {activeCount > 0 && <span className="badge badge-neutral ml-1">{activeCount} active</span>}
        </p>
        <button type="button" className="btn btn-ghost text-[11px]" onClick={reset}>
          <RotateCcw className="size-3" aria-hidden="true" />
          Reset
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {config.district && (
          <label className="block">
            <span className="label">District</span>
            <select
              className="select"
              value={filters.district || ''}
              onChange={(event) => update({ district: event.target.value, city: '' })}
            >
              <option value="">All 14 districts</option>
              {districts.map((item) => (
                <option key={item.district} value={item.district}>
                  {item.district}
                </option>
              ))}
            </select>
          </label>
        )}

        {config.city && (
          <label className="block">
            <span className="label">City</span>
            <select className="select" value={filters.city || ''} onChange={(event) => update({ city: event.target.value })}>
              <option value="">All cities</option>
              {cityOptions.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
          </label>
        )}

        {config.platform && (
          <label className="block">
            <span className="label">Platform</span>
            <select className="select" value={filters.platform || ''} onChange={(event) => update({ platform: event.target.value })}>
              <option value="">Both platforms</option>
              <option value="bms">BookMyShow</option>
              <option value="district">District</option>
            </select>
          </label>
        )}

        {config.status && (
          <label className="block">
            <span className="label">Status</span>
            <select
              className="select"
              value={filters[statusKey] || ''}
              onChange={(event) => update({ [statusKey]: event.target.value })}
            >
              <option value="">All statuses</option>
              {statusOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}

        {config.language && (
          <label className="block">
            <span className="label">Language</span>
            <select
              className="select"
              value={filters.language || ''}
              onChange={(event) => update({ language: event.target.value })}
            >
              <option value="">All languages</option>
              {(meta?.languages || []).map((language) => (
                <option key={language} value={language}>
                  {language}
                </option>
              ))}
            </select>
          </label>
        )}

        {config.date && (
          <label className="block">
            <span className="label">Show date</span>
            <select className="select" value={filters.date || 'upcoming'} onChange={(event) => update({ date: event.target.value })}>
              <option value="upcoming">Upcoming</option>
              <option value="today">Today</option>
              <option value="all">All captured dates</option>
            </select>
          </label>
        )}

        {children}
      </div>
    </div>
  );
}
