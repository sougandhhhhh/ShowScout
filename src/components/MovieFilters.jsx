import React, { useRef } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';

export function MovieFilters({ languages, formats, periods, theatres, filters, onChange, onClear }) {
  const dialog = useRef(null);
  const activeCount = Object.values(filters).filter((value) => value !== 'All').length;
  const groups = [
    { key: 'language', label: 'Language', options: languages.map((value) => ({ value, label: value })) },
    { key: 'format', label: 'Format', options: formats.map((value) => ({ value, label: value })) },
    { key: 'period', label: 'Time of day', options: periods },
    { key: 'theatre', label: 'Theatre', options: theatres.map((theatre) => ({ value: String(theatre.id), label: theatre.name })) },
  ].filter((group) => group.options.length > 1 || filters[group.key] !== 'All');

  if (!groups.length) return null;

  return (
    <>
      <button type="button" className="movie-filter-trigger" onClick={() => dialog.current?.showModal()}>
        <SlidersHorizontal size={18} aria-hidden="true" /> Filters{activeCount > 0 ? ` (${activeCount})` : ''}
      </button>
      <dialog ref={dialog} className="movie-filter-dialog" aria-labelledby="movie-filter-title">
        <div className="movie-filter-heading">
          <div><h3 id="movie-filter-title">Filter showtimes</h3><p>Choose what works for you.</p></div>
          <button type="button" className="movie-filter-close" onClick={() => dialog.current?.close()} aria-label="Close filters"><X size={20} /></button>
        </div>
        <div className="movie-filter-fields">
          {groups.map((group) => (
            <label key={group.key}>
              <span>{group.label}</span>
              <select value={filters[group.key]} onChange={(event) => onChange(group.key, event.target.value)}>
                <option value="All">Any {group.label.toLowerCase()}</option>
                {group.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          ))}
        </div>
        <div className="movie-filter-actions">
          <button type="button" className="movie-filter-clear" onClick={onClear}>Clear filters</button>
          <button type="button" className="movie-filter-apply" onClick={() => dialog.current?.close()}>Show results</button>
        </div>
      </dialog>
    </>
  );
}
