import React, { useEffect, useMemo, useState } from 'react';
import { Film, MapPin, Search, Star, X } from 'lucide-react';
import { MoviePosterImage } from '../components/MoviePosterImage.jsx';
import { KeralaLiveDashboard } from '../components/KeralaLiveDashboard.jsx';
import { getCityMovies, getDistrictOverview, getKeralaMovies, getMovies } from '../api.ts';
import { districtLabel, resolveDistrictQuery } from '../regions.js';
import { PUBLIC_CITIES, updateSeoMetadata } from '../seo.js';
import { findKeralaMovieRecords, mapKeralaMovieRecord, mergeMovieCatalogs } from '../movieShowtimes.js';
import { mapLiveMovies, movieLanguageLabel } from '../uiHelpers.js';

function Poster({ movie }) {
  return (
    <div className="poster" style={{ '--poster': movie.accent }}>
      <MoviePosterImage movie={movie} className="poster-image" />
    </div>
  );
}

function localLink(navigate, url) {
  return (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(url);
  };
}

export default function MoviesPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, SiteHeader, SiteFooter, MovieCardSkeleton, resolveUiMovieStatus, formatMovieCardMeta, formatDateDDMMYY }) {
  const [items, setItems] = useState([]);
  const [districtMovieIds, setDistrictMovieIds] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  const [statusFilter, setStatusFilter] = useState('all');
  const [langFilter, setLangFilter] = useState('All');
  const [genreFilter, setGenreFilter] = useState('All');
  const districtFilter = resolveDistrictQuery(city) || resolveDistrictQuery(new URLSearchParams(window.location.search).get('city')) || 'All';
  const districtHeading = districtFilter === 'All' ? 'Kerala' : districtFilter;
  const [sortBy, setSortBy] = useState('featured');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setItems([]);
    setLoadError(false);
    const district = PUBLIC_CITIES.find((item) => item.district === districtFilter)?.slug;
    const requests = [
      getMovies().catch(() => null),
      getKeralaMovies({ district, limit: 200 }).catch(() => null),
      district ? getDistrictOverview(district).catch(() => null) : Promise.resolve(null),
    ];
    Promise.all(requests).then(([legacyResponse, keralaResponse, overviewResponse]) => {
      if (!active) return;
      if (!legacyResponse && !keralaResponse) {
        setItems([]);
        setDistrictMovieIds(null);
        setLoadError(true);
        setLoading(false);
        return;
      }
      const legacyMovies = legacyResponse?.meta?.source === 'demo' ? [] : (legacyResponse?.data ?? []).filter((movie) => movie.source !== 'demo' && movie.dataQuality !== 'demo');
      const keralaMovies = Array.isArray(keralaResponse?.data) ? keralaResponse.data : [];
      setItems(mapLiveMovies(mergeMovieCatalogs(legacyMovies, keralaMovies)));
      const ids = overviewResponse?.data?.movies?.map((movie) => String(movie.id)) ?? null;
      setDistrictMovieIds(ids ? new Set(ids) : null);
      setLoading(false);
    }).catch(() => {
      if (!active) return;
      setItems([]);
      setDistrictMovieIds(null);
      setLoadError(true);
      setLoading(false);
    });
    return () => { active = false; };
  }, [districtFilter]);
  const sourceMovies = items;

  const availableLanguages = useMemo(() => {
    const set = new Set();
    for (const m of sourceMovies) {
      for (const lang of m.languages ?? (m.language ? [m.language] : [])) if (lang) set.add(lang);
    }
    return ['All', ...[...set].sort()];
  }, [sourceMovies]);

  const availableGenres = useMemo(() => {
    const set = new Set();
    for (const m of sourceMovies) {
      for (const g of m.genres ?? []) if (g) set.add(g);
    }
    return ['All', ...[...set].sort()];
  }, [sourceMovies]);

  const nowShowingCount = sourceMovies.filter((item) => resolveUiMovieStatus(item) === 'now_showing').length;
  const advanceBookingCount = sourceMovies.filter((item) => resolveUiMovieStatus(item) === 'advance_booking').length;
  const upcomingCount = sourceMovies.filter((item) => resolveUiMovieStatus(item) === 'upcoming').length;

  const visibleMovies = useMemo(() => {
    return sourceMovies
      .filter((item) => {
        const uiStatus = resolveUiMovieStatus(item);
        const matchesQuery = `${item.title} ${(item.languages ?? []).join(' ')} ${(item.genres ?? []).join(' ')}`.toLowerCase().includes(query.trim().toLowerCase());
        const matchesStatus = statusFilter === 'all' || uiStatus === statusFilter;
        const matchesDistrict = districtFilter === 'All'
          || uiStatus === 'upcoming'
          || uiStatus === 'advance_booking'
          || Number(item.activeShowtimesCount) > 0
          || !districtMovieIds
          || districtMovieIds.has(String(item.id));
        const langs = item.languages ?? (item.language ? [item.language] : []);
        const matchesLang = langFilter === 'All' || langs.includes(langFilter);
        const matchesGenre = genreFilter === 'All' || (item.genres ?? []).includes(genreFilter);
        return matchesQuery && matchesStatus && matchesDistrict && matchesLang && matchesGenre;
      })
      .sort((a, b) => {
        if (sortBy === 'rating') return (Number(b.voteAverage) || 0) - (Number(a.voteAverage) || 0);
        if (sortBy === 'title') return a.title.localeCompare(b.title);
        return 0;
      });
  }, [sourceMovies, query, statusFilter, langFilter, genreFilter, sortBy, districtFilter, districtMovieIds]);

  return (
    <div className={`app stitch-page movies-screen ${theme}`}>
      <SiteHeader path="/movies" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="movies-intro">
          <div className="movies-intro-content">
            <p className="movies-intro-location"><MapPin size={17} aria-hidden="true" /> Exploring {districtHeading}</p>
            <h1>Find a film.</h1>
            <p>Browse the movie catalogue, then choose a film to compare available showtimes.</p>
            <label className="stitch-search movies-search">
              <Search size={20} aria-hidden="true" />
              <input id="movies-dir-search" name="q" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search films, languages or genres" aria-label="Search movies, languages, or genres" />
              {query && <button type="button" className="clear-inline-btn" aria-label="Clear movie search" onClick={() => setQuery('')}><X size={18} /></button>}
            </label>
          </div>
        </section>
        <section className="stitch-section movies-results">
          <div className="filter-bar">
            <div className="stitch-filter-row" role="group" aria-label="Filter movies">
              <button type="button" className={statusFilter === 'all' ? 'active' : ''} aria-pressed={statusFilter === 'all'} onClick={() => setStatusFilter('all')}>All ({sourceMovies.length})</button>
              <button type="button" className={statusFilter === 'now_showing' ? 'active' : ''} aria-pressed={statusFilter === 'now_showing'} onClick={() => setStatusFilter('now_showing')}>Now showing ({nowShowingCount})</button>
              {advanceBookingCount > 0 && (
                <button type="button" className={statusFilter === 'advance_booking' ? 'active' : ''} aria-pressed={statusFilter === 'advance_booking'} onClick={() => setStatusFilter('advance_booking')}>Advance booking ({advanceBookingCount})</button>
              )}
              <button type="button" className={statusFilter === 'upcoming' ? 'active' : ''} aria-pressed={statusFilter === 'upcoming'} onClick={() => setStatusFilter('upcoming')}>Coming soon ({upcomingCount})</button>
              <select aria-label="Filter by language" value={langFilter} onChange={(e) => setLangFilter(e.target.value)}>
                {availableLanguages.map((lang) => <option key={lang} value={lang}>{lang === 'All' ? 'All languages' : lang}</option>)}
              </select>
              <select aria-label="Filter by genre" value={genreFilter} onChange={(e) => setGenreFilter(e.target.value)}>
                {availableGenres.map((genre) => <option key={genre} value={genre}>{genre === 'All' ? 'All genres' : genre}</option>)}
              </select>
            </div>
            <label className="sort-control">Sort by
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                <option value="featured">Featured</option>
                <option value="rating">Highest rated</option>
                <option value="title">A–Z</option>
              </select>
            </label>
          </div>

          {(langFilter !== 'All' || genreFilter !== 'All' || districtFilter !== 'All' || statusFilter !== 'all' || query.trim()) && (
            <div className="active-filters-bar">
              {query.trim() && <button type="button" className="active-filter-chip" onClick={() => setQuery('')}>&ldquo;{query.trim()}&rdquo; <X size={13} /></button>}
              {statusFilter !== 'all' && <button type="button" className="active-filter-chip" onClick={() => setStatusFilter('all')}>{statusFilter === 'advance_booking' ? 'Advance booking' : statusFilter === 'upcoming' ? 'Coming soon' : 'Now showing'} <X size={13} /></button>}
              {langFilter !== 'All' && <button type="button" className="active-filter-chip" onClick={() => setLangFilter('All')}>{langFilter} <X size={13} /></button>}
              {genreFilter !== 'All' && <button type="button" className="active-filter-chip" onClick={() => setGenreFilter('All')}>{genreFilter} <X size={13} /></button>}
            </div>
          )}

          <div className="stitch-section-heading"><div><h2>Browse movies</h2><p role="status" aria-live="polite">{loading ? 'Loading movies…' : `${visibleMovies.length} ${visibleMovies.length === 1 ? 'film' : 'films'} found`}</p><p>Some catalogue titles may not have showtimes in {districtHeading}.</p></div></div>
          <div className="stitch-movie-grid">
            {loading ? (
              Array.from({ length: 10 }, (_, idx) => <MovieCardSkeleton key={`m-skel-${idx}`} />)
            ) : (
              visibleMovies.map((item) => {
                const slug = item.slug ?? item.id;
                const detailUrl = `/movies/${encodeURIComponent(slug)}`;
                const uiStatus = resolveUiMovieStatus(item);
                return (
                  <a className="stitch-movie-card" id={`movie-${slug}`} key={item.id ?? item.title} href={detailUrl} onClick={localLink(navigate, detailUrl)}>
                    <Poster movie={item} />
                    <div className="stitch-movie-meta">
                      <span className="movie-title-line">{item.title}</span>
                      <strong>
                        {item.source === 'demo'
                          ? `${movieLanguageLabel(item)} · Demo`
                          : uiStatus === 'advance_booking'
                            ? `Advance Booking${item.releaseDate ? ` · ${formatDateDDMMYY(item.releaseDate)}` : ''}`
                            : uiStatus === 'upcoming'
                              ? `${movieLanguageLabel(item)} · ${item.releaseDate ? formatDateDDMMYY(item.releaseDate) : 'Upcoming'}`
                              : formatMovieCardMeta(movieLanguageLabel(item), item.genres, item.genre || 'In theatres')}
                      </strong>
                      <span>
                        <span className="rating"><Star size={12} fill="currentColor" /> {item.voteAverage ? Number(item.voteAverage).toFixed(1) : '—'}</span>
                        {item.certification && <span className="movie-cert-badge">{item.certification}</span>}
                        <span>{uiStatus === 'advance_booking' ? 'Advance booking →' : uiStatus === 'upcoming' ? 'Preview →' : 'Showtimes →'}</span>
                      </span>
                    </div>
                  </a>
                );
              })
            )}
          </div>
          {!loading && !visibleMovies.length && (
            <div className="empty-state">
              <Film size={22} />
              <h3>{loadError ? 'Live movie listings unavailable' : 'No matching movies'}</h3>
              <p>{loadError ? 'Could not load the current scraped movie listings. Try again shortly.' : 'Clear your filters or search for another film title.'}</p>
              <button type="button" className="primary-button" onClick={() => { setQuery(''); setStatusFilter('all'); setLangFilter('All'); setGenreFilter('All'); }}>Reset filters</button>
            </div>
          )}
        </section>
        <KeralaLiveDashboard
          initialDistrict={districtFilter === 'All' ? '' : (PUBLIC_CITIES.find((item) => item.district === districtFilter)?.slug ?? '')}
          initialTab="movies"
          embedded
          navigate={navigate}
        />
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

