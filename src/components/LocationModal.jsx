import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, LocateFixed, MapPin, Search, X } from 'lucide-react';
import { ALL_DISTRICTS, DISTRICT_GROUPS, DISTRICT_SEARCH_HINTS, nearestDistrict, resolveDistrictQuery } from '../regions.js';
import { resolvePlaceDistrict } from '../locationSearch.js';
import { DISTRICT_ICONS } from '../districtIcons.js';

export function LocationModal({ open, currentCity, onSelectCity, onClose }) {
  const [query, setQuery] = useState('');
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState('');
  const inputRef = useRef(null);
  const dialogRef = useRef(null);
  const geolocationRequestRef = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    setLocError('');
    setLocating(false);
    const prevFocus = document.activeElement;
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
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
      geolocationRequestRef.current += 1;
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    };
  }, [open]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DISTRICT_GROUPS;
    const resolvedDistrict = resolveDistrictQuery(q);
    return DISTRICT_GROUPS.map((group) => ({
      ...group,
      districts: group.districts.filter((d) => {
        const hay = `${d.name} ${DISTRICT_SEARCH_HINTS[d.name] ?? ''} ${group.region}`.toLowerCase();
        return d.name === resolvedDistrict || hay.includes(q);
      }),
    })).filter((group) => group.districts.length > 0);
  }, [query]);

  const resolvedQueryDistrict = query.trim() ? resolveDistrictQuery(query) : null;
  const isExactDistrict = ALL_DISTRICTS.some(
    (district) => district.name.toLowerCase() === query.trim().toLowerCase(),
  );
  const nearbyQueryDistrict = resolvedQueryDistrict && !isExactDistrict ? resolvedQueryDistrict : null;

  function handleGeolocate() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocError('Location services are unavailable in this browser.');
      return;
    }
    const requestId = ++geolocationRequestRef.current;
    setLocating(true);
    setLocError('');
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (requestId !== geolocationRequestRef.current) return;
          const picked = nearestDistrict(pos.coords.latitude, pos.coords.longitude);
          setLocating(false);
          if (!picked) {
            setLocError('Your location could not be matched to a Kerala district. Choose a district below.');
            return;
          }
          onSelectCity(picked);
          onClose();
        },
        (error) => {
          if (requestId !== geolocationRequestRef.current) return;
          setLocating(false);
          const message = error?.code === 1
            ? 'Allow location access in your browser, then try again.'
            : error?.code === 3
              ? 'Finding your location took too long. Try again or choose a district below.'
              : 'Unable to determine your location. Choose a district below.';
          setLocError(message);
        },
        { enableHighAccuracy: false, timeout: 15_000, maximumAge: 60_000 },
      );
    } catch {
      if (requestId === geolocationRequestRef.current) {
        setLocating(false);
        setLocError('Unable to start location detection. Check your browser settings and try again.');
      }
    }
  }

  async function handlePlaceLookup() {
    const place = query.trim();
    if (!place) return;
    const requestId = ++geolocationRequestRef.current;
    setLocating(true);
    setLocError('');
    try {
      const match = await resolvePlaceDistrict(place);
      if (requestId !== geolocationRequestRef.current) return;
      setLocating(false);
      if (!match) {
        setLocError(`No place result found for "${place}". Try another spelling or choose a district.`);
        return;
      }
      if (!match.district) {
        setLocError(`${match.displayName} is outside the Kerala district coverage.`);
        return;
      }
      onSelectCity(match.district);
      onCloseRef.current();
    } catch (error) {
      if (requestId !== geolocationRequestRef.current) return;
      setLocating(false);
      setLocError(error instanceof Error
        ? `Place lookup failed: ${error.message}`
        : 'Place lookup is unavailable. Try again or choose a district.');
    }
  }

  function handleLocationSearchKeyDown(event) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const district = resolveDistrictQuery(query);
    if (district) {
      onSelectCity(district);
      onCloseRef.current();
    } else {
      handlePlaceLookup();
    }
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
              disabled={locating}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleLocationSearchKeyDown}
              placeholder="Search district or town (e.g. Vadakara, Kochi, Trivandrum)..."
              aria-label="Search Kerala districts or towns"
            />
            {query && (
              <button type="button" className="clear-inline-btn" onClick={() => setQuery('')} disabled={locating} aria-label="Clear search">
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
        {nearbyQueryDistrict && (
          <button
            type="button"
            className="location-nearby-suggestion"
            onClick={() => {
              onSelectCity(nearbyQueryDistrict);
              onClose();
            }}
          >
            <MapPin size={16} />
            <span><strong>Show {nearbyQueryDistrict} listings</strong><small>{query.trim()} is covered by {nearbyQueryDistrict} district data.</small></span>
          </button>
        )}
        {query.trim() && !resolvedQueryDistrict && (
          <div className="location-place-lookup">
            <button type="button" className="location-nearby-suggestion" onClick={handlePlaceLookup} disabled={locating}>
              <Search size={16} />
              <span><strong>{locating ? 'Finding nearest district…' : `Find nearest district for “${query.trim()}”`}</strong><small>Search Kerala places with OpenStreetMap.</small></span>
            </button>
            <small className="location-attribution">Place search by <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>.</small>
          </div>
        )}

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
            <p className="modal-inline-note">No district or town matches &ldquo;{query}&rdquo;. Try Vadakara, Kozhikode, or Thrissur.</p>
          )}
        </div>
      </div>
    </div>
  );
}
