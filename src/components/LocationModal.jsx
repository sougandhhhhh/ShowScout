import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, LocateFixed, MapPin, Search, X } from 'lucide-react';
import { DISTRICT_GROUPS, DISTRICT_SEARCH_HINTS, nearestDistrict } from '../regions.js';
import { DISTRICT_ICONS } from '../districtIcons.js';

export function LocationModal({ open, currentCity, onSelectCity, onClose }) {
  const [query, setQuery] = useState('');
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState('');
  const inputRef = useRef(null);
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    setLocError('');
    const prevFocus = document.activeElement;
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll(
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    };
  }, [open, onClose]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DISTRICT_GROUPS;
    return DISTRICT_GROUPS.map((group) => ({
      ...group,
      districts: group.districts.filter((d) => {
        const hay = `${d.name} ${DISTRICT_SEARCH_HINTS[d.name] ?? ''} ${group.region}`.toLowerCase();
        return hay.includes(q);
      }),
    })).filter((group) => group.districts.length > 0);
  }, [query]);

  function handleGeolocate() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocError('Location services are unavailable in this browser.');
      return;
    }
    setLocating(true);
    setLocError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const picked = nearestDistrict(pos.coords.latitude, pos.coords.longitude);
        setLocating(false);
        onSelectCity(picked);
        onClose();
      },
      () => {
        setLocating(false);
        setLocError('Unable to read device location. Choose a district below.');
      },
      { timeout: 6000, maximumAge: 300_000 },
    );
  }

  if (!open) return null;

  return (
    <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div
        ref={dialogRef}
        className="staged-modal location-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="location-modal-title"
      >
        <div className="staged-modal-head">
          <div>
            <span className="editorial-kicker">Kerala coverage</span>
            <h2 id="location-modal-title">Choose your district</h2>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close district selector">
            <X size={18} />
          </button>
        </div>

        <div className="location-search-row">
          <label className="location-search-input">
            <Search size={16} />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search district or alias (e.g. Kochi, Trivandrum, Calicut)..."
              aria-label="Search Kerala districts"
            />
            {query && (
              <button type="button" className="clear-inline-btn" onClick={() => setQuery('')} aria-label="Clear search">
                <X size={14} />
              </button>
            )}
          </label>
          <button type="button" className="geo-detect-btn" onClick={handleGeolocate} disabled={locating}>
            <LocateFixed size={15} />
            <span>{locating ? 'Locating…' : 'Use my location'}</span>
          </button>
        </div>

        {locError && <p className="modal-inline-note" role="alert">{locError}</p>}

        <div className="location-groups">
          {filteredGroups.map((group) => (
            <section key={group.region} className="location-group" aria-label={group.region}>
              <h3>{group.region}</h3>
              <div className="location-grid">
                {group.districts.map((district) => {
                  const selected = district.name === currentCity;
                  const displayName = district.name === 'Thiruvananthapuram' ? 'Trivandrum' : district.name;
                  const icon = DISTRICT_ICONS[district.name];
                  return (
                    <button
                      type="button"
                      key={district.name}
                      className={`welcome-city-card location-emblem-card ${selected ? 'is-selected is-chosen' : ''}`}
                      style={{ '--city-accent': 'var(--accent)' }}
                      aria-pressed={selected}
                      onClick={() => {
                        onSelectCity(district.name);
                        onClose();
                      }}
                    >
                      <span className="welcome-city-emblem" aria-hidden="true">
                        {icon
                          ? <span className="welcome-city-icon" dangerouslySetInnerHTML={{ __html: icon }} />
                          : <MapPin size={24} />}
                      </span>
                      <span className="welcome-city-text"><b>{displayName}</b></span>
                      {selected && <Check size={14} className="location-chip-check" />}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
          {filteredGroups.length === 0 && (
            <p className="modal-inline-note">No district matches &ldquo;{query}&rdquo;. Try Ernakulam, Kozhikode, or Thrissur.</p>
          )}
        </div>
      </div>
    </div>
  );
}
