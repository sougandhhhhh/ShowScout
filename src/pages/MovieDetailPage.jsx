import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ArrowUpRight, CalendarDays, List, Map as MapIcon, MapPin, Play, Star, Ticket } from 'lucide-react';
import { MoviePosterImage } from '../components/MoviePosterImage.jsx';
import { ShowtimeTile } from '../components/ShowtimeTile.jsx';
import { getKeralaMovieDetail, getKeralaMovies, getMovieDetail, getMovies } from '../api.ts';
import { districtLabel, resolveDistrictQuery } from '../regions.js';
import { updateSeoMetadata } from '../seo.js';
import { findKeralaMovieRecord, findKeralaMovieRecords, mapKeralaMovieRecord, mapKeralaShowtimesToTheatres, mergeTheatreCatalogs } from '../movieShowtimes.js';
import { minutesAgo } from '@showscout/shared';
import { PALETTE, formatDateDDMMYY, formatShowTime, formatSourceLabel, googleMapsUrl, isFutureReleaseDate, mapStatusToAvailability } from '../uiHelpers.js';

function localLink(navigate, url) {
  return (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(url);
  };
}

function formatDateChipLabel(isoDate) {
  if (!isoDate) return '';
  const parsed = new Date(`${isoDate}T00:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return formatDateDDMMYY(isoDate);
  const weekday = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short' }).format(parsed);
  return `${weekday} · ${formatDateDDMMYY(isoDate)}`;
}

function officialTrailerUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    const supportedHosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtu.be'];
    if (url.protocol !== 'https:' || !supportedHosts.includes(url.hostname.toLowerCase())) return '';
    if (url.hostname.toLowerCase().endsWith('youtu.be')) return url.pathname.length > 1 ? url.href : '';
    if (url.pathname === '/watch') return url.searchParams.has('v') ? url.href : '';
    return /^\/(embed|shorts)\/[^/]+/.test(url.pathname) ? url.href : '';
  } catch {
    return '';
  }
}

export default function MovieDetailPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, movieSlug, liveMovies = [], SiteHeader, SiteFooter, NotFoundPage, VenueCardSkeleton, MapView, ShowDrawer, resolveUiMovieStatus, formatDateDDMMYY, getTodayIstIso, normalizeDateIso }) {
  const [movie, setMovie] = useState(() => liveMovies.find((item) => item.slug === movieSlug || item.id === movieSlug) ?? null);
  const [details, setDetails] = useState(null);
  const [dates, setDates] = useState([]);
  const [theatres, setTheatres] = useState([]);
  const [selectedDate, setSelectedDate] = useState('all');
  const [selectedLanguage, setSelectedLanguage] = useState('All');
  const [selectedFormat, setSelectedFormat] = useState('All');
  const [viewMode, setViewMode] = useState('list');
  const [posterTilt, setPosterTilt] = useState({ rx: 0, ry: 0 });
  const [selectedShow, setSelectedShow] = useState(null);
  const [toast, setToast] = useState('');
  const [status, setStatus] = useState('loading');
  const [showtimeError, setShowtimeError] = useState('');
  const [showtimesLoading, setShowtimesLoading] = useState(true);
  const selectedDistrict = resolveDistrictQuery(city);

  function handlePosterMove(event) {
    if (typeof window === 'undefined' || !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    setPosterTilt({ rx: +(y * -8).toFixed(2), ry: +(x * 8).toFixed(2) });
  }

  function notify(message) {
    setToast(message);
    window.clearTimeout(notify.t);
    notify.t = window.setTimeout(() => setToast(''), 2400);
  }

  useEffect(() => {
    let active = true;
    const preloaded = liveMovies.find((item) => item.slug === movieSlug || item.id === movieSlug) ?? null;
    if (preloaded) setMovie(preloaded);
    setStatus(preloaded ? 'ready' : 'loading');
    setDetails(null);
    setDates([]);
    setTheatres([]);
    setSelectedDate('all');
    setShowtimeError('');
    setSelectedLanguage('All');
    setSelectedFormat('All');
    setShowtimesLoading(true);
    async function loadMovie() {
      const [legacyResponse, movieCatalog] = await Promise.all([
        getMovieDetail(movieSlug).catch(() => null),
        getKeralaMovies({ limit: 200 }).catch(() => null),
      ]);
      const keralaMovie = findKeralaMovieRecord(movieCatalog?.data ?? [], { slug: movieSlug, id: movieSlug });
      const legacyMovie = legacyResponse?.data?.source === 'demo' || legacyResponse?.data?.dataQuality === 'demo' ? null : legacyResponse?.data;
      let movieData = legacyMovie ?? preloaded ?? (keralaMovie ? mapKeralaMovieRecord(keralaMovie) : null);

      if (!movieData) {
        try {
          const fallback = await getMovies();
          movieData = fallback.meta?.source === 'demo' ? null : fallback.data.find((item) => item.source !== 'demo' && item.dataQuality !== 'demo' && (item.slug === movieSlug || item.id === movieSlug)) ?? null;
        } catch {
          movieData = null;
        }
      }

      if (!active) return;
      if (!movieData) {
        setStatus('missing');
        setShowtimesLoading(false);
        return;
      }
      setMovie(movieData);
      setDetails(legacyResponse?.details ?? null);

      try {
        if (!movieCatalog) {
          if (!active) return;
          setShowtimeError('Live showtimes could not be loaded. Please try again shortly.');
          setStatus('ready');
          setShowtimesLoading(false);
          return;
        }
        const matchedMovies = findKeralaMovieRecords(movieCatalog?.data ?? [], movieData);
        if (!matchedMovies.length) {
          if (!active) return;
          setShowtimeError('Live showtimes are not available for this title yet.');
          setStatus('ready');
          setShowtimesLoading(false);
          return;
        }

        const query = { district: selectedDistrict ?? undefined, date: 'all', includeExpired: true, limit: 200 };
        const showtimePages = await Promise.all(matchedMovies.map(async (matchedMovie) => {
          const firstPage = await getKeralaMovieDetail(matchedMovie.id, { ...query, page: 1 });
          const totalPages = Math.max(1, Number(firstPage.pagination?.totalPages) || 1);
          const remainingPages = await Promise.all(
            Array.from({ length: totalPages - 1 }, (_, index) =>
              getKeralaMovieDetail(matchedMovie.id, { ...query, page: index + 2 }),
            ),
          );
          return [
            ...(firstPage.data?.showtimes ?? []),
            ...remainingPages.flatMap((page) => page.data?.showtimes ?? []),
          ];
        }));
        const showtimes = [...new Map(
          showtimePages.flat().map((show) => [`${show.platform}-${show.id}`, show]),
        ).values()];
        const mapped = mapKeralaShowtimesToTheatres(showtimes, legacyResponse?.theatres ?? []);
        if (!active) return;
        setDates([...new Set([getTodayIstIso(), ...mapped.dates.filter((date) => date >= getTodayIstIso())])].sort());
        const requestedDate = new URLSearchParams(window.location.search).get('date');
        const today = getTodayIstIso();
        setSelectedDate(/^\d{4}-\d{2}-\d{2}$/.test(requestedDate ?? '') ? requestedDate : today);
        setTheatres(mapped.theatres);
        setStatus('ready');
        setShowtimesLoading(false);
      } catch {
        if (!active) return;
        setShowtimeError('Live showtimes could not be loaded. Please try again shortly.');
        setStatus('ready');
        setShowtimesLoading(false);
      }
    }

    void loadMovie();
    return () => { active = false; };
  }, [movieSlug, selectedDistrict]);

  useEffect(() => { updateSeoMetadata(`/movies/${movieSlug}`, movie); }, [movieSlug, movie]);

  useEffect(() => {
    const restoreDate = () => {
      const date = new URLSearchParams(window.location.search).get('date');
      setSelectedDate(/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? date : getTodayIstIso());
    };
    window.addEventListener('popstate', restoreDate);
    return () => window.removeEventListener('popstate', restoreDate);
  }, []);

  const cityTheatres = useMemo(() => {
    if (!selectedDistrict) return [];
    return theatres.filter((theatre) => resolveDistrictQuery(theatre.district) === selectedDistrict);
  }, [theatres, selectedDistrict]);

  const availableLanguages = useMemo(() => {
    const langs = new Set();
    for (const theatre of cityTheatres) {
      for (const show of theatre.shows ?? []) {
        if (show.language) langs.add(show.language);
      }
    }
    return [...langs].sort((a, b) => a.localeCompare(b));
  }, [cityTheatres]);

  const availableFormats = useMemo(() => {
    const fmts = new Set();
    for (const theatre of cityTheatres) {
      for (const show of theatre.shows ?? []) {
        const label = show.formatRaw || show.format;
        if (label) fmts.add(label);
      }
    }
    return [...fmts].sort((a, b) => a.localeCompare(b));
  }, [cityTheatres]);

  const dateFilteredTheatres = useMemo(() => {
    return cityTheatres
      .map((theatre) => {
        const shows = (theatre.shows ?? []).filter(
          (show) =>
            (selectedDate === 'all' || String(show.startsAt ?? '').slice(0, 10) === selectedDate) &&
            (selectedLanguage === 'All' || show.language === selectedLanguage) &&
            (selectedFormat === 'All' || (show.formatRaw || show.format) === selectedFormat || show.formatSlug === selectedFormat),
        );
        return shows.length ? { ...theatre, shows } : null;
      })
      .filter(Boolean);
  }, [cityTheatres, selectedDate, selectedLanguage, selectedFormat]);

  const visibleTheatres = dateFilteredTheatres;

  if (!movie && status === 'missing') return <NotFoundPage navigate={navigate} />;

  const poster = movie?.posterUrl || details?.posterUrl || '';
  const trailerUrl = officialTrailerUrl(details?.trailerUrl);
  const backdrop = details?.backdropUrl || poster;
  const languages = movie?.languages?.length ? movie.languages : movie?.language ? [movie.language] : [];
  const genres = movie?.genres?.length ? movie.genres : details?.genres ?? [];
  const runtime = movie?.runtimeMinutes || details?.runtimeMinutes || null;
  const ratingValue = typeof movie?.voteAverage === 'number' && movie.voteAverage > 0
    ? movie.voteAverage
    : typeof details?.rating === 'number' && details.rating > 0
      ? details.rating
      : null;
  const ratingSource = movie?.ratingSource || details?.ratingSource || 'imdb';
  const voteCount = movie?.voteCount || details?.voteCount || null;
  const synopsis = movie?.synopsis || details?.synopsis || 'Synopsis information has not been supplied for this film.';
  const cast = details?.cast ?? [];

  return (
    <div className={`app stitch-page movie-detail-screen ${theme}`}>
      <SiteHeader path="/movies" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell">
          <div className="movie-detail-hero">
            {backdrop && <div className="movie-detail-backdrop" style={{ backgroundImage: `url(${backdrop})` }} aria-hidden="true" />}
            <div className="movie-detail-hero-grid">
              <div
                className="movie-detail-poster-wrap detail-poster-tilt"
                style={{ transform: `perspective(700px) rotateX(${posterTilt.rx}deg) rotateY(${posterTilt.ry}deg)` }}
                onMouseMove={handlePosterMove}
                onMouseLeave={() => setPosterTilt({ rx: 0, ry: 0 })}
              >
                <MoviePosterImage movie={{ ...movie, posterUrl: poster }} className="movie-detail-poster" loading="eager" />
              </div>
              <div className="movie-detail-summary">
                <div className="movie-detail-badges">
                  {movie && (() => {
                    const detailStatus = resolveUiMovieStatus(movie, dates.filter((date) => theatres.some((theatre) => theatre.shows.some((show) => show.date === date))), theatres);
                    const statusLabel = detailStatus === 'advance_booking'
                      ? 'Advance Booking'
                      : detailStatus === 'upcoming'
                        ? 'Coming soon'
                        : 'Now showing';
                    const statusClass = detailStatus === 'advance_booking'
                      ? 'is-upcoming'
                      : detailStatus === 'upcoming'
                        ? 'is-upcoming'
                        : 'is-live';
                    return (
                      <span className={`movie-detail-status ${statusClass}`}>
                        {statusLabel}
                      </span>
                    );
                  })()}
                  {ratingValue !== null && (
                    <span className="movie-detail-rating-pill">
                      <Star size={14} fill="currentColor" />
                      <strong>{ratingValue.toFixed(1)}</strong>
                      <span>{ratingSource === 'imdb' ? 'IMDb' : 'TMDB'}{voteCount ? ` · ${voteCount.toLocaleString('en-IN')}` : ''}</span>
                    </span>
                  )}
                  {details?.rottenTomatoes && <span className="movie-detail-critic-pill">RT {details.rottenTomatoes}%</span>}
                  {details?.metacritic && <span className="movie-detail-critic-pill">Metacritic {details.metacritic}</span>}
                </div>

                <h1>{movie?.title ?? 'Loading movie details…'}</h1>
                {details?.tagline && <p className="movie-detail-tagline">“{details.tagline}”</p>}

                <div className="movie-detail-facts">
                  {movie?.certification && <span className="movie-cert-badge">{movie.certification}</span>}
                  {languages.length > 0 && <span>{languages.join(' · ')}</span>}
                  {movie?.releaseDate && (
                    <span>
                      {isFutureReleaseDate(movie.releaseDate) ? 'Releases' : 'Released'} {formatDateDDMMYY(movie.releaseDate)}
                    </span>
                  )}
                  {runtime && <span>{runtime} min</span>}
                  {details?.director && <span>Directed by {details.director}</span>}
                </div>

                {genres.length > 0 && (
                  <div className="movie-detail-genres">
                    {genres.map((genre) => <span key={genre} className="movie-detail-genre-chip">{genre}</span>)}
                  </div>
                )}

                <p className="movie-detail-synopsis">{synopsis}</p>

                <div className="movie-detail-actions">
                  {theatres.length > 0 && (
                    <a className="movie-detail-primary-btn" href="#running-theatres">
                      <CalendarDays size={16} />
                      <span>See showtimes ({theatres.length})</span>
                    </a>
                  )}
                  {trailerUrl && (
                    <a className="movie-detail-secondary-btn" href={trailerUrl} target="_blank" rel="noopener noreferrer" aria-label={`Watch the official trailer for ${movie?.title ?? 'this movie'}`}>
                      <Play size={15} />
                      <span>Watch official trailer</span>
                      <ArrowUpRight size={14} />
                    </a>
                  )}
                  <a className="movie-detail-secondary-btn" href="/theatres" onClick={localLink(navigate, '/theatres')}>
                    <span>All Kerala theatres</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {(cast.length > 0 || details?.awards) && (
          <section className="stitch-shell movie-detail-credits-section">
            <div className="movie-detail-panel">
              {cast.length > 0 && (
                <>
                  <h2>Cast &amp; Credits</h2>
                  <div className="movie-detail-cast-grid">
                    {cast.map((member) => (
                      <div key={`${member.name}-${member.character ?? ''}`} className="movie-detail-cast-card">
                        <strong>{member.name}</strong>
                        {member.character && <span>as {member.character}</span>}
                      </div>
                    ))}
                  </div>
                </>
              )}
              {details?.awards && <p className="movie-detail-awards">Recognition: {details.awards}</p>}
            </div>
          </section>
        )}

        {movie && (
          <section id="running-theatres" className="stitch-shell movie-detail-screenings-section">
            <div className="movie-detail-section-head">
              <div>
                <h2>Running in Kerala theatres</h2>
                <p role="status" aria-live="polite">
                  {showtimesLoading
                    ? 'Loading showtimes…'
                    : showtimeError
                    ? showtimeError
                    : visibleTheatres.length > 0
                    ? `${visibleTheatres.length} ${visibleTheatres.length === 1 ? 'theatre' : 'theatres'} with scheduled shows`
                    : `No showtimes found for ${selectedDate === getTodayIstIso() ? 'today' : selectedDate} in ${districtLabel(city)}.`}
                </p>
              </div>
              {!showtimesLoading && visibleTheatres.length > 0 && (
                <div className="view-toggle" role="tablist" aria-label="Theatre view mode">
                  <button type="button" role="tab" aria-selected={viewMode === 'list'} className={viewMode === 'list' ? 'active' : ''} onClick={() => setViewMode('list')}>
                    <List size={14} /> List
                  </button>
                  <button type="button" role="tab" aria-selected={viewMode === 'map'} className={viewMode === 'map' ? 'active' : ''} onClick={() => setViewMode('map')}>
                    <MapIcon size={14} /> Map
                  </button>
                </div>
              )}
            </div>

            {showtimesLoading ? (
              <div className="stitch-theatre-grid" role="status" aria-label="Loading theatre showtimes">
                {Array.from({ length: 6 }, (_, idx) => <VenueCardSkeleton key={idx} />)}
              </div>
            ) : (
              <>
                {dates.length > 0 && (
                  <div className="movie-detail-filter-bar" role="group" aria-label="Filter by date">
                    {dates.length > 1 && (
                      <button
                        type="button"
                        className={`movie-detail-filter-pill ${selectedDate === 'all' ? 'is-active' : ''}`}
                        onClick={() => setSelectedDate('all')}
                      >
                        All dates
                      </button>
                    )}
                    {dates.map((date) => (
                      <button
                        key={date}
                        type="button"
                        className={`movie-detail-filter-pill ${selectedDate === date ? 'is-active' : ''}`}
                        onClick={() => { setSelectedDate(date); const url = new URL(window.location.href); url.searchParams.set('city', city); url.searchParams.set('date', date); window.history.pushState({}, '', url); }}
                      >
                        {formatDateChipLabel(date)}
                      </button>
                    ))}
                  </div>
                )}

                {availableLanguages.length > 1 && (
                  <div className="movie-detail-filter-bar" role="group" aria-label="Filter by language">
                    <button
                      type="button"
                      className={`movie-detail-filter-pill ${selectedLanguage === 'All' ? 'is-active' : ''}`}
                      onClick={() => setSelectedLanguage('All')}
                    >
                      All languages ({availableLanguages.length})
                    </button>
                    {availableLanguages.map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        className={`movie-detail-filter-pill ${selectedLanguage === lang ? 'is-active' : ''}`}
                        onClick={() => setSelectedLanguage(lang)}
                      >
                        {lang}
                      </button>
                    ))}
                  </div>
                )}

                {availableFormats.length > 1 && (
                  <div className="movie-detail-filter-bar" role="group" aria-label="Filter by format">
                    <button
                      type="button"
                      className={`movie-detail-filter-pill ${selectedFormat === 'All' ? 'is-active' : ''}`}
                      onClick={() => setSelectedFormat('All')}
                    >
                      All formats ({availableFormats.length})
                    </button>
                    {availableFormats.map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        className={`movie-detail-filter-pill ${selectedFormat === fmt ? 'is-active' : ''}`}
                        onClick={() => setSelectedFormat(fmt)}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                )}

                {visibleTheatres.length > 0 && viewMode === 'map' && (
                  <MapView
                    theatres={visibleTheatres.map((theatre) => {
                      const priced = (theatre.shows ?? []).map((s) => s.priceFromPaise).filter((p) => p != null && p > 0);
                      const minPrice = priced.length ? Math.round(Math.min(...priced) / 100) : null;
                      return {
                        ...theatre,
                        area: theatre.address,
                        distance: theatre.district,
                        price: minPrice,
                        accent: PALETTE.cyan,
                      };
                    })}
                    city={selectedDistrict ?? city}
                    theme={theme}
                    actionLabel="Open first show"
                    onSelect={(theatre) => {
                      const firstShow = theatre.shows?.[0];
                      if (!firstShow) return;
                      setSelectedShow({
                        theatre: { ...theatre, area: theatre.address },
                        show: {
                          ...firstShow,
                          time: formatShowTime(firstShow.startsAt),
                          price: firstShow.priceFromPaise != null ? Math.round(firstShow.priceFromPaise / 100) : null,
                          availability: mapStatusToAvailability(firstShow.status),
                        },
                      });
                    }}
                  />
                )}

                {visibleTheatres.length > 0 && viewMode === 'list' && (
                  <div className="movie-detail-theatre-list">
                    {visibleTheatres.map((theatre) => {
                      const showsByDate = new Map();
                      for (const show of theatre.shows ?? []) {
                        const key = String(show.startsAt ?? '').slice(0, 10) || 'Upcoming';
                        if (!showsByDate.has(key)) showsByDate.set(key, []);
                        showsByDate.get(key).push(show);
                      }
                      const mapUrl = googleMapsUrl(theatre);
                      return (
                        <article key={theatre.id} className="movie-detail-theatre-card">
                          <div className="movie-detail-theatre-head">
                            <div>
                              <div className="movie-detail-theatre-district">
                                <MapPin size={14} />
                                <span>{districtLabel(theatre.district)}</span>
                              </div>
                              <h3>{theatre.name}</h3>
                              {theatre.address && <p className="movie-detail-theatre-address">{theatre.address}</p>}
                            </div>
                            <div className="movie-detail-theatre-meta">
                              {(theatre.formats ?? []).slice(0, 3).map((fmt) => (
                                <span key={fmt} className="movie-detail-spec-chip">{fmt}</span>
                              ))}
                              {(theatre.soundSystems ?? []).slice(0, 2).map((snd) => (
                                <span key={snd} className="movie-detail-spec-chip">{snd}</span>
                              ))}
                              <a className="movie-detail-map-link" href={mapUrl} target="_blank" rel="noopener noreferrer">
                                Map <ArrowRight size={13} />
                              </a>
                            </div>
                          </div>
                          <p className="movie-detail-data-note">
                            Source: {formatSourceLabel(theatre.source)}
                            {theatre.sourceHub ? ` (${theatre.sourceHub} hub)` : ''}
                            {theatre.lastUpdatedAt ? ` · Updated ${minutesAgo(theatre.lastUpdatedAt)}` : ''}
                          </p>

                          <div className="movie-detail-date-groups">
                            {[...showsByDate.entries()].map(([dateKey, shows]) => (
                              <div key={dateKey} className="movie-detail-date-group">
                                {selectedDate === 'all' && <div className="movie-detail-date-label">{formatDateChipLabel(dateKey)}</div>}
                                <div className="showtime-axis-scroll" role="region" aria-label={`Showtime timeline for ${theatre.name}`} tabIndex={0}>
                                  <div className="showtime-axis-labels" aria-hidden="true">{Array.from({ length: 24 }, (_, hour) => <span key={hour}>{hour === 0 ? '12 AM' : hour < 12 ? `${hour} AM` : hour === 12 ? '12 PM' : `${hour - 12} PM`}</span>)}</div>
                                <div className="ticket-stub-grid showtime-axis-grid">
                                  {shows.map((show) => {
                                    const timeLabel = formatShowTime(show.startsAt);
                                    return (
                                      <div key={show.id} style={{ gridColumn: `${Math.min(89, Number(String(show.time).slice(0, 2)) * 4 + Math.floor(Number(String(show.time).slice(3, 5)) / 15) + 1)} / span 8` }}><ShowtimeTile
                                        isPast={new Date(show.startsAt).getTime() < Date.now()}
                                        time={timeLabel}
                                        format={show.formatRaw || show.format}
                                        language={show.language}
                                        priceFromPaise={show.priceFromPaise}
                                        currency={show.currency}
                                    status={show.status}
                                    listingStatus={show.listingStatus}
                                    bookingUrl={show.bookingUrl}
                                    bookingLabel={show.source === 'bms' ? 'Book on BookMyShow' : 'Book on District'}
                                    selected={Boolean(selectedShow?.show?.id === show.id)}
                                    onClick={() => setSelectedShow({
                                      theatre: { ...theatre, area: theatre.address },
                                      show: {
                                        ...show,
                                        time: timeLabel,
                                        price: show.priceFromPaise != null && show.priceFromPaise > 0 ? Math.round(show.priceFromPaise / 100) : null,
                                        availability: mapStatusToAvailability(show.status),
                                      },
                                    })}
                                  /></div>
                                );
                              })}
                            </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </article>
                  );
                })}
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </main>
      {theatres.length > 0 && (
        <div className="mobile-sticky-cta">
          <a className="primary-button" href="#running-theatres">
            <Ticket size={16} />
            <span>See showtimes ({theatres.length} theatres)</span>
          </a>
        </div>
      )}
      {selectedShow && <ShowDrawer selected={selectedShow} activeMovie={movie} onClose={() => setSelectedShow(null)} onNotify={notify} />}
      {toast && <div className="toast" role="status">{toast}</div>}
      <SiteFooter navigate={navigate} />
    </div>
  );
}

