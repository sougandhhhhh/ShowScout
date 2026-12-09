import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, LocateFixed, MapPin, Search, X } from 'lucide-react';
import { ALL_DISTRICTS, DISTRICT_GROUPS, DISTRICT_SEARCH_HINTS, nearestDistrict, resolveDistrictQuery } from '../regions.js';
import { searchKeralaLocations } from '../locationSearch.js';
import { DISTRICT_ICONS } from '../districtIcons.js';

function isWithinKeralaBounds(latitude, longitude) {
  return latitude >= 8.17 && latitude <= 12.8 && longitude >= 74.86 && longitude <= 77.4;
}

export function LocationModal({ open, currentCity, currentLocation, onSelectCity, onSelectLocation, onClose }) {
  const [query, setQuery] = useState('');
  const [locating, setLocating] = useState(false);
  const [localSearching, setLocalSearching] = useState(false);
  const [locError, setLocError] = useState('');
  const [placeResults, setPlaceResults] = useState([]);
  const [searchedPlace, setSearchedPlace] = useState('');
  const inputRef = useRef(null);
  const dialogRef = useRef(null);
  const geolocationRequestRef = useRef(0);
  const searchRequestRef = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    setLocError('');
    setLocating(false);
    setLocalSearching(false);
    setPlaceResults([]);
    setSearchedPlace('');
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
      searchRequestRef.current += 1;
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
        const hay = `${DISTRICT_SEARCH_HINTS[d.name] ?? ''} ${group.region}`.toLowerCase();
        return d.name === resolvedDistrict || hay.split(/\s+/).includes(q);
      }),
    })).filter((group) => group.districts.length > 0);
  }, [query]);

  const resolvedQueryDistrict = query.trim() ? resolveDistrictQuery(query) : null;
  const isExactDistrict = ALL_DISTRICTS.some(
    (district) => district.name.toLowerCase() === query.trim().toLowerCase(),
  );
  const nearbyQueryDistrict = resolvedQueryDistrict && !isExactDistrict ? resolvedQueryDistrict : null;

  useEffect(() => {
    const place = query.trim();
    if (!open || place.length < 2 || isExactDistrict) {
      setLocalSearching(false);
      return undefined;
    }
    const requestId = ++searchRequestRef.current;
    setLocalSearching(true);
    const timer = window.setTimeout(() => {
      searchKeralaLocations(place, undefined, {
        localOnly: true,
        latitude: currentLocation?.latitude,
        longitude: currentLocation?.longitude,
      })
        .then((matches) => {
          if (requestId === searchRequestRef.current) {
            setPlaceResults(matches);
            setLocalSearching(false);
          }
        })
        .catch((error) => {
          if (requestId === searchRequestRef.current) {
            setLocError(error instanceof Error ? error.message : 'Local location search failed.');
            setLocalSearching(false);
          }
        });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      if (requestId === searchRequestRef.current) searchRequestRef.current += 1;
    };
  }, [open, query, isExactDistrict, currentLocation?.latitude, currentLocation?.longitude]);

  function handleGeolocate() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocError('Location services are unavailable in this browser.');
      return;
    }
    const requestId = ++geolocationRequestRef.current;
    searchRequestRef.current += 1;
    setLocating(true);
    setLocError('');
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (requestId !== geolocationRequestRef.current) return;
          if (!isWithinKeralaBounds(pos.coords.latitude, pos.coords.longitude)) {
            setLocating(false);
            setLocError('Your current location is outside Kerala coverage. Search for a Kerala place instead.');
            return;
          }
          const picked = nearestDistrict(pos.coords.latitude, pos.coords.longitude);
          setLocating(false);
          if (!picked) {
            setLocError('Your location could not be matched to a Kerala district. Choose a district below.');
            return;
          }
          const currentLocation = {
            location_id: null,
            canonical_name: `Near ${picked}`,
            location_type: 'LOCALITY',
            district_name: picked,
            district_assignment: 'nearest_district',
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            source: 'Browser geolocation',
            verification_status: 'device_location',
            display_name: `Near ${picked}`,
          };
          if (onSelectLocation) onSelectLocation(currentLocation);
          else onSelectCity(picked);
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
    const requestId = ++searchRequestRef.current;
    setLocating(true);
    setLocError('');
    setPlaceResults([]);
    setSearchedPlace(place);
    try {
      const matches = await searchKeralaLocations(place, undefined, {
        latitude: currentLocation?.latitude,
        longitude: currentLocation?.longitude,
      });
      if (requestId !== searchRequestRef.current) return;
      setLocating(false);
      if (!matches.length) {
        setLocError(`No place result found for "${place}". Try another spelling or choose a district.`);
        return;
      }
      setPlaceResults(matches);
    } catch (error) {
      if (requestId !== searchRequestRef.current) return;
      setLocating(false);
      setLocError(error instanceof Error
        ? `Place lookup failed: ${error.message}`
        : 'Place lookup is unavailable. Try again or choose a district.');
    }
  }

  function handleLocationSearchKeyDown(event) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const exactDistrict = ALL_DISTRICTS.find(
      (district) => district.name.toLowerCase() === query.trim().toLowerCase(),
    );
    if (exactDistrict) {
      onSelectCity(exactDistrict.name);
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
            <h2 id="location-modal-title">Choose a location</h2>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close location selector">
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
              onChange={(event) => {
                setQuery(event.target.value);
                setPlaceResults([]);
                setLocError('');
              }}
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
        {query.trim() && !isExactDistrict && (
          <div className="location-place-lookup">
            <button type="button" className="location-nearby-suggestion" onClick={handlePlaceLookup} disabled={locating}>
              <Search size={16} />
              <span><strong>{locating ? 'Searching Kerala locations…' : `Search locations for “${query.trim()}”`}</strong><small>Find towns, villages, localities and landmarks.</small></span>
            </button>
            <small className="location-attribution">GeoNames and <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>.</small>
          </div>
        )}
        {placeResults.length > 0 && (
          <section className="location-place-results" aria-label="Location search results">
            {placeResults.map((place) => (
              <button
                type="button"
                key={place.location_id}
                className="location-nearby-suggestion"
                onClick={() => {
                  onSelectLocation?.(place);
                  onCloseRef.current();
                }}
              >
                <MapPin size={16} />
                <span>
                  <strong>{place.canonical_name}{place.district_name ? `, ${place.district_name}` : ''}</strong>
                  <small>
                    {place.location_type.replaceAll('_', ' ').toLowerCase()} · Kerala
                    {place.district_assignment === 'nearest_district' ? ' · nearest district estimate' : ''}
                  </small>
                </span>
              </button>
            ))}
            <small className="location-attribution">
              {searchedPlace ? `Search results for “${searchedPlace}”. ` : ''}
              GeoNames and <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>.
            </small>
          </section>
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
          {filteredGroups.length === 0 && placeResults.length === 0 && !locating && !localSearching && (
            <p className="modal-inline-note">No district or town matches &ldquo;{query}&rdquo;. Try Vadakara, Kozhikode, or Thrissur.</p>
          )}
        </div>
      </div>
    </div>
  );
}
