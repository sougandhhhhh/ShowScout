import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Clock, Film, MapPin, RefreshCw, Search, Ticket, AlertTriangle, ExternalLink } from 'lucide-react';
import { MoviePosterImage } from './MoviePosterImage.jsx';
import {
  getKeralaDistricts,
  getKeralaHealth,
  getKeralaMovies,
  getKeralaShowtimes,
  getKeralaTheatres,
} from '../api.ts';
import { minutesAgo } from '@showscout/shared';
import { mergeMovieCatalogs } from '../movieShowtimes.js';

function isValidHttpUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return url.startsWith('https://') || url.startsWith('http://');
}

function formatPriceLabel(price, priceMax) {
  if (price == null) return 'Price N/A';
  const minVal = Math.round(Number(price));
  if (priceMax != null && Math.round(Number(priceMax)) > minVal) {
    return `₹${minVal}–₹${Math.round(Number(priceMax))}`;
  }
  return `₹${minVal}`;
}

function formatDateBadge(iso) {
  if (!iso) return '—';
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}-${match[2]}-${match[1].slice(2)}`;
  return iso;
}

export function KeralaLiveDashboard({
  initialDistrict = '',
  initialTab = 'showtimes',
  embedded = false,
  navigate,
}) {
  const [health, setHealth] = useState(null);
  const [districts, setDistricts] = useState([]);
  const [selectedDistrict, setSelectedDistrict] = useState(initialDistrict);
  const [dateMode, setDateMode] = useState('today'); // 'today' | 'tomorrow' | 'all' | 'custom'
  const [customDate, setCustomDate] = useState('');
  const [platform, setPlatform] = useState('all'); // 'all' | 'bms' | 'district'
  const [language, setLanguage] = useState('all');
  const [format, setFormat] = useState('all');
  const [movieFilter, setMovieFilter] = useState('');
  const [theatreFilter, setTheatreFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('earliest');
  const [activeTab, setActiveTab] = useState(initialTab); // 'showtimes' | 'movies' | 'theatres'
  const [page, setPage] = useState(1);

  const [showtimesRes, setShowtimesRes] = useState(null);
  const [moviesRes, setMoviesRes] = useState(null);
  const [theatresRes, setTheatresRes] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const tableSectionRef = useRef(null);

  useEffect(() => {
    setSelectedDistrict(initialDistrict || '');
    setPage(1);
  }, [initialDistrict]);

  const effectiveDate = useMemo(() => {
    if (dateMode === 'custom' && customDate) return customDate;
    if (dateMode === 'all') return 'all';
    return dateMode;
  }, [dateMode, customDate]);

  const loadSummary = useCallback(async () => {
    try {
      const [h, d] = await Promise.all([getKeralaHealth(), getKeralaDistricts()]);
      setHealth(h);
      setDistricts(d.data ?? []);
    } catch {
      // Keep existing summary on transient error
    }
  }, []);

  const loadData = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else if (!showtimesRes) setLoading(true);
    setErrorMsg('');

    try {
      const commonParams = {
        district: selectedDistrict || undefined,
        platform: platform !== 'all' ? platform : undefined,
        language: language !== 'all' ? language : undefined,
        format: format !== 'all' ? format : undefined,
        q: searchQuery.trim() || undefined,
      };

      const [sh, mv, th] = await Promise.all([
        getKeralaShowtimes({
          ...commonParams,
          date: effectiveDate,
          movie: movieFilter || undefined,
          theatre: theatreFilter || undefined,
          sort: sortBy,
          page,
          limit: 30,
          includeExpired: true,
        }),
        getKeralaMovies({
          ...commonParams,
          limit: 24,
          includeExpired: true,
        }),
        getKeralaTheatres({
          ...commonParams,
          limit: 24,
          includeExpired: true,
        }),
      ]);

      setShowtimesRes(sh);
      setMoviesRes(mv);
      setTheatresRes(th);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to refresh live Kerala data right now.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedDistrict, effectiveDate, platform, language, format, movieFilter, theatreFilter, searchQuery, sortBy, page]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  // Auto-refresh every 5 minutes without wiping UI state
  useEffect(() => {
    const id = window.setInterval(() => {
      loadSummary();
      loadData(true);
    }, 300_000);
    return () => window.clearInterval(id);
  }, [loadSummary, loadData]);

  const showtimeRows = showtimesRes?.data ?? [];
  const pagination = showtimesRes?.pagination ?? { page: 1, limit: 30, total: 0, totalPages: 1 };
  const facets = showtimesRes?.facets ?? { languages: [], formats: [], dates: [] };
  const meta = showtimesRes?.meta ?? {};
  const freshness = health?.dataFreshness ?? meta?.dataFreshness;

  const focusShowtimesForMovie = (movie) => {
    setMovieFilter(String(movie.id));
    setTheatreFilter('');
    setActiveTab('showtimes');
    setPage(1);
    tableSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const focusShowtimesForTheatre = (theatre) => {
    setTheatreFilter(String(theatre.id));
    setMovieFilter('');
    setActiveTab('showtimes');
    setPage(1);
    tableSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const resetAllFilters = () => {
    setMovieFilter('');
    setTheatreFilter('');
    setPlatform('all');
    setLanguage('all');
    setFormat('all');
    setSearchQuery('');
    setSortBy('earliest');
    setDateMode('today');
    setCustomDate('');
    setPage(1);
  };

  return (
    <div className="kerala-live-dashboard" ref={tableSectionRef}>
      {/* A. Kerala Movies Dashboard Summary */}
      {!embedded && (
        <section className="stitch-shell">
          <div className="stitch-hero">
            <div className="stitch-hero-content">
              <span className="stitch-kicker">
                LIVE KERALA CINEMA DATA · BOOKMYSHOW + DISTRICT BY ZOMATO · IST (ASIA/KOLKATA)
              </span>
              <h1>
                All 14 Kerala districts, <em>live showtimes.</em>
              </h1>
              <p>
                Compare real BookMyShow and District by Zomato showtimes across Kerala with separate platform attribution, today &amp; tomorrow IST schedules, pricing, and direct booking links.
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="stitch-section">
        <div className="movie-detail-panel">
          <div className="kerala-dash-header">
            <div>
              <span className="editorial-kicker">
                {selectedDistrict
                  ? `Kerala Live · ${districts.find((d) => d.slug === selectedDistrict)?.name || selectedDistrict}`
                  : 'Kerala Statewide Live Index (14 Districts)'}
              </span>
              <h2 style={{ margin: '6px 0 4px' }}>
                {embedded
                  ? (initialTab === 'movies'
                    ? 'Live Kerala Movies'
                    : initialTab === 'theatres'
                      ? 'Live Kerala Theatres'
                      : 'Unified BookMyShow & District Showtimes')
                  : 'Kerala Live Cinema Overview'}
              </h2>
              <div className="kerala-source-timestamps">
                <span>
                  <strong>BookMyShow:</strong>{' '}
                  {health?.sources?.bookmyshow?.lastUpdatedAt
                    ? `Updated ${minutesAgo(health.sources.bookmyshow.lastUpdatedAt)}`
                    : 'Synced'}
                </span>
                <span>·</span>
                <span>
                  <strong>District by Zomato:</strong>{' '}
                  {health?.sources?.district?.lastUpdatedAt
                    ? `Updated ${minutesAgo(health.sources.district.lastUpdatedAt)}`
                    : 'Synced'}
                </span>
                {freshness && (
                  <>
                    <span>·</span>
                    <span className={`kerala-freshness-badge ${freshness.status === 'stale' ? 'is-stale' : 'is-fresh'}`}>
                      {freshness.status === 'stale'
                        ? `Stale (${freshness.ageMinutes}m old)`
                        : `Fresh (${freshness.ageMinutes}m ago)`}
                    </span>
                  </>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  loadSummary();
                  loadData(true);
                }}
                disabled={refreshing}
              >
                <RefreshCw size={14} className={refreshing ? 'spin' : ''} />{' '}
                {refreshing ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
          </div>

          {freshness?.status === 'stale' && (
            <div className="kerala-stale-banner" role="status">
              <AlertTriangle size={15} />
              <span>
                Latest collection is {freshness.ageMinutes} minutes old. Displaying last verified BookMyShow and District records.
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="kerala-stale-banner" role="alert">
              <AlertTriangle size={15} />
              <span>{errorMsg} (Showing previously loaded records.)</span>
            </div>
          )}

          {health?.counts && (
            <div className="kerala-metrics-grid">
              <div className="kerala-metric-card">
                <span className="kerala-metric-label">Districts Covered</span>
                <strong className="kerala-metric-value">
                  {health.counts.districtsCovered} / {health.counts.districtsConfigured}
                </strong>
              </div>
              <div className="kerala-metric-card">
                <span className="kerala-metric-label">Active Movies</span>
                <strong className="kerala-metric-value">{health.counts.activeMovies}</strong>
              </div>
              <div className="kerala-metric-card">
                <span className="kerala-metric-label">Active Theatres</span>
                <strong className="kerala-metric-value">{health.counts.activeTheatres}</strong>
              </div>
              <div className="kerala-metric-card">
                <span className="kerala-metric-label">Today ({health.todayDate})</span>
                <strong className="kerala-metric-value">{health.counts.todayShowtimes}</strong>
              </div>
              <div className="kerala-metric-card">
                <span className="kerala-metric-label">Tomorrow ({health.tomorrowDate})</span>
                <strong className="kerala-metric-value">{health.counts.tomorrowShowtimes}</strong>
              </div>
              <div className="kerala-metric-card">
                <span className="kerala-metric-label">BMS / District Slots</span>
                <strong className="kerala-metric-value">
                  {health.counts.bmsShowtimes} / {health.counts.districtShowtimes}
                </strong>
              </div>
            </div>
          )}

          {/* B. 14-District Quick Navigation */}
          {!embedded && districts.length > 0 && (
            <div className="kerala-district-pills" role="group" aria-label="Select Kerala district">
              <button
                type="button"
                className={`movie-detail-filter-pill ${selectedDistrict === '' ? 'is-active' : ''}`}
                onClick={() => {
                  setSelectedDistrict('');
                  setPage(1);
                }}
              >
                All 14 Districts
              </button>
              {districts.map((d) => (
                <button
                  key={d.slug}
                  type="button"
                  className={`movie-detail-filter-pill ${selectedDistrict === d.slug ? 'is-active' : ''}`}
                  onClick={() => {
                    setSelectedDistrict(d.slug);
                    setPage(1);
                  }}
                >
                  {d.name} ({d.showtimesCount})
                </button>
              ))}
            </div>
          )}

          {/* View Tabs */}
          <div className="kerala-tabs-row">
            {!embedded && (
              <div className="movie-detail-filter-bar" role="tablist" aria-label="Kerala views">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'showtimes'}
                  className={`movie-detail-filter-pill ${activeTab === 'showtimes' ? 'is-active' : ''}`}
                  onClick={() => setActiveTab('showtimes')}
                >
                  <Ticket size={14} /> Showtimes ({pagination.total})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'movies'}
                  className={`movie-detail-filter-pill ${activeTab === 'movies' ? 'is-active' : ''}`}
                  onClick={() => setActiveTab('movies')}
                >
                  <Film size={14} /> Movies ({moviesRes?.pagination?.total ?? 0})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'theatres'}
                  className={`movie-detail-filter-pill ${activeTab === 'theatres' ? 'is-active' : ''}`}
                  onClick={() => setActiveTab('theatres')}
                >
                  <MapPin size={14} /> Theatres ({theatresRes?.pagination?.total ?? 0})
                </button>
              </div>
            )}

            {/* F. Today / Tomorrow / Date Selector (IST) */}
            <div className="movie-detail-filter-bar" role="group" aria-label="Date selection (IST)">
              <button
                type="button"
                className={`movie-detail-filter-pill ${dateMode === 'today' ? 'is-active' : ''}`}
                onClick={() => {
                  setDateMode('today');
                  setPage(1);
                }}
              >
                <CalendarDays size={13} /> Today{meta.todayDate ? ` (${formatDateBadge(meta.todayDate)})` : ''}
              </button>
              <button
                type="button"
                className={`movie-detail-filter-pill ${dateMode === 'tomorrow' ? 'is-active' : ''}`}
                onClick={() => {
                  setDateMode('tomorrow');
                  setPage(1);
                }}
              >
                Tomorrow{meta.tomorrowDate ? ` (${formatDateBadge(meta.tomorrowDate)})` : ''}
              </button>
              <button
                type="button"
                className={`movie-detail-filter-pill ${dateMode === 'all' ? 'is-active' : ''}`}
                onClick={() => {
                  setDateMode('all');
                  setPage(1);
                }}
              >
                All Active Dates
              </button>
              <input
                type="date"
                aria-label="Select specific date"
                className="kerala-date-input"
                value={customDate}
                onChange={(e) => {
                  setCustomDate(e.target.value);
                  setDateMode(e.target.value ? 'custom' : 'today');
                  setPage(1);
                }}
              />
            </div>
          </div>

          {/* G & H. Filters & Sorting */}
          <div className="filter-bar kerala-filter-bar">
            <div className="filter-scroll">
              <div className="kerala-search-box">
                <Search size={14} />
                <input
                  type="search"
                  placeholder="Search movie or theatre…"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Search movies or theatres"
                />
              </div>

              {!embedded && (
                <select
                  value={selectedDistrict}
                  onChange={(e) => {
                    setSelectedDistrict(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter by district"
                >
                  <option value="">All Districts (14)</option>
                  {districts.map((d) => (
                    <option key={d.slug} value={d.slug}>
                      {d.name} ({d.showtimesCount})
                    </option>
                  ))}
                </select>
              )}

              <select
                value={platform}
                onChange={(e) => {
                  setPlatform(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by platform"
              >
                <option value="all">All Platforms</option>
                <option value="bms">BookMyShow</option>
                <option value="district">District by Zomato</option>
              </select>

              <select
                value={language}
                onChange={(e) => {
                  setLanguage(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by language"
              >
                <option value="all">All Languages</option>
                {(facets.languages ?? []).map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>

              <select
                value={format}
                onChange={(e) => {
                  setFormat(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by format"
              >
                <option value="all">All Formats</option>
                {(facets.formats ?? []).map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value);
                  setPage(1);
                }}
                aria-label="Sort showtimes"
              >
                <option value="earliest">Sort: Earliest showtime</option>
                <option value="latest">Sort: Latest showtime</option>
                <option value="price_asc">Sort: Lowest price</option>
                <option value="price_desc">Sort: Highest price</option>
                <option value="movie">Sort: Movie name</option>
                <option value="theatre">Sort: Theatre name</option>
              </select>

              {(movieFilter || theatreFilter || platform !== 'all' || language !== 'all' || format !== 'all' || searchQuery) && (
                <button type="button" className="secondary-button" onClick={resetAllFilters}>
                  Reset
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <p className="directory-note" style={{ marginTop: 16 }}>
              Loading live Kerala cinema records…
            </p>
          ) : activeTab === 'showtimes' ? (
            /* E. Showtime Interface Table */
            showtimeRows.length === 0 ? (
              <div className="empty-state" style={{ marginTop: 16 }}>
                <Clock size={22} />
                <h3>No matching showtimes</h3>
                <p>No active showtimes matched your current date, district, or platform filters.</p>
                <button type="button" className="primary-button" onClick={resetAllFilters}>
                  Reset filters
                </button>
              </div>
            ) : (
              <>
                <div className="kerala-table-wrap">
                  <table className="kerala-showtime-table">
                    <thead>
                      <tr>
                        <th>Movie</th>
                        <th>Date</th>
                        <th>Time</th>
                        <th>Screen</th>
                        <th>Format</th>
                        <th>Sound</th>
                        <th>Price</th>
                        <th>Platform</th>
                      </tr>
                    </thead>
                    <tbody>
                      {showtimeRows.map((row) => (
                        <tr key={`${row.platform}-${row.id}`}>
                          <td>
                            <div className="kerala-cell-movie">
                              <strong>{row.movieTitle}</strong>
                              <span className="kerala-cell-sub">
                                {row.theatreName} · {row.districtName} · {row.language}
                              </span>
                            </div>
                          </td>
                          <td>{formatDateBadge(row.showDate)}</td>
                          <td className="kerala-cell-time">{row.showTime}</td>
                          <td className={row.screenInformationStatus === 'available' ? '' : 'kerala-cell-muted'}>
                            {row.screen || 'Not provided by source'}
                          </td>
                          <td>
                            <span className="movie-detail-spec-chip">{row.format}</span>
                          </td>
                          <td className={row.soundFormat ? '' : 'kerala-cell-muted'}>
                            {row.soundFormat || 'Not specified'}
                          </td>
                          <td className="kerala-cell-price">{formatPriceLabel(row.price, row.priceMax)}</td>
                          <td>
                            <div className="kerala-cell-platform">
                              <span className={`kerala-platform-badge is-${row.platform}`}>
                                {row.platform === 'bms' ? 'BookMyShow' : 'District'}
                              </span>
                              {isValidHttpUrl(row.bookingUrl) ? (
                                <a
                                  href={row.bookingUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="kerala-book-link"
                                  title={`Open ${row.platformName} booking page`}
                                >
                                  Book <ExternalLink size={12} />
                                </a>
                              ) : (
                                <span className="kerala-cell-muted">Link N/A</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {pagination.totalPages > 1 && (
                  <div className="pagination-bar" style={{ marginTop: 16 }}>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={pagination.page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </button>
                    <span>
                      Page {pagination.page} of {pagination.totalPages} ({pagination.total} showtimes)
                    </span>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={pagination.page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                )}
              </>
            )
          ) : activeTab === 'movies' ? (
            /* C. Movie Listings */
            <div className="kerala-cards-grid">
              {mergeMovieCatalogs([], moviesRes?.data ?? []).map((mv) => (
                <article className="kerala-entity-card" key={`kmv-${mv.id}`}>
                  <MoviePosterImage movie={mv} className="kerala-entity-poster" />
                  <div className="kerala-entity-body">
                    <h3>{mv.title}</h3>
                    {mv.status === 'advance_booking' && (
                      <span className="kerala-platform-badge is-district" style={{ alignSelf: 'flex-start', marginBottom: 4 }}>
                        Advance Booking{mv.minShowDate ? ` · From ${formatDateBadge(mv.minShowDate)}` : ''}
                      </span>
                    )}
                    <p className="kerala-cell-sub">
                      {(mv.languages?.length ?? 0) > 1 ? 'Multi Lang' : (mv.languages ?? [mv.language]).join(', ')}
                      {mv.genres?.length ? ` · ${mv.genres.slice(0, 2).join(', ')}` : ''}
                    </p>
                    <div className="kerala-entity-stats">
                      <span>{mv.activeDistrictsCount} districts</span>
                      <span>·</span>
                      <span>{mv.activeTheatresCount} theatres</span>
                      <span>·</span>
                      <span>{mv.activeShowtimesCount} shows</span>
                    </div>
                    <div className="kerala-entity-formats">
                      {(mv.formats ?? []).map((fmt) => (
                        <span key={fmt} className="movie-detail-spec-chip">{fmt}</span>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="primary-button"
                      style={{ marginTop: 10, width: '100%' }}
                      onClick={() => focusShowtimesForMovie(mv)}
                    >
                      View showtimes
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            /* D. Theatre Listings */
            <div className="kerala-theatres-grid">
              {(theatresRes?.data ?? []).map((th) => (
                <article className="movie-detail-theatre-card" key={`kth-${th.id}`}>
                  <div className="movie-detail-theatre-head">
                    <div>
                      <div className="movie-detail-theatre-district">
                        <MapPin size={14} />
                        <span>{th.districtName} · {th.city}</span>
                      </div>
                      <h3>{th.name}</h3>
                      {th.address && <p className="movie-detail-theatre-address">{th.address}</p>}
                    </div>
                  </div>
                  <div className="kerala-entity-stats" style={{ marginTop: 8 }}>
                    <span>{th.activeMoviesCount} movies</span>
                    <span>·</span>
                    <span>{th.activeShowtimesCount} showtimes</span>
                    {th.bmsShowtimesCount > 0 && (
                      <>
                        <span>·</span>
                        <span className="kerala-platform-badge is-bms">BookMyShow ({th.bmsShowtimesCount})</span>
                      </>
                    )}
                    {th.districtShowtimesCount > 0 && (
                      <>
                        <span>·</span>
                        <span className="kerala-platform-badge is-district">District ({th.districtShowtimesCount})</span>
                      </>
                    )}
                  </div>
                  {th.formats?.length > 0 && (
                    <div className="kerala-entity-formats" style={{ marginTop: 8 }}>
                      {th.formats.map((fmt) => (
                        <span key={fmt} className="movie-detail-spec-chip">{fmt}</span>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    className="secondary-button"
                    style={{ marginTop: 12 }}
                    onClick={() => focusShowtimesForTheatre(th)}
                  >
                    View theatre showtimes
                  </button>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
