import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, List, Map as MapIcon, MapPin, Search } from 'lucide-react';
import { KeralaLiveDashboard } from '../components/KeralaLiveDashboard.jsx';
import { getAllKeralaTheatres, getKeralaTheatres, getLocationTheatres, getTheatres, getTheatresNearby } from '../api.ts';
import { districtLabel, resolveDistrictQuery } from '../regions.js';
import { PUBLIC_CITIES, PUBLIC_FORMATS, updateSeoMetadata } from '../seo.js';
import { mapKeralaTheatreRecord, mergeTheatreCatalogs } from '../movieShowtimes.js';
import { rupees } from '@showscout/shared';
import { getDistrictMapCenter } from '@showscout/providers/demo';
import { PALETTE } from '../uiHelpers.js';

const districts = PUBLIC_CITIES.map((c) => c.district).sort((a, b) => a.localeCompare(b));

function localLink(navigate, url) {
  return (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(url);
  };
}

function theatreInitials(name) {
  return (name ?? 'SC').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');
}

export default function TheatresPage({ navigate, theme = 'light', city = 'Ernakulam', selectedLocation, onCityChange, onOpenLocation, onOpenSearch, onCompareTheatre, mobileMenu, setMobileMenu, SiteHeader, SiteFooter, VenueCardSkeleton, MapView, hasMapCoords, hasValidCoords, googleMapsUrl, resolveRealTheatreImage, adaptApiTheatre, approxDistanceKm, isDarkInkAsset, isLightInkAsset }) {
  const [selectedCity, setSelectedCity] = useState(() => {
    const paramCity = resolveDistrictQuery(new URLSearchParams(window.location.search).get('city'));
    if (paramCity) return paramCity;
    return city === 'Kochi' ? 'Ernakulam' : city;
  });
  const previousCity = useRef(city);
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState('list');
  const [items, setItems] = useState([]);
  const [nearestTheatres, setNearestTheatres] = useState([]);
  const [meta, setMeta] = useState(null);
  const [status, setStatus] = useState('loading');
  const [radiusKm, setRadiusKm] = useState(15);
  const [locationSort, setLocationSort] = useState('nearest');

  useEffect(() => {
    if (previousCity.current === city) return;
    previousCity.current = city;
    setSelectedCity(city === 'Kochi' ? 'Ernakulam' : city);
  }, [city]);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setItems([]);
    if (selectedLocation) {
      const request = selectedLocation.locationId
        ? getLocationTheatres(selectedLocation.locationId, { radius: radiusKm, sort: locationSort, expand: true, limit: 100 })
        : getTheatresNearby(selectedLocation.latitude, selectedLocation.longitude, { radius: radiusKm, sort: locationSort });
      request.then((response) => {
        if (!active) return;
        setItems(Array.isArray(response.data) ? response.data : []);
        setNearestTheatres([]);
        setMeta(response.meta ?? null);
        setStatus('ready');
      }).catch(() => {
        if (!active) return;
        setItems([]);
        setNearestTheatres([]);
        setMeta(null);
        setStatus('error');
      });
      return () => { active = false; };
    }
    const district = PUBLIC_CITIES.find((item) => item.district === selectedCity)?.slug ?? selectedCity.toLowerCase();
    Promise.all([
      getTheatres(selectedCity).catch(() => null),
      getAllKeralaTheatres({ district }).catch(() => null),
    ]).then(([legacyResponse, keralaResponse]) => {
      if (!active) return;
      if (!legacyResponse && !keralaResponse) {
        setItems([]);
        setNearestTheatres([]);
        setMeta(null);
        setStatus('error');
        return;
      }
      const legacyTheatres = Array.isArray(legacyResponse?.data) ? legacyResponse.data : [];
      const keralaTheatres = Array.isArray(keralaResponse?.data) ? keralaResponse.data : [];
      setItems(mergeTheatreCatalogs(legacyTheatres, keralaTheatres));
      setNearestTheatres([]);
      setMeta(legacyResponse?.meta ?? keralaResponse?.meta ?? null);
      setStatus('ready');
    }).catch(() => {
      if (!active) return;
      setItems([]);
      setNearestTheatres([]);
      setMeta(null);
      setStatus('error');
    });
    return () => { active = false; };
  }, [selectedCity, selectedLocation?.locationId, selectedLocation?.locationType, selectedLocation?.latitude, selectedLocation?.longitude, radiusKm, locationSort]);

  const visibleTheatres = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const hay = `${item.name} ${item.address ?? item.area ?? ''} ${(item.formats ?? []).join(' ')} ${(item.soundSystems ?? []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, searchTerm]);

  return (
    <div className={`app stitch-page theatres-screen ${theme}`}>
      <SiteHeader path="/theatres" navigate={navigate} city={selectedCity} selectedLocation={selectedLocation} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell theatres-intro">
          <div className="theatres-intro-content">
            <p className="theatres-intro-location"><MapPin size={17} aria-hidden="true" /> Cinema around you</p>
            <h1>Find a theatre.</h1>
            <p>Explore cinemas in your area and find the right place for your next show.</p>
          </div>
        </section>
        <section className="stitch-section theatres-results" aria-labelledby="theatres-results-heading">
          <div className="theatres-results-heading">
            <div><p>Explore your area</p><h2 id="theatres-results-heading">Theatres near you</h2></div>
          </div>
          <div className="theatre-dir-controls stitch-theatre-controls">
            <label className="directory-select">District
              <select value={selectedCity} onChange={(event) => { const next = event.target.value; setSelectedCity(next); onCityChange?.(next); }}>
                {districts.map((district) => <option key={district} value={district}>{districtLabel(district)}</option>)}
              </select>
            </label>
            {selectedLocation && (
              <>
                <label className="directory-select">Radius
                  <select value={radiusKm} onChange={(event) => setRadiusKm(Number(event.target.value))}>
                    {[5, 10, 15, 30, 50].map((radius) => <option key={radius} value={radius}>{radius} km</option>)}
                  </select>
                </label>
                <label className="directory-select">Sort
                  <select value={locationSort} onChange={(event) => setLocationSort(event.target.value)}>
                    <option value="nearest">Nearest first</option>
                    <option value="earliest">Earliest showtime</option>
                    <option value="lowest_price">Lowest ticket price</option>
                  </select>
                </label>
              </>
            )}
            <label className="theatre-dir-search stitch-search">
              <Search size={18} aria-hidden="true" />
              <input id="theatres-dir-search" name="q" type="search" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Search theatre, format or sound…" aria-label="Filter theatres" />
            </label>
            <span className="theatre-results-count" role="status" aria-live="polite">
              {status === 'loading' ? 'Finding theatres…' : status === 'error' ? 'Theatres unavailable' : `${visibleTheatres.length} ${visibleTheatres.length === 1 ? 'theatre' : 'theatres'} ${selectedLocation
                ? `near ${selectedLocation.canonicalName}${meta?.expanded ? ` · expanded to ${meta.searchedRadiusKm} km` : ''}`
                : `in ${selectedCity}`}`}
            </span>
            <div className="view-toggle" role="group" aria-label="Theatres view mode">
              <button type="button" aria-pressed={viewMode === 'list'} className={viewMode === 'list' ? 'active' : ''} onClick={() => setViewMode('list')}>
                <List size={16} aria-hidden="true" /> List
              </button>
              <button type="button" aria-pressed={viewMode === 'map'} className={viewMode === 'map' ? 'active' : ''} onClick={() => setViewMode('map')}>
                <MapIcon size={16} aria-hidden="true" /> Map
              </button>
            </div>
          </div>
          {status === 'loading' && (
            <div className="stitch-theatre-grid" role="status" aria-label={`Finding verified cinemas near ${selectedLocation?.canonicalName ?? selectedCity}`}>
              {Array.from({ length: 6 }, (_, idx) => <VenueCardSkeleton key={idx} />)}
            </div>
          )}
          {status === 'error' && <p className="directory-note">The directory is temporarily unavailable. Try again shortly.</p>}
          {status === 'ready' && !visibleTheatres.length && (
            <div className="empty-state">
              <Search size={22} />
              {searchTerm.trim() ? (
                <>
                  <h3>No matching theatres</h3>
                  <p>Try a different name, format or sound system.</p>
                  <button type="button" className="theatres-clear-search" onClick={() => setSearchTerm('')}>Clear search</button>
                </>
              ) : meta?.emptyReason === 'no_district_listing' ? (
                <>
                  <h3>No theatre in {selectedCity} is listed by District</h3>
                  <p>No theatre in this district is listed by District. Nearest listed theatres:</p>
                  {nearestTheatres.length > 0 && (
                    <div className="nearest-theatres-list">
                      {nearestTheatres.map((nt) => (
                        <a key={nt.id} className="nearest-theatre-pill" href={`/cities/${encodeURIComponent(nt.districtSlug)}`} onClick={localLink(navigate, `/cities/${encodeURIComponent(nt.districtSlug)}`)}>
                          <strong>{nt.name}</strong>
                          <span>{nt.district}{nt.distanceKm != null ? ` · ${nt.distanceKm} km` : ''}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <p>No verified theatres are within the searched radius of {selectedLocation?.canonicalName ?? selectedCity}. Try a wider radius or choose another location.</p>
              )}
            </div>
          )}
          {viewMode === 'map' ? (
            <MapView
              theatres={visibleTheatres.map((item, idx) => {
                const [districtLat, districtLng] = getDistrictMapCenter(selectedCity);
                const lat = Number.isFinite(item.lat) ? item.lat : selectedLocation?.latitude ?? districtLat;
                const lng = Number.isFinite(item.lng) ? item.lng : selectedLocation?.longitude ?? districtLng;
                return adaptApiTheatre(item, idx, { lat, lng });
              })}
              city={selectedCity}
              theme={theme}
              actionLabel="Venue details"
              onSelect={(theatre) => navigate(`/theatres/${encodeURIComponent(theatre.slug)}`)}
            />
          ) : (
          <div className="stitch-theatre-grid">
            {visibleTheatres.map((item, index) => {
              const matched = item.imageUrl ? { src: item.imageUrl, isLogo: item.imageUrl.endsWith('.svg') || item.imageUrl.includes('-logo.') } : resolveRealTheatreImage(item.name);
              const minPaise = item.shows?.length ? Math.min(...item.shows.map((s) => s.priceFromPaise ?? (s.price ?? 0) * 100)) : null;
              return (
                <article className="stitch-venue-card" key={item.id}>
                  <div className="stitch-venue-art" style={{ '--tile': [PALETTE.cyan, PALETTE.pink, PALETTE.magenta, PALETTE.plum][index % 4] }}>
                    {matched ? (
                      <img className={matched.isLogo ? 'venue-logo' : ''} src={matched.src} alt={`${item.name} cinema`} width="320" height="210" loading="lazy" />
                    ) : (
                      <span className="theatre-monogram">{theatreInitials(item.name)}</span>
                    )}
                  </div>
                  <div className="stitch-venue-body">
                    <h3>{item.source && item.source !== 'demo' && item.slug ? <a href={`/theatres/${encodeURIComponent(item.slug)}`} onClick={localLink(navigate, `/theatres/${encodeURIComponent(item.slug)}`)}>{item.name}</a> : item.name}</h3>
                    <p>{item.address ?? item.area}</p>
                    {Number.isFinite(item.distanceKm) && (
                      <p className="theatre-distance">{item.distanceKm.toFixed(1)} km from {selectedLocation?.canonicalName ?? selectedCity} · {item.district}</p>
                    )}
                    {((item.formats?.length ?? 0) > 0 || (item.soundSystems?.length ?? 0) > 0) && (
                      <div className="stitch-venue-stats">
                        {(item.formats ?? []).slice(0, 3).map((fmt) => <span key={fmt}>{fmt}</span>)}
                        {(item.soundSystems ?? []).slice(0, 2).map((snd) => <span className="sound-tag" key={snd}>{snd}</span>)}
                      </div>
                    )}
                    <div className="stitch-venue-actions">
                      <button type="button" onClick={() => item.shows?.length ? onCompareTheatre(item, selectedCity) : navigate(`/theatres/${encodeURIComponent(item.slug)}`)}>
                        {minPaise ? `From ${rupees(minPaise)}` : item.shows?.length ? 'Compare shows' : 'Venue details'} <ArrowRight size={14} />
                      </button>
                      <a href={googleMapsUrl(item)} target="_blank" rel="noreferrer">
                        <MapPin size={13} /> Map
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          )}
        </section>
        <KeralaLiveDashboard
          initialDistrict={PUBLIC_CITIES.find((item) => item.district === selectedCity)?.slug ?? selectedCity.toLowerCase()}
          initialTab="theatres"
          embedded
          navigate={navigate}
        />
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

