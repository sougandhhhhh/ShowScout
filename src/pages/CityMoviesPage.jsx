import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ArrowUpRight, MapPin, Search } from 'lucide-react';
import { KeralaLiveDashboard } from '../components/KeralaLiveDashboard.jsx';
import { ShowtimeTile } from '../components/ShowtimeTile.jsx';
import { getCityMovies, getDistrictOverview, getKeralaMovies, getKeralaTheatres } from '../api.ts';
import { districtLabel, resolveDistrictQuery } from '../regions.js';
import { PUBLIC_CITIES, updateSeoMetadata } from '../seo.js';
import { mapKeralaMovieRecord, mapKeralaTheatreRecord } from '../movieShowtimes.js';
import { minutesAgo } from '@showscout/shared';
import { formatDateChipLabel, formatTimeHM, googleMapsUrl } from '../uiHelpers.js';

function localLink(navigate, url) {
  return (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(url);
  };
}

export default function CityMoviesPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, citySlug, SiteHeader, SiteFooter, VenueCardSkeleton, ShowDrawer }) {
  const [districtData, setDistrictData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [selectedDate, setSelectedDate] = useState('all');
  const [selectedLanguage, setSelectedLanguage] = useState('All');
  const [selectedFormat, setSelectedFormat] = useState('All');
  const [theatrePage, setTheatrePage] = useState(1);
  const [bmsDateTab, setBmsDateTab] = useState('today');

  const bmsData = districtData?.bookmyshow || null;
  const bmsActiveDateIso = useMemo(() => {
    if (!bmsData) return '';
    return bmsDateTab === 'tomorrow' ? bmsData.tomorrowDate : bmsData.todayDate;
  }, [bmsData, bmsDateTab]);

  const bmsTheatresGrouped = useMemo(() => {
    if (!bmsData?.showtimes?.length) return [];
    const byTheatre = new Map();
    for (const s of bmsData.showtimes) {
      if (bmsActiveDateIso && s.showDate !== bmsActiveDateIso) continue;
      if (selectedLanguage !== 'All' && s.language !== selectedLanguage) continue;
      if (selectedFormat !== 'All' && s.format !== selectedFormat && s.formatRaw !== selectedFormat) continue;
      if (!byTheatre.has(s.theatreId)) {
        const thMeta = (bmsData.theatres ?? []).find((t) => t.id === s.theatreId) || {};
        byTheatre.set(s.theatreId, {
          id: s.theatreId,
          name: s.theatreName,
          address: thMeta.address || null,
          city: thMeta.city || bmsData.district,
          movies: new Map(),
        });
      }
      const grp = byTheatre.get(s.theatreId);
      if (!grp.movies.has(s.movieId)) {
        grp.movies.set(s.movieId, { id: s.movieId, title: s.movieTitle, shows: [] });
      }
      grp.movies.get(s.movieId).shows.push(s);
    }
    return [...byTheatre.values()].map((t) => ({ ...t, movieList: [...t.movies.values()] }));
  }, [bmsData, bmsActiveDateIso, selectedLanguage, selectedFormat]);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setSelectedDate('all');
    setSelectedLanguage('All');
    setSelectedFormat('All');
    setTheatrePage(1);
    getDistrictOverview(citySlug)
      .then((response) => {
        if (!active) return;
        const payload = response.data;
        setDistrictData(payload);
        if (payload?.dates?.length === 1) setSelectedDate(payload.dates[0]);
        setStatus('ready');
      })
      .catch(() => {
        if (!active) return;
        setDistrictData(null);
        setStatus('error');
      });
    return () => { active = false; };
  }, [citySlug]);

  const displayName = districtLabel(districtData?.district || citySlug);
  const moviesById = useMemo(
    () => new Map((districtData?.movies ?? []).map((m) => [m.id, m])),
    [districtData],
  );

  const filteredTheatres = useMemo(() => {
    const list = districtData?.theatres ?? [];
    return list
      .map((theatre) => {
        const shows = (theatre.shows ?? []).filter(
          (show) =>
            (selectedDate === 'all' || String(show.startsAt ?? '').slice(0, 10) === selectedDate) &&
            (selectedLanguage === 'All' || show.language === selectedLanguage) &&
            (selectedFormat === 'All' || (show.formatRaw || show.format) === selectedFormat || show.formatSlug === selectedFormat),
        );
        if (!shows.length && (selectedDate !== 'all' || selectedLanguage !== 'All' || selectedFormat !== 'All')) {
          return null;
        }
        const byFilm = new Map();
        for (const show of shows) {
          if (!byFilm.has(show.movieId)) {
            byFilm.set(show.movieId, {
              movie: moviesById.get(show.movieId) ?? { id: show.movieId, title: show.movieId, slug: show.movieId, languages: [show.language] },
              shows: [],
            });
          }
          byFilm.get(show.movieId).shows.push(show);
        }
        return {
          ...theatre,
          filteredShows: shows,
          filmGroups: [...byFilm.values()].sort((a, b) => a.movie.title.localeCompare(b.movie.title)),
        };
      })
      .filter(Boolean);
  }, [districtData, moviesById, selectedDate, selectedLanguage, selectedFormat]);

  const THEATRES_PER_PAGE = 20;
  const totalTheatrePages = Math.max(1, Math.ceil(filteredTheatres.length / THEATRES_PER_PAGE));
  const pagedTheatres = filteredTheatres.slice((theatrePage - 1) * THEATRES_PER_PAGE, theatrePage * THEATRES_PER_PAGE);
  const totalFilmsInView = new Set(filteredTheatres.flatMap((t) => t.filmGroups.map((g) => g.movie.id))).size;

  return (
    <div className={`app stitch-page city-movies-screen ${theme}`}>
      <SiteHeader path="/cities" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="city-intro"><div className="city-intro-content">
          <p className="city-intro-location"><MapPin size={17} aria-hidden="true" /> {displayName}</p>
          <h1>Theatres and shows.</h1>
          <p>
            {districtData?.hasListedTheatres
              ? `${filteredTheatres.length} ${filteredTheatres.length === 1 ? 'theatre' : 'theatres'} and ${totalFilmsInView} ${totalFilmsInView === 1 ? 'film' : 'films'} listed by District by Zomato.`
              : 'Explore theatre listings and showtimes in this district.'}
          </p>
          {districtData?.generatedAt && <p className="city-intro-source">District by Zomato listings updated {minutesAgo(districtData.generatedAt)}</p>}
        </div></section>

        {status === 'loading' && (
          <section className="stitch-section" role="status" aria-label="Loading theatres and showtimes">
            <div className="stitch-theatre-grid">
              {Array.from({ length: 6 }, (_, idx) => <VenueCardSkeleton key={idx} />)}
            </div>
          </section>
        )}

        {status === 'ready' && districtData && districtData.hasListedTheatres && (
          <section className="stitch-section">
            {districtData.dates?.length > 0 && (
              <div className="movie-detail-filter-bar" role="group" aria-label="Filter by date">
                {districtData.dates.length > 1 && (
                  <button type="button" className={`movie-detail-filter-pill ${selectedDate === 'all' ? 'is-active' : ''}`} onClick={() => { setSelectedDate('all'); setTheatrePage(1); }}>All dates</button>
                )}
                {districtData.dates.map((d) => (
                  <button key={d} type="button" className={`movie-detail-filter-pill ${selectedDate === d ? 'is-active' : ''}`} onClick={() => { setSelectedDate(d); setTheatrePage(1); }}>{formatDateChipLabel(d)}</button>
                ))}
              </div>
            )}

            <div className="filter-bar" style={{ marginBottom: 18 }}>
              <div className="filter-scroll">
                <select value={selectedLanguage} onChange={(e) => { setSelectedLanguage(e.target.value); setTheatrePage(1); }} aria-label="Filter by language">
                  <option value="All">All languages ({districtData.languages?.length ?? 0})</option>
                  {(districtData.languages ?? []).map((lang) => <option key={lang} value={lang}>{lang}</option>)}
                </select>
                <select value={selectedFormat} onChange={(e) => { setSelectedFormat(e.target.value); setTheatrePage(1); }} aria-label="Filter by format">
                  <option value="All">All formats ({districtData.formats?.length ?? 0})</option>
                  {(districtData.formats ?? []).map((fmt) => <option key={fmt} value={fmt}>{fmt}</option>)}
                </select>
              </div>
              <span className="theatre-results-count" role="status" aria-live="polite">{filteredTheatres.length} theatres, {totalFilmsInView} films</span>
            </div>

            <div className="district-theatre-stack">
              {pagedTheatres.map((theatre) => (
                <article className="movie-detail-theatre-card" key={theatre.id}>
                  <div className="movie-detail-theatre-head">
                    <div>
                      <div className="movie-detail-theatre-district">
                        <MapPin size={14} />
                        <span>{displayName}{theatre.sourceHub ? ` · Hub: ${theatre.sourceHub}` : ''}</span>
                      </div>
                      <h3>
                        <a href={`/theatres/${encodeURIComponent(theatre.slug)}`} onClick={localLink(navigate, `/theatres/${encodeURIComponent(theatre.slug)}`)}>
                          {theatre.name}
                        </a>
                      </h3>
                      <p className="movie-detail-theatre-address">{theatre.address}{theatre.pin ? ` · PIN ${theatre.pin}` : ''}</p>
                    </div>
                    <div className="movie-detail-theatre-meta">
                      {(theatre.formats ?? []).map((fmt) => (
                        <span key={fmt} className="movie-detail-spec-chip">{fmt}</span>
                      ))}
                      <a className="movie-detail-map-link" href={googleMapsUrl(theatre)} target="_blank" rel="noopener noreferrer">
                        Map <ArrowRight size={13} />
                      </a>
                    </div>
                  </div>
                  <p className="movie-detail-data-note">
                    Source: District by Zomato · Updated {minutesAgo(theatre.lastUpdatedAt)}
                  </p>
                  {theatre.filmGroups.length === 0 ? (
                    <p className="directory-note">No active sessions listed on this date.</p>
                  ) : (
                    <div className="movie-detail-date-groups">
                      {theatre.filmGroups.map(({ movie, shows }) => (
                        <div key={movie.id} className="district-theatre-film-group">
                          <div className="district-theatre-film-head">
                            <a href={`/movies/${encodeURIComponent(movie.slug)}`} onClick={localLink(navigate, `/movies/${encodeURIComponent(movie.slug)}`)}>
                              <strong>{movie.title}</strong>
                            </a>
                            <span>{movie.languages?.length > 1 ? 'Multi Lang' : (movie.languages ?? []).join(', ')}</span>
                          </div>
                          <div className="ticket-stub-grid">
                            {shows.map((show) => (
                              <ShowtimeTile
                                key={show.id}
                                time={formatTimeHM(show.startsAt)}
                                format={show.formatRaw || show.format}
                                language={show.language}
                                priceFromPaise={show.priceFromPaise}
                                currency={show.currency}
                                status={show.status}
                                listingStatus={show.listingStatus}
                                bookingUrl={show.bookingUrl}
                                bookingLabel={show.source === 'bms' ? 'Book on BookMyShow' : 'Book on District'}
                                href={`/shows/${encodeURIComponent(show.id)}`}
                                onNavigate={navigate}
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>

            {totalTheatrePages > 1 && (
              <div className="pagination-bar">
                <button type="button" className="secondary-button" disabled={theatrePage <= 1} onClick={() => setTheatrePage((p) => p - 1)}>Previous</button>
                <span>Page {theatrePage} of {totalTheatrePages} ({filteredTheatres.length} theatres)</span>
                <button type="button" className="secondary-button" disabled={theatrePage >= totalTheatrePages} onClick={() => setTheatrePage((p) => p + 1)}>Next</button>
              </div>
            )}

            {filteredTheatres.length === 0 && (
              <div className="empty-state">
                <Search size={22} />
                <h3>No matching shows</h3>
                <p>Clear your date, language, or format filters to see all {districtData.theatres.length} theatres in {displayName}.</p>
                <button type="button" className="primary-button" onClick={() => { setSelectedDate('all'); setSelectedLanguage('All'); setSelectedFormat('All'); }}>Reset filters</button>
              </div>
            )}
          </section>
        )}

        {status === 'ready' && bmsData && (
          <section className="stitch-section">
            <div className="movie-detail-panel" style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <span className="editorial-kicker">
                    Source: BookMyShow · {districtLabel(bmsData.district)}
                    {bmsData.lastUpdatedAt ? ` · Updated ${minutesAgo(bmsData.lastUpdatedAt)}` : ''}
                  </span>
                  <h2 style={{ marginTop: 6 }}>
                    BookMyShow theatres &amp; showtimes ({bmsTheatresGrouped.length} theatres)
                  </h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13 }}>
                    Screen information: <code>{bmsData.screenInformationStatus || 'unavailable'}</code>
                    {bmsData.withScreenCount > 0 ? ` (${bmsData.withScreenCount} slots with screen details)` : ' (auditorium names not exposed on listed sessions)'}
                  </p>
                </div>
                <div className="movie-detail-filter-bar" role="group" aria-label="BookMyShow Today or Tomorrow">
                  <button type="button" className={`movie-detail-filter-pill ${bmsDateTab === 'today' ? 'is-active' : ''}`} onClick={() => setBmsDateTab('today')}>
                    Today ({bmsData.todayDate})
                  </button>
                  <button type="button" className={`movie-detail-filter-pill ${bmsDateTab === 'tomorrow' ? 'is-active' : ''}`} onClick={() => setBmsDateTab('tomorrow')}>
                    Tomorrow ({bmsData.tomorrowDate})
                  </button>
                </div>
              </div>

              {bmsTheatresGrouped.length === 0 ? (
                <p className="directory-note" style={{ marginTop: 14 }}>
                  No BookMyShow showtimes listed for {districtLabel(bmsData.district)} on {bmsActiveDateIso || bmsDateTab}.
                </p>
              ) : (
                <div className="district-theatre-stack" style={{ marginTop: 16 }}>
                  {bmsTheatresGrouped.map((th) => (
                    <article className="movie-detail-theatre-card" key={`bms-${th.id}`}>
                      <div className="movie-detail-theatre-head">
                        <div>
                          <div className="movie-detail-theatre-district">
                            <MapPin size={14} />
                            <span>{districtLabel(th.city)} · Source: BookMyShow</span>
                          </div>
                          <h3>{th.name}</h3>
                          {th.address && <p className="movie-detail-theatre-address">{th.address}</p>}
                        </div>
                      </div>
                      <div className="movie-detail-date-groups">
                        {th.movieList.map((mv) => (
                          <div key={`bms-${th.id}-${mv.id}`} className="district-theatre-film-group">
                            <div className="district-theatre-film-head">
                              <strong>{mv.title}</strong>
                            </div>
                            <div className="ticket-stub-grid">
                              {mv.shows.map((s) => {
                                const content = <><strong>{s.showTime}</strong><span>{[s.language, s.format].filter(Boolean).join(' · ')}</span><span>{s.screen ? `Screen: ${s.screen}` : 'Screen unavailable'}</span><span>{s.price != null ? `₹${Math.round(s.price)}` : 'Price not listed'}{s.bookingUrl ? ' · Book' : ''}</span></>;
                                return s.bookingUrl ? (
                                  <a key={`bms-show-${s.id}`} href={s.bookingUrl} target="_blank" rel="noopener noreferrer" className="ticket-stub" title={`Book ${mv.title} on BookMyShow`}>{content}</a>
                                ) : (
                                  <div key={`bms-show-${s.id}`} className="ticket-stub">{content}</div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        <KeralaLiveDashboard initialDistrict={citySlug} embedded navigate={navigate} />

        {status === 'error' && (
          <section className="stitch-section">
            <div className="empty-state" role="alert">
              <h2>District listings unavailable</h2>
              <p>We couldn’t load the theatre listings for {displayName}. Please try again later.</p>
            </div>
          </section>
        )}

        {status === 'ready' && districtData && !districtData.hasListedTheatres && (
          <section className="stitch-section">
            <div className="movie-detail-panel nearest-theatres-panel">
              <h2>No theatre in this district is listed by District.</h2>
              <p>District by Zomato carries selected multiplexes and chains. Nearest listed theatres:</p>
              {districtData?.nearestTheatres?.length > 0 ? (
                <div className="nearest-theatres-grid">
                  {districtData.nearestTheatres.map((nt) => (
                    <article key={nt.id} className="nearest-theatre-card">
                      <span className="editorial-kicker">{districtLabel(nt.district)}{nt.distanceKm != null ? ` · ${nt.distanceKm} km away` : ''}</span>
                      <h3>
                        <a href={`/theatres/${encodeURIComponent(nt.slug)}`} onClick={localLink(navigate, `/theatres/${encodeURIComponent(nt.slug)}`)}>
                          {nt.name}
                        </a>
                      </h3>
                      <p>{nt.address}</p>
                      <div className="nearest-theatre-actions">
                        <a className="secondary-button" href={`/cities/${encodeURIComponent(nt.districtSlug)}`} onClick={localLink(navigate, `/cities/${encodeURIComponent(nt.districtSlug)}`)}>
                          View {districtLabel(nt.district)} <ArrowRight size={14} />
                        </a>
                        {nt.sourceUrl && (
                          <a className="link-button" href={nt.sourceUrl} target="_blank" rel="noopener noreferrer">
                            Book on District <ArrowUpRight size={14} />
                          </a>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="directory-note">No District listings are currently available near {displayName}.</p>
              )}
            </div>
          </section>
        )}
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

