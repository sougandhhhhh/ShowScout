import React, { useMemo, useState } from 'react';
import useSWR from 'swr';
import { ArrowRight, ChevronDown, MapPin, Search } from 'lucide-react';
import { getKeralaMovies } from '../api.ts';
import { MoviePosterImage } from '../components/MoviePosterImage.jsx';
import { mergeMovieCatalogs } from '../movieShowtimes.js';
import { districtLabel } from '../regions.js';

async function loadDistrictMovies(district) {
  const first = await getKeralaMovies({ district, limit: 200, page: 1 });
  const pages = await Promise.all(Array.from({ length: Math.max(0, (first.pagination?.totalPages ?? 1) - 1) }, (_, index) => getKeralaMovies({ district, limit: 200, page: index + 2 })));
  return { ...first, data: [...first.data, ...pages.flatMap((page) => page.data)] };
}

export default function DiscoveryPage({ city, navigate, onOpenLocation }) {
  const [query, setQuery] = useState('');
  const { data, error, isLoading, mutate } = useSWR(['district-movies', city], ([, district]) => loadDistrictMovies(district), { revalidateOnFocus: false });
  const movies = useMemo(() => mergeMovieCatalogs([], (data?.data ?? []).filter((movie) => Number(movie.activeShowtimesCount) > 0)), [data]);
  const filtered = movies.filter((movie) => `${movie.title} ${(movie.languages ?? []).join(' ')}`.toLowerCase().includes(query.trim().toLowerCase()));
  const updated = data?.meta?.lastUpdatedAt;
  return (
    <main className="discovery-page">
      <section className="discovery-intro">
        <div className="discovery-intro-inner">
          <p className="discovery-place"><MapPin size={17} /> Kerala cinema, in one place</p>
          <h1>Find your next<br />show.</h1>
          <p className="discovery-lede">Find a film, compare showtimes and choose the theatre that works for you.</p>
          <div className="discovery-controls">
            <label className="discovery-search"><Search size={20} /><span className="sr-only">Search movies</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search films or languages" /></label>
            <button className="discovery-location" type="button" onClick={onOpenLocation}><MapPin size={18} /><span>{districtLabel(city)}</span><ChevronDown size={16} aria-hidden="true" /></button>
          </div>
        </div>
      </section>
      <section className="discovery-films" aria-labelledby="discovery-heading">
        <div className="discovery-section-head"><div><p>Explore {districtLabel(city)}</p><h2 id="discovery-heading">Movies with showtimes</h2></div><button type="button" onClick={onOpenLocation}>Change district <ArrowRight size={16} /></button></div>
        <p className="discovery-source" role="status">{isLoading ? 'Checking listings…' : error ? 'Listings could not be loaded.' : updated ? `Source listings last updated ${new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(updated))} IST` : 'Showtimes depend on source coverage.'}</p>
        {error ? <div className="discovery-empty"><h3>Couldn’t load listings</h3><p>Please try again, or choose another district.</p><button type="button" onClick={() => mutate()}>Try again</button></div> : isLoading ? <p className="discovery-empty">Loading movies…</p> : filtered.length ? <div className="discovery-grid">{filtered.map((movie) => {
          const url = `/movies/${encodeURIComponent(movie.slug ?? movie.id)}?city=${encodeURIComponent(city)}`;
          return <a className="discovery-film" href={url} key={movie.id} onClick={(event) => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); navigate(url); } }}><div className="discovery-poster"><MoviePosterImage movie={movie} className="discovery-poster-image" /></div><div className="discovery-film-info"><h3>{movie.title}</h3><p>{movie.languages?.join(' / ') || movie.language || 'Language not provided'}</p><span>See showtimes <ArrowRight size={15} /></span></div></a>;
        })}</div> : <div className="discovery-empty"><h3>{query ? 'No matching films' : `No scheduled films found in ${districtLabel(city)}`}</h3><p>{query ? 'Try another title or language.' : 'Try another district or check back later.'}</p>{query ? <button type="button" onClick={() => setQuery('')}>Clear search</button> : <button type="button" onClick={onOpenLocation}>Change district</button>}</div>}
      </section>
    </main>
  );
}
