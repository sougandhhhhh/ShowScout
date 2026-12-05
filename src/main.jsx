import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Armchair, ArrowRight, Bell, CalendarDays, Check, ChevronDown, Film, Heart, Info, LayoutGrid, List, Map, MapPin, Menu, Moon, Search, SlidersHorizontal, Sparkles, Star, Sun, X, Zap } from 'lucide-react';
import './styles.css';
import './stitch-redesign.css';
import './logo.css';
import './pwa.js';
import { Logo } from './Logo.jsx';
import { WelcomeModal } from './WelcomeModal.jsx';
import { toggleTheme, useTheme } from './theme.js';
import { createAlert, getCompare, getCityMovies, getCityMovieTheatres, getFormats, getMovieDetail, getMovies, getShow, getTheatres, importOperatorCsv, operatorLogin, operatorSignup, submitClaim } from './api.ts';
import { minutesAgo, rupees } from '@showscout/shared';
import { createDistrictTheatres, getDistrictMapCenter } from '@showscout/providers/demo';
import { PUBLIC_CITIES, PUBLIC_FORMATS, updateSeoMetadata } from './seo.js';

const PALETTE = { cyan: 'var(--teal)', pink: 'var(--accent)', magenta: 'var(--accent-text)', plum: 'var(--plum)', gray: 'var(--text-subtle)' };
const districts = PUBLIC_CITIES.map((city) => city.district).sort((a, b) => a.localeCompare(b));

function localLink(navigate, url) {
  return (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(url);
  };
}

function SiteFooter({ navigate }) {
  const links = [['/about', 'About'], ['/terms', 'Terms'], ['/privacy', 'Privacy']];
  return (
    <footer>
      <Logo /><span>Kerala's showtimes, in one place.</span>
      <nav aria-label="Footer">{links.map(([url, label]) => <a key={url} href={url} onClick={localLink(navigate, url)}>{label}</a>)}</nav>
    </footer>
  );
}

const DISTRICT_ALIASES = {
  kochi: 'Ernakulam', ernakulam: 'Ernakulam',
  trivandrum: 'Thiruvananthapuram', thiruvananthapuram: 'Thiruvananthapuram',
  calicut: 'Kozhikode', kozhikode: 'Kozhikode',
  alleppey: 'Alappuzha', alappuzha: 'Alappuzha',
  trichur: 'Thrissur', thrissur: 'Thrissur',
  kollam: 'Kollam', quilon: 'Kollam',
  kottayam: 'Kottayam', kannur: 'Kannur', cannanore: 'Kannur',
  palakkad: 'Palakkad', palghat: 'Palakkad',
  malappuram: 'Malappuram', kasaragod: 'Kasaragod',
  idukki: 'Idukki', pathanamthitta: 'Pathanamthitta', wayanad: 'Wayanad',
};

function resolveDistrictQuery(value) {
  const clean = (value ?? '').trim().toLowerCase();
  return DISTRICT_ALIASES[clean] ?? districts.find((d) => d.toLowerCase() === clean) ?? null;
}

const DARK_INK_LOGOS = ['cinepolis-logo.svg', 'dolby-vision.svg', 'dolby-atmos.svg', 'dolby-digital.svg', 'dolby-surround-7-1.svg', 'dts.svg', '4dx.svg', '2k-digital.svg'];
// White or pale artwork that needs a dark plaque to stay legible on the light theme.
const LIGHT_INK_LOGOS = ['auro-11-1.png'];
function isDarkInkAsset(src) {
  return Boolean(src && DARK_INK_LOGOS.some((name) => src.includes(name)));
}
function isLightInkAsset(src) {
  return Boolean(src && LIGHT_INK_LOGOS.some((name) => src.includes(name)));
}
const PICTURE_FORMATS = ['IMAX', 'Dolby Vision', 'EPIQ', '4DX', '4K RGB Laser', '3D', '2K Digital'];
const SOUND_SYSTEMS = ['Dolby Atmos', 'DTS:X', 'Auro 11.1', 'Dolby 7.1', 'Dolby 5.1'];

const fallbackMovies = [
  { id: 'mov-rekhachithram', slug: 'rekhachithram', title: 'Rekhachithram', language: 'Malayalam', rating: '8.1', genre: 'Drama · Mystery', posterUrl: '/posters/rekhachithram.jpg', source: 'demo', dataQuality: 'demo', accent: PALETTE.cyan, icon: '◉' },
  { id: 'mov-bhoothaddam', slug: 'bhoothaddam-bhaskar-narayana', title: 'Bhoothaddam Bhaskar Narayana', language: 'Malayalam', rating: '7.8', genre: 'Mystery · Thriller', posterUrl: '/posters/bhoothaddam.jpg', source: 'demo', dataQuality: 'demo', accent: PALETTE.pink, icon: '✦' },
  { id: 'mov-last-voyage', slug: 'the-last-voyage', title: 'The Last Voyage', language: 'English', rating: '8.4', genre: 'Adventure · Sci-fi', posterUrl: '/posters/last-voyage.jpg', source: 'demo', dataQuality: 'demo', accent: PALETTE.magenta, icon: '◇' },
  { id: 'mov-vaazha', slug: 'vaazha', title: 'Vaazha', language: 'Malayalam', rating: '7.6', genre: 'Comedy · Drama', posterUrl: '/posters/vaazha.jpg', source: 'demo', dataQuality: 'demo', accent: PALETTE.plum, icon: '✺' },
];

const fallbackTheatres = [
  { id: 'thr-1', name: 'PVR Lulu Mall', area: 'Edappally · Kochi', imageUrl: '/theatres/pvr-logo.jpg', lat: 10.02556, lng: 76.30778, distance: '4.2 km', eta: '18 min', rating: '4.5', formats: ['4DX', '4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], price: 180, source: 'demo', updated: '4 min ago', verified: true, accent: PALETTE.cyan, shows: [{ id: 'show-0-0-0', time: '10:15 AM', price: 180, priceFromPaise: 18000, format: '4DX', soundSystem: 'Dolby Atmos', language: 'Malayalam', availableSeats: 37, source: 'demo', availability: 'Plenty' }, { id: 'show-0-1-0', time: '1:15 PM', price: 190, priceFromPaise: 19000, format: '4K RGB Laser', soundSystem: 'Dolby 7.1', language: 'Malayalam', availableSeats: 37, source: 'demo', availability: 'Plenty' }, { id: 'show-0-2-0', time: '4:15 PM', price: 200, priceFromPaise: 20000, format: '3D', soundSystem: 'Dolby Atmos', language: 'Malayalam', availableSeats: 37, source: 'demo', availability: 'Plenty' }, { id: 'show-0-3-0', time: '7:15 PM', price: 210, priceFromPaise: 21000, format: '2K Digital', soundSystem: 'Dolby 7.1', language: 'Malayalam', availableSeats: 37, source: 'demo', availability: 'Filling fast' }] },
  { id: 'thr-2', name: 'Cinepolis Centre Square', area: 'MG Road · Kochi', imageUrl: '/theatres/cinepolis-logo.jpg', lat: 9.97798, lng: 76.28346, distance: '2.8 km', eta: '12 min', rating: '4.3', formats: ['IMAX', '4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], price: 150, source: 'demo', updated: '4 min ago', verified: true, accent: PALETTE.magenta, shows: [{ id: 'show-1-0-0', time: '10:15 AM', price: 150, priceFromPaise: 15000, format: 'IMAX', soundSystem: 'Dolby Atmos', language: 'Malayalam', availableSeats: 50, source: 'demo', availability: 'Plenty' }, { id: 'show-1-1-0', time: '1:15 PM', price: 160, priceFromPaise: 16000, format: '4K RGB Laser', soundSystem: 'Dolby 7.1', language: 'Malayalam', availableSeats: 50, source: 'demo', availability: 'Plenty' }, { id: 'show-1-2-0', time: '4:15 PM', price: 170, priceFromPaise: 17000, format: '3D', soundSystem: 'Dolby Atmos', language: 'Malayalam', availableSeats: 50, source: 'demo', availability: 'Filling fast' }, { id: 'show-1-3-0', time: '7:15 PM', price: 180, priceFromPaise: 18000, format: '2K Digital', soundSystem: 'Dolby 7.1', language: 'Malayalam', availableSeats: 50, source: 'demo', availability: 'Almost full' }] },
  { id: 'thr-3', name: 'Shenoys Theatre', area: 'MG Road · Kochi', imageUrl: '/theatres/shenoys-real.jpg', lat: 9.97845, lng: 76.28467, distance: '3.1 km', eta: '14 min', rating: '4.2', formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], price: 120, source: 'demo', updated: '4 min ago', verified: false, accent: PALETTE.pink, shows: [{ id: 'show-2-0-0', time: '10:15 AM', price: 120, priceFromPaise: 12000, format: '4K RGB Laser', soundSystem: 'Dolby Atmos', language: 'Malayalam', availableSeats: 63, source: 'demo', availability: 'Plenty' }, { id: 'show-2-1-0', time: '1:15 PM', price: 130, priceFromPaise: 13000, format: '2K Digital', soundSystem: 'Dolby 7.1', language: 'Malayalam', availableSeats: 63, source: 'demo', availability: 'Plenty' }] },
  { id: 'thr-4', name: 'Vanitha Vineetha', area: 'Edappally · Kochi', imageUrl: '/theatres/vanitha-badge.svg', lat: 10.0383, lng: 76.3064, distance: '5.6 km', eta: '22 min', rating: '4.4', formats: ['4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'DTS:X'], price: 200, source: 'demo', updated: '4 min ago', verified: true, accent: PALETTE.plum, shows: [{ id: 'show-3-0-0', time: '10:15 AM', price: 200, priceFromPaise: 20000, format: '4K RGB Laser', soundSystem: 'Dolby Atmos', language: 'Malayalam', availableSeats: 76, source: 'demo', availability: 'Plenty' }, { id: 'show-3-1-0', time: '1:15 PM', price: 210, priceFromPaise: 21000, format: '3D', soundSystem: 'DTS:X', language: 'Malayalam', availableSeats: 76, source: 'demo', availability: 'Plenty' }] },
];

function buildDateOptions() {
  const now = new Date();
  const isoFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
  const dayNumFmt = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit' });
  const labelFmt = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
  return Array.from({ length: 5 }, (_, offset) => {
    const d = new Date(now.getTime() + offset * 86_400_000);
    return {
      iso: isoFmt.format(d),
      dayNum: dayNumFmt.format(d),
      label: offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : labelFmt.format(d),
      fullLabel: labelFmt.format(d),
    };
  });
}

function formatShowTime(iso) {
  try {
    return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)).toUpperCase();
  } catch {
    return iso;
  }
}

/** Formats a YYYY-MM-DD or ISO date string as dd-mm-yy. */
function formatDateDDMMYY(value) {
  if (!value) return value;
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}-${match[2]}-${match[1].slice(2)}`;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  const parts = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit' }).formatToParts(parsed);
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}-${get('month')}-${get('year')}`;
}

/** Formats "<Language> · <Genre>" without ellipsis overflow on movie cards. */
function formatMovieCardMeta(language, genres = [], fallbackText = 'In theatres') {
  const list = (genres ?? []).filter(Boolean);
  if (!list.length) return `${language} · ${fallbackText}`;
  const full = `${language} · ${list.join(' · ')}`;
  if (full.length <= 24) return full;
  const first = `${language} · ${list[0]}`;
  if (first.length <= 24) return first;
  const shortest = [...list].sort((a, b) => a.length - b.length)[0];
  return `${language} · ${shortest}`;
}

function mapStatusToAvailability(status) {
  if (status === 'fast_filling') return 'Filling fast';
  if (status === 'sold_out' || status === 'cancelled') return 'Almost full';
  return 'Plenty';
}

function approxDistanceKm(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * 111;
  const dLng = (lng2 - lng1) * 109;
  return Math.max(0.4, Math.hypot(dLat, dLng));
}

function adaptApiTheatre(theatre, index, region) {
  const accentList = [PALETTE.cyan, PALETTE.magenta, PALETTE.pink, PALETTE.plum];
  const distKm = region ? approxDistanceKm(region.lat, region.lng, theatre.lat, theatre.lng) : 2.5 + index * 0.9;
  const mapLocationVerified = hasValidCoords(theatre);
  const shows = (theatre.shows ?? []).map((show) => ({
    id: show.id,
    time: formatShowTime(show.startsAt),
    price: Math.round((show.priceFromPaise ?? 0) / 100),
    priceFromPaise: show.priceFromPaise,
    format: show.format,
    soundSystem: show.soundSystem,
    language: show.language,
    availableSeats: show.availableSeats,
    source: show.source,
    dataQuality: show.dataQuality,
    availability: mapStatusToAvailability(show.status),
  }));
  const minPrice = shows.length ? Math.min(...shows.map((s) => s.price)) : null;
  return {
    id: theatre.id,
    name: theatre.name,
    area: theatre.address,
    imageUrl: theatre.imageUrl,
    lat: theatre.lat,
    lng: theatre.lng,
    mapLocationVerified,
    distance: mapLocationVerified ? `${distKm.toFixed(1)} km` : 'Exact location unavailable',
    distanceKm: mapLocationVerified ? distKm : Number.POSITIVE_INFINITY,
    eta: mapLocationVerified ? `${Math.max(5, Math.round(distKm * 3.5))} min` : '—',
    rating: theatre.rating ? theatre.rating.toFixed(1) : '—',
    formats: theatre.formats?.length ? theatre.formats : ['2K Digital'],
    soundSystems: theatre.soundSystems ?? [],
    price: minPrice,
    source: theatre.source === 'operator' || theatre.source === 'operator_csv' ? 'Operator' : theatre.source === 'openstreetmap' ? 'OpenStreetMap' : 'Demo',
    updated: minutesAgo(theatre.lastUpdatedAt),
    verified: Boolean(theatre.verified),
    accent: accentList[index % accentList.length],
    shows,
  };
}

function Poster({ movie }) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(movie.posterUrl && !imgFailed);
  return (
    <div className="poster" style={{ '--poster': movie.accent }}>
      {showImage ? (
        <img className="poster-image" src={movie.posterUrl} alt={`${movie.title} poster`} width="300" height="450" loading="lazy" onError={() => setImgFailed(true)} />
      ) : (
        <>
          <span className="poster-icon">{movie.icon}</span>
          <strong>{movie.title}</strong>
          <small>{movie.genre}</small>
        </>
      )}
    </div>
  );
}

function Freshness({ theatre }) {
  return <span className="freshness">{theatre.updated} · {theatre.source}</span>;
}

function Availability({ value }) {
  const tone = value === 'Plenty' ? 'green' : value === 'Filling fast' ? 'cyan' : 'pink';
  return <span className={`availability ${tone}`}><i /> {value}</span>;
}

function ThemeControl({ resolved }) {
  useEffect(() => {
    const onKey = (event) => {
      const target = event.target;
      const typing = target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (!typing && event.shiftKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        toggleTheme();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const label = resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  return (
    <div className="theme-control">
      <button className="icon-button" onClick={toggleTheme} aria-label={label} aria-pressed={resolved === 'dark'} title={`${label} · Shift+D`}>
        {resolved === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
      </button>
      <span className="theme-live" aria-live="polite">{resolved} theme active</span>
    </div>
  );
}

function CitySelector({ city, onChange }) {
  const [open, setOpen] = useState(false);
  const selectorRef = useRef(null);
  useEffect(() => {
    const close = (event) => { if (!selectorRef.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);
  useEffect(() => {
    const onKey = (event) => {
      if (!open) return;
      if (event.key === 'Escape') { setOpen(false); return; }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const idx = districts.indexOf(city);
        const nextIdx = event.key === 'ArrowDown' ? (idx + 1) % districts.length : (idx - 1 + districts.length) % districts.length;
        onChange(districts[nextIdx]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, city, onChange]);
  return (
    <div className="city-selector" ref={selectorRef}>
      <button className="text-control" onClick={() => setOpen((value) => !value)} aria-haspopup="listbox" aria-expanded={open}>
        {city} <ChevronDown size={14} />
      </button>
      {open && (
        <div className="city-menu" role="listbox" aria-label="Choose a Kerala district">
          {districts.map((district) => (
            <button key={district} role="option" aria-selected={city === district} onClick={() => { onChange(district); setOpen(false); }}>
              {district}
              {city === district && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SiteHeader({ path, navigate, city, onCityChange, resolved, mobileMenu, setMobileMenu }) {
  return (
    <>
      <header className="topbar stitch-topbar">
        <a href="/" className="brand stitch-brand" onClick={(e) => { e.preventDefault(); navigate('/'); }}><Logo /></a>
        <nav aria-label="Primary" className={`stitch-nav ${mobileMenu ? 'open' : ''}`}>
          <a className={path === '/' ? 'nav-active' : ''} href="/" onClick={localLink(navigate, '/')}>Discover</a>
          <a className={path === '/movies' ? 'nav-active' : ''} href="/movies" onClick={localLink(navigate, '/movies')}>Movies</a>
          <a className={path === '/theatres' ? 'nav-active' : ''} href="/theatres" onClick={localLink(navigate, '/theatres')}>Theatres</a>
          <a className={path === '/formats' ? 'nav-active' : ''} href="/formats" onClick={localLink(navigate, '/formats')}>Formats</a>
        </nav>
        <div className="header-actions">
          {onCityChange && <CitySelector city={city} onChange={onCityChange} />}
          <ThemeControl resolved={resolved} />
          <button className="menu-button" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Toggle navigation menu" aria-expanded={mobileMenu}>
            {mobileMenu ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </header>
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <a className={path === '/' ? 'active' : ''} href="/" onClick={localLink(navigate, '/')}><Search size={18} /><span>Explore</span></a>
        <a className={path === '/movies' ? 'active' : ''} href="/movies" onClick={localLink(navigate, '/movies')}><Film size={18} /><span>Movies</span></a>
        <a className={path === '/theatres' ? 'active' : ''} href="/theatres" onClick={localLink(navigate, '/theatres')}><MapPin size={18} /><span>Theatres</span></a>
        <a className={path === '/formats' ? 'active' : ''} href="/formats" onClick={localLink(navigate, '/formats')}><Sparkles size={18} /><span>Formats</span></a>
      </nav>
    </>
  );
}

function NotFoundPage({ navigate }) {
  return (
    <div className="app stitch-page not-found-screen">
      <main className="simple-page">
        <span className="eyebrow">SHOWSCOUT / 404</span>
        <h1>That screen is off the map.</h1>
        <p className="simple-lede">The page you requested does not exist. Return to discovery and compare your next movie night.</p>
        <button className="primary-button" onClick={() => navigate('/')}>Back to discovery <ArrowRight size={15} /></button>
      </main>
    </div>
  );
}

const LIVE_MOVIES_CACHE_KEY = 'showscout-live-movies-v1';

function mapLiveMovies(list) {
  return list.map((movie, index) => ({
    ...movie,
    language: movie.languages?.[0] ?? movie.language ?? 'Not provided',
    rating: movie.voteAverage ? Number(movie.voteAverage).toFixed(1) : '—',
    genre: movie.genres?.join(' · ') || movie.genre || 'Now showing',
    accent: [PALETTE.cyan, PALETTE.pink, PALETTE.magenta, PALETTE.plum][index % 4],
    icon: ['◉', '✦', '◇', '✺'][index % 4],
  }));
}

function readCachedLiveMovies() {
  try {
    const raw = localStorage.getItem(LIVE_MOVIES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.length) return null;
    const liveOnly = parsed.filter((m) => m && m.source !== 'demo');
    return liveOnly.length ? mapLiveMovies(liveOnly) : null;
  } catch {
    return null;
  }
}

function writeCachedLiveMovies(list) {
  try {
    const liveOnly = (list ?? []).filter((m) => m && m.source !== 'demo');
    if (liveOnly.length) localStorage.setItem(LIVE_MOVIES_CACHE_KEY, JSON.stringify(liveOnly));
  } catch { /* ignore storage quota errors */ }
}

function App() {
  const dateOptions = useMemo(() => buildDateOptions(), []);
  const cachedLiveMovies = useMemo(() => readCachedLiveMovies(), []);
  const [path, setPath] = useState(window.location.pathname);
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [activeMovie, setActiveMovie] = useState(() => cachedLiveMovies?.[0] ?? null);
  const [view, setView] = useState('cards');
  const [sort, setSort] = useState('Best value');
  const [dateIso, setDateIso] = useState(dateOptions[0].iso);
  const [format, setFormat] = useState('Any picture');
  const [sound, setSound] = useState('Any sound');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [availableOnly, setAvailableOnly] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [city, setCity] = useState(() => {
    try {
      const saved = localStorage.getItem('showscout-city');
      return saved && districts.includes(saved) ? saved : 'Ernakulam';
    } catch { return 'Ernakulam'; }
  });
  const [showWelcome, setShowWelcome] = useState(true);
  const { resolved } = useTheme();
  const [liked, setLiked] = useState(new Set());
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState('');
  const [dataState, setDataState] = useState({ status: 'loading', quality: 'demo', source: 'demo' });
  const [displayMovies, setDisplayMovies] = useState(() => cachedLiveMovies ?? []);
  const [moviesLoading, setMoviesLoading] = useState(() => !cachedLiveMovies?.length);
  const [apiTheatres, setApiTheatres] = useState(fallbackTheatres);

  useEffect(() => {
    const handler = () => setPath(window.location.pathname);
    window.addEventListener('popstate', handler);
    return () => window.removeEventListener('popstate', handler);
  }, []);

  useEffect(() => {
    updateSeoMetadata(path);
  }, [path]);

  useEffect(() => {
    let active = true;
    getMovies().then((response) => {
      if (!active) return;
      if (response.data.length) {
        const withPosters = response.data.filter((m) => Boolean(m.posterUrl));
        const liveMovies = mapLiveMovies(withPosters.length ? withPosters : response.data);
        if (response.meta?.source !== 'demo') writeCachedLiveMovies(withPosters.length ? withPosters : response.data);
        setDisplayMovies(liveMovies);
        setActiveMovie((current) => liveMovies.find((m) => current && (m.id === current.id || m.slug === current.slug)) ?? liveMovies[0]);
      } else if (!cachedLiveMovies?.length) {
        setDisplayMovies(fallbackMovies);
        setActiveMovie(fallbackMovies[0]);
      }
      setMoviesLoading(false);
    }).catch(() => {
      if (!active) return;
      if (!cachedLiveMovies?.length) {
        setDisplayMovies((curr) => (curr.length ? curr : fallbackMovies));
        setActiveMovie((curr) => curr ?? fallbackMovies[0]);
      }
      setMoviesLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const targetSlug = activeMovie?.slug || activeMovie?.id;
    if (!targetSlug) return () => { active = false; };
    const sortParam = sort === 'Lowest price' ? 'lowest_price' : sort === 'Nearest' ? 'nearest' : 'best_value';
    getCompare({ movie: targetSlug, region: city.toLowerCase(), date: dateIso, sort: sortParam })
      .then((response) => {
        if (!active) return;
        const adapted = response.data.theatres.map((theatre, index) => adaptApiTheatre(theatre, index, response.data.region));
        setApiTheatres(adapted);
        setDataState({ status: 'ready', quality: response.meta?.dataQuality ?? 'demo', source: response.meta?.source ?? 'demo' });
      })
      .catch(() => {
        if (!active) return;
        const slug = city.toLowerCase().replaceAll(' ', '-');
        const [lat, lng] = getDistrictMapCenter(city);
        const districtRegion = { id: `reg-${slug}`, state: 'Kerala', district: city, city, slug, lat, lng, isActive: true };
        const fallbackList = createDistrictTheatres(districtRegion).map((theatre, index) => adaptApiTheatre(theatre, index, districtRegion));
        setApiTheatres(fallbackList.length ? fallbackList : fallbackTheatres);
        setDataState({ status: 'offline', quality: 'demo', source: 'offline' });
      });
    return () => { active = false; };
  }, [activeMovie?.id, activeMovie?.slug, city, dateIso, sort]);

  useEffect(() => {
    const match = displayMovies.find((movie) => movie.title.toLowerCase().includes(submittedQuery.toLowerCase()));
    if (submittedQuery && match) setActiveMovie(match);
  }, [submittedQuery, displayMovies]);

  const knownPaths = ['/', '/movies', '/theatres', '/formats', '/about', '/privacy', '/terms', '/data-transparency', '/for-theatres', '/portal', '/alerts'];
  function navigate(url) {
    const target = new URL(url, window.location.origin);
    window.history.pushState({}, '', `${target.pathname}${target.search}${target.hash}`);
    setPath(target.pathname);
    setMobileMenu(false);
    if (target.hash) window.requestAnimationFrame(() => document.getElementById(decodeURIComponent(target.hash.slice(1)))?.scrollIntoView({ behavior: 'smooth' }));
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function routePage(path) {
    if (path === '/map') return <MapPage navigate={navigate} theme={resolved} city={city} theatres={filtered} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} onSelect={(theatre) => { setSelected({ theatre, show: theatre.shows[0] ?? { time: 'Directory only', price: null, source: theatre.source, availability: 'Plenty' } }); navigate('/'); }} />;
    const cityMatch = path.match(/^\/cities\/([^/]+)$/);
    if (cityMatch) return <CityMoviesPage navigate={navigate} theme={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} citySlug={cityMatch[1]} />;
    const theatreMatch = path.match(/^\/cities\/([^/]+)\/movies\/([^/]+)$/);
    if (theatreMatch) return <CityMovieTheatresPage navigate={navigate} theme={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} citySlug={theatreMatch[1]} movieSlug={theatreMatch[2]} />;
    const theatreDetailMatch = path.match(/^\/theatres\/([^/]+)$/);
    if (theatreDetailMatch) return <TheatreDetailPage navigate={navigate} theme={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} theatreSlug={theatreDetailMatch[1]} />;
    const showMatch = path.match(/^\/shows\/([^/]+)$/);
    if (showMatch) return <ShowDetailPage navigate={navigate} theme={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} showId={showMatch[1]} />;
    const movieMatch = path.match(/^\/movies\/([^/]+)$/);
    if (movieMatch) return <MovieDetailPage navigate={navigate} theme={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} movieSlug={decodeURIComponent(movieMatch[1])} liveMovies={displayMovies} />;
    const formatMatch = path.match(/^\/formats\/([^/]+)$/);
    if (formatMatch) return <FormatDetailPage navigate={navigate} theme={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} formatSlug={formatMatch[1]} />;
    if (path === '/movies') return <MoviesPage navigate={navigate} theme={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} liveMovies={displayMovies} moviesLoading={moviesLoading} onSelectMovie={(movie) => { setActiveMovie(movie); navigate('/'); notify(`${movie.title} selected`); }} />;
    if (path === '/theatres') return <TheatresPage navigate={navigate} theme={resolved} city={city} onCityChange={(next) => { setCity(next); }} onCompareTheatre={(theatre, district) => { setCity(district); setQuery(theatre.name); setSubmittedQuery(theatre.name); navigate('/'); notify(`Comparing shows at ${theatre.name}`); }} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />;
    if (path === '/alerts') return <AlertsPage navigate={navigate} theme={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} theatres={apiTheatres} notify={notify} toast={toast} />;
    if (path === '/formats') return <FormatsPage navigate={navigate} theme={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />;
    if (path === '/for-theatres' || path === '/portal') return <PortalPage navigate={navigate} theme={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} notify={notify} toast={toast} />;
    if (['/about', '/privacy', '/terms', '/data-transparency'].includes(path)) return <SimplePage path={path} navigate={navigate} theme={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />;
    return null;
  }
  function notify(message, durationMs = 1500) {
    setToast(message);
    window.clearTimeout(window.__showScoutToast);
    window.__showScoutToast = window.setTimeout(() => setToast(''), durationMs);
  }
  function toggleLike(id) {
    setLiked((current) => {
      const next = new Set(current);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  const activeDateObj = dateOptions.find((d) => d.iso === dateIso) ?? dateOptions[0];

  const filtered = useMemo(() => {
    return apiTheatres
      .filter((theatre) =>
        (!submittedQuery || `${theatre.name} ${theatre.area}`.toLowerCase().includes(submittedQuery.toLowerCase())) &&
        (format === 'Any picture' || theatre.formats.includes(format) || theatre.shows.some((s) => s.format === format)) &&
        (sound === 'Any sound' || (theatre.soundSystems ?? []).includes(sound) || theatre.shows.some((s) => s.soundSystem === sound)) &&
        (!verifiedOnly || theatre.verified) &&
        (!availableOnly || theatre.shows.some((show) => show.availability !== 'Almost full'))
      )
      .sort((a, b) => {
        if (sort === 'Lowest price') return (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY);
        if (sort === 'Nearest') return (a.distanceKm ?? Number.parseFloat(a.distance)) - (b.distanceKm ?? Number.parseFloat(b.distance));
        return 0;
      });
  }, [apiTheatres, submittedQuery, format, sound, verifiedOnly, availableOnly, sort]);

  if (path !== '/') {
    const page = routePage(path);
    return page ?? <NotFoundPage navigate={navigate} />;
  }

  const cityDisplay = city;

  return (
    <div className="app stitch-page discover-screen">
      <SiteHeader path={path} navigate={navigate} city={city} onCityChange={(nextCity) => { setCity(nextCity); notify(`${nextCity} selected`); }} resolved={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main discover-main">
        <div className="region-status stitch-status-bar" role="status">
          <div className="region-status-row">
            <span>{city === 'Ernakulam' ? 'Showing comparison data for Ernakulam.' : `Showing OpenStreetMap cinema directory for ${city}. Live showtimes appear when operators publish feeds.`}</span>
            <span className="mobile-city-inline"><CitySelector city={city} onChange={(nextCity) => { setCity(nextCity); notify(`${nextCity} selected`); }} /></span>
          </div>
        </div>
        <section className="hero">
          <div className="hero-copy">
            <h1>Find the<br /><em>right screen.</em></h1>
            <p>One movie. Every theatre. Every price. Compare your options and make movie night count.</p>
            <form className="search-form stitch-search" onSubmit={(event) => {
              event.preventDefault();
              const matchedDistrict = resolveDistrictQuery(query);
              if (matchedDistrict) {
                setCity(matchedDistrict);
                setSubmittedQuery('');
                notify(`Showing theatres in ${matchedDistrict}`);
              } else {
                setSubmittedQuery(query);
                notify(query ? `Showing results for “${query}”` : `Showing every theatre near ${cityDisplay}`);
              }
            }}>
              <Search size={19} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search a movie, theatre or area..." aria-label="Search a movie, theatre or area" />
              <button type="submit" aria-label="Search"><ArrowRight size={18} /></button>
            </form>
          </div>
          <div className="hero-visual">
            <div className="visual-orbit orbit-a" />
            <div className="visual-orbit orbit-b" />
            <div className="visual-card">
              <span>SHOWSCOUT / 01</span>
              <strong>YOUR<br /><em>MOVIE<br />NIGHT</em></strong>
              <div><small>{city.toUpperCase()} · {dateOptions[0].fullLabel.toUpperCase()}</small><small>COMPARE / CHOOSE / GO</small></div>
            </div>
            <div className="visual-chip chip-a"><Check size={13} /> Best value found</div>
            <div className="visual-chip chip-b"><Star size={13} /> 4.5 nearby</div>
          </div>
        </section>

        <section className="section">
          <div className="section-head">
            <div><h2>What are you watching?</h2></div>
            <button className="link-button" onClick={() => navigate('/movies')}>See all movies <ArrowRight size={15} /></button>
          </div>
          <div className="movie-rail">
            {moviesLoading && !displayMovies.length ? (
              Array.from({ length: 4 }, (_, idx) => <div className="movie-card movie-card-skeleton" key={`skel-${idx}`} aria-hidden="true" />)
            ) : (
              displayMovies.slice(0, 4).map((movie) => (
                <button className={`movie-card ${activeMovie?.id === movie.id ? 'selected' : ''}`} key={movie.id} onClick={() => { setActiveMovie(movie); notify(`${movie.title} selected`); }}>
                  <Poster movie={movie} />
                  <div className="movie-info">
                    <b>{movie.title}</b>
                    <span>{movie.language}<span className="rating"><Star size={11} fill="currentColor" /> {movie.rating}</span></span>
                  </div>
                </button>
              ))
            )}
          </div>
        </section>

        <section className="compare-section">
          <div className="section-head compare-head">
            <div>
              <h2>Showing near {cityDisplay}</h2>
              <p>{activeMovie?.title ?? 'Loading catalogue…'} <span>·</span> {activeDateObj.label}, {activeDateObj.fullLabel}</p>
            </div>
            <div className="view-switcher" role="group" aria-label="Comparison view mode">
              <button type="button" aria-pressed={view === 'cards'} className={view === 'cards' ? 'active' : ''} onClick={() => setView('cards')}><LayoutGrid size={15} /> Cards</button>
              <button type="button" aria-pressed={view === 'list'} className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}><List size={15} /> List</button>
              <button type="button" aria-pressed={view === 'map'} className={view === 'map' ? 'active' : ''} onClick={() => { setView('map'); navigate('/map'); }}><Map size={15} /> Map</button>
            </div>
          </div>

          <div className="date-strip">
            {dateOptions.map((item) => (
              <button className={dateIso === item.iso ? 'active' : ''} key={item.iso} onClick={() => { setDateIso(item.iso); notify(`Showing ${item.label.toLowerCase()}`); }}>
                <b>{item.dayNum}</b><span>{item.label}</span>
              </button>
            ))}
          </div>

          <div className="filter-bar">
            <div className="filter-scroll">
              <button className={filtersOpen ? 'active-filter' : ''} onClick={() => setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={15} /> Filters</button>
              <select value={format} onChange={(event) => setFormat(event.target.value)} aria-label="Filter by picture format">
                <option>Any picture</option>
                {PICTURE_FORMATS.map((item) => <option key={item}>{item}</option>)}
              </select>
              <select value={sound} onChange={(event) => setSound(event.target.value)} aria-label="Filter by sound system">
                <option>Any sound</option>
                {SOUND_SYSTEMS.map((item) => <option key={item}>{item}</option>)}
              </select>
            </div>
            <label className="sort-control">Sort by <select value={sort} onChange={(event) => setSort(event.target.value)}><option>Best value</option><option>Lowest price</option><option>Nearest</option></select></label>
          </div>

          {filtersOpen && (
            <div className="filter-panel">
              <div><b>Quick filters</b><p>Use the controls above to narrow this comparison.</p></div>
              <button onClick={() => { setFormat('Any picture'); setSound('Any sound'); setAvailableOnly(false); setVerifiedOnly(false); notify('Filters cleared'); }}>Clear filters</button>
              <button className="primary-button" onClick={() => setFiltersOpen(false)}>Done</button>
            </div>
          )}

          {view === 'map' ? (
            <MapView theatres={filtered} city={cityDisplay} theme={resolved} onSelect={(theatre) => setSelected({ theatre, show: theatre.shows[0] ?? { time: 'Directory only', price: null, source: theatre.source, availability: 'Plenty' } })} />
          ) : (
            <div className={`theatre-list ${view === 'list' ? 'list-view' : 'cards-view'}`}>
              {filtered.map((theatre) => (
                <TheatreCard key={theatre.id} theatre={theatre} liked={liked.has(theatre.id)} onLike={() => toggleLike(theatre.id)} onSelect={(show) => setSelected({ theatre, show })} />
              ))}
            </div>
          )}

          {filtered.length === 0 && (
            <div className="empty-state">
              <Search size={22} />
              <h3>No theatres match those filters</h3>
              <p>Try clearing a filter or switching districts.</p>
              <button className="primary-button" onClick={() => { setFormat('Any picture'); setSound('Any sound'); setAvailableOnly(false); setVerifiedOnly(false); setSubmittedQuery(''); }}>Clear all filters</button>
            </div>
          )}

        </section>
      </main>
      <SiteFooter navigate={navigate} />
      {showWelcome && (
        <WelcomeModal
          districts={districts}
          onBrowse={() => {
            try { localStorage.setItem('showscout-onboarded', 'browse'); } catch { }
            setShowWelcome(false);
          }}
          onSelectCity={(nextCity) => {
            try {
              localStorage.setItem('showscout-onboarded', 'city');
              localStorage.setItem('showscout-city', nextCity);
            } catch { }
            setCity(nextCity);
            setShowWelcome(false);
            notify(`Now exploring ${nextCity}`);
          }}
        />
      )}
      {selected && <ShowDrawer selected={selected} onClose={() => setSelected(null)} onNotify={notify} />}
      {toast && <div className="toast" role="status"><Check size={15} /> {toast}</div>}
    </div>
  );
}

function resolveRealTheatreImage(name) {
  const n = (name ?? '').toLowerCase();
  if (n.includes('pvr') || n.includes('inox')) return { src: '/theatres/pvr-logo.jpg', isLogo: true };
  if (n.includes('cinepolis') || n.includes('cinépolis')) return { src: '/theatres/cinepolis-logo.jpg', isLogo: true };
  if (n.includes('palaxi')) return { src: '/theatres/palaxi-logo.jpg', isLogo: true };
  if (n.includes('shenoy')) return { src: '/theatres/shenoys-real.jpg', isLogo: false };
  if (n.includes('padma')) return { src: '/theatres/padma-real.jpg', isLogo: false };
  if (n.includes('lulu')) return { src: '/theatres/lulu-mall-real.jpg', isLogo: false };
  if (n.includes('vanitha')) return { src: '/theatres/vanitha-badge.svg', isLogo: true };
  if (n.includes('evm') || n.includes('dolby')) return { src: '/theatres/evm-dolby-badge.svg', isLogo: true };
  return null;
}

function TheatreCard({ theatre, liked, onLike, onSelect }) {
  const firstShow = theatre.shows[0] ?? { time: 'Directory only', price: null, source: theatre.source, availability: 'Plenty' };
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedImg = theatre.imageUrl ? { src: theatre.imageUrl, isLogo: theatre.imageUrl.endsWith('.svg') || theatre.imageUrl.includes('-logo.') } : resolveRealTheatreImage(theatre.name);
  return (
    <article className="theatre-card">
      <div className="theatre-header">
        <div className={`theatre-mark ${resolvedImg?.isLogo && !imgFailed ? 'is-logo' : ''}`} style={{ '--mark': theatre.accent }}>
          {resolvedImg && !imgFailed ? (
            <img className={`theatre-photo ${resolvedImg.isLogo ? 'is-logo' : ''} ${isDarkInkAsset(resolvedImg.src) ? 'is-dark-ink' : ''}`} src={resolvedImg.src} alt={`${theatre.name} cinema`} width="320" height="210" loading="lazy" onError={() => setImgFailed(true)} />
          ) : (
            <Film size={18} />
          )}
        </div>
        <div className="theatre-info">
          <div className="name-row"><h3>{theatre.name}</h3>{theatre.verified && <span className="verified"><Check size={11} /> Verified</span>}</div>
          <p><MapPin size={13} /> {theatre.area}{theatre.mapLocationVerified !== false && <> <span>·</span> {theatre.distance} <span>·</span> {theatre.eta}</>}</p>
          <div className="format-tags">
            {theatre.formats.map((fmt) => <span key={fmt}>{fmt}</span>)}
            {(theatre.soundSystems ?? []).map((snd) => <span className="sound-tag" key={snd}>{snd}</span>)}
          </div>
        </div>
        <button className={`heart ${liked ? 'liked' : ''}`} onClick={onLike} aria-label={liked ? 'Remove favourite' : 'Add favourite'}><Heart size={18} fill={liked ? 'currentColor' : 'none'} /></button>
      </div>
      <div className="theatre-show-row">
        {theatre.price != null && (
          <div className="price-block">
            <small>From</small>
            <strong>₹{theatre.price}</strong>
            <span>per seat</span>
          </div>
        )}
        <div className="shows">
          <div className="show-header"><span><Star size={12} fill="currentColor" /> {theatre.rating}</span></div>
          {theatre.shows.length > 0 && (
            <div className="show-chips">
              {theatre.shows.map((show) => (
                <button className="show-chip" key={show.id ?? show.time} onClick={() => onSelect(show)}>
                  <b>{show.time}</b><strong>₹{show.price}</strong><Availability value={show.availability} />
                </button>
              ))}
            </div>
          )}
        </div>
        <button className="open-show" onClick={() => onSelect(firstShow)} aria-label={`Open ${theatre.name}`}><ArrowRight size={18} /></button>
      </div>
    </article>
  );
}

function hasValidCoords(theatre) {
  const lat = theatre?.lat;
  const lng = theatre?.lng;
  return lat != null && lng != null && theatre?.mapLocationVerified !== false &&
    Number.isFinite(Number(lat)) && Number(lat) >= 7 && Number(lat) <= 13.5 &&
    Number.isFinite(Number(lng)) && Number(lng) >= 74 && Number(lng) <= 78.5;
}

function googleMapsUrl(theatre) {
  if (hasValidCoords(theatre)) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${Number(theatre.lat)},${Number(theatre.lng)}`)}`;
  }
  const label = [theatre?.name, theatre?.address || theatre?.area || theatre?.district, 'Kerala'].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(label)}`;
}

function MapView({ theatres, city, theme, onSelect, actionLabel = 'Showtimes' }) {
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const tileRef = useRef(null);
  const layerRef = useRef(null);
  const [activeId, setActiveId] = useState(theatres[0]?.id ?? null);
  const hasExactLocation = hasValidCoords;

  useEffect(() => {
    setActiveId((prev) => (theatres.some((t) => t.id === prev) ? prev : theatres[0]?.id ?? null));
  }, [theatres]);

  useEffect(() => {
    if (!hostRef.current || mapRef.current) return;
    const host = hostRef.current;
    const map = L.map(host, { zoomControl: true, scrollWheelZoom: true, attributionControl: true }).setView(getDistrictMapCenter(city), 12);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    const raf = window.requestAnimationFrame(() => map.invalidateSize());
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => map.invalidateSize()) : null;
    observer?.observe(host);
    return () => {
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!tileRef.current) {
      tileRef.current = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);
    }
    const container = map.getContainer();
    container.classList.toggle('map-dark-tiles', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const valid = theatres.filter(hasExactLocation);
    valid.forEach((theatre) => {
      const lat = Number(theatre.lat);
      const lng = Number(theatre.lng);
      const shortName = theatre.name.replace(/[,–-].*$/, '').trim().slice(0, 14);
      const label = theatre.price != null ? `₹${theatre.price}` : shortName || theatre.name.slice(0, 12);
      const safeLabel = label.replace(/[<>&"]/g, '');
      const isSelected = theatre.id === activeId;
      const icon = L.divIcon({
        className: 'leaflet-price-pin',
        html: `<span class="leaflet-pin-pill ${isSelected ? 'active' : ''}">${safeLabel}</span>`,
        iconSize: [104, 34],
        iconAnchor: [52, 34],
      });
      const marker = L.marker([lat, lng], { icon, title: theatre.name, alt: theatre.name });
      marker.bindTooltip(theatre.name, { direction: 'top', offset: [0, -34], opacity: 0.95 });
      marker.on('click', () => {
        setActiveId(theatre.id);
        map.flyTo([lat, lng], Math.max(map.getZoom(), 14), { duration: 0.45 });
      });
      marker.addTo(layer);
    });
  }, [theatres, activeId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.invalidateSize();
    const valid = theatres.filter(hasExactLocation);
    if (valid.length > 1) {
      map.fitBounds(valid.map((t) => [Number(t.lat), Number(t.lng)]), { padding: [52, 52], maxZoom: 14 });
    } else if (valid.length === 1) {
      map.setView([Number(valid[0].lat), Number(valid[0].lng)], 14);
    } else {
      map.setView(getDistrictMapCenter(city), 12);
    }
  }, [theatres, city]);

  function resetBounds() {
    const map = mapRef.current;
    if (!map) return;
    map.invalidateSize();
    const valid = theatres.filter(hasExactLocation);
    if (valid.length > 1) map.fitBounds(valid.map((t) => [Number(t.lat), Number(t.lng)]), { padding: [52, 52], maxZoom: 14 });
    else if (valid.length === 1) map.flyTo([Number(valid[0].lat), Number(valid[0].lng)], 14, { duration: 0.4 });
    else map.flyTo(getDistrictMapCenter(city), 12, { duration: 0.4 });
  }

  function focusTheatre(theatre) {
    setActiveId(theatre.id);
    if (mapRef.current && hasExactLocation(theatre)) {
      mapRef.current.flyTo([Number(theatre.lat), Number(theatre.lng)], 15, { duration: 0.45 });
    }
  }

  const activeTheatre = theatres.find((t) => t.id === activeId) ?? theatres[0] ?? null;

  return (
    <div className="map-layout">
      <div className="map-canvas-wrap">
        <div ref={hostRef} className="map-leaflet-host" aria-label={`Interactive map of theatres in ${city}`} />
        <div className="map-overlay-top">
          <button type="button" className="map-reset-btn" onClick={resetBounds}>Reset view · {city}</button>
        </div>
        {activeTheatre && (
          <div className="map-selected-card">
            <div className="map-selected-info">
              <b>{activeTheatre.name}</b>
              <small>{activeTheatre.area || activeTheatre.address} · {activeTheatre.distance} · {activeTheatre.price != null ? `From ₹${activeTheatre.price}` : 'Directory'}</small>
            </div>
            <div className="map-selected-actions">
              <a className="map-gmaps-link" href={googleMapsUrl(activeTheatre)} target="_blank" rel="noreferrer">
                <MapPin size={13} /> Google Maps
              </a>
              <button type="button" className="primary-button" onClick={() => onSelect(activeTheatre)}>
                {actionLabel} <ArrowRight size={14} />
              </button>
            </div>
          </div>
        )}
        {theatres.some((theatre) => !hasExactLocation(theatre)) && (
          <div className="map-location-note" role="status">Venues without exact coordinates are left unpinned.</div>
        )}
      </div>
      <div className="map-results">
        {theatres.map((theatre) => (
          <button type="button" className={theatre.id === activeId ? 'active' : ''} key={theatre.id} onClick={() => focusTheatre(theatre)}>
            <span className="mini-mark" style={{ background: theatre.accent }}><Film size={14} /></span>
            <span><b>{theatre.name}</b><small>{theatre.distance} · {theatre.price != null ? `From ₹${theatre.price}` : 'Directory listing'}{!hasExactLocation(theatre) ? ' · Exact pin unavailable' : ''}</small></span>
            <ArrowRight size={15} />
          </button>
        ))}
      </div>
    </div>
  );
}

function MapPage({ navigate, theme, city, theatres, mobileMenu, setMobileMenu, onSelect }) {
  return (
    <div className={`app stitch-page map-screen ${theme}`}>
      <SiteHeader path="/map" navigate={navigate} city={city} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main"><section className="stitch-shell">
        <div className="stitch-section-heading"><div><span className="stitch-kicker">SHOWSCOUT / THEATRE LOCATIONS</span><h1>Theatre map</h1><p>Venue pins use verified coordinates in {city}. Unverified locations stay unpinned.</p></div></div>
        <MapView theatres={theatres} city={city} theme={theme} actionLabel="Compare showtimes" onSelect={onSelect} />
      </section></main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function ShowDrawer({ selected, onClose, onNotify }) {
  const { theatre, show } = selected;
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const details = [
    ['PICTURE', show.format],
    ['SOUND', show.soundSystem],
    ['LANGUAGE', show.language],
    ['PRICE', show.priceFromPaise != null ? rupees(show.priceFromPaise) : show.price != null ? rupees(show.price * 100) : null],
    ['SEATS', show.availableSeats != null ? String(show.availableSeats) : null],
  ];

  async function handleAlert(event) {
    event.preventDefault();
    if (!email.trim()) return;
    setSaving(true);
    try {
      await createAlert({ email: email.trim(), showId: show.id ?? `${theatre.id}-${show.time}`, kind: 'reminder' });
      onNotify('Reminder saved for this show');
      setEmail('');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Could not save reminder');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`${theatre.name} show details`} onClick={(event) => event.stopPropagation()}>
        <button className="drawer-close" onClick={onClose} aria-label="Close show details"><X size={18} /></button>
        <span className="eyebrow">SHOW DETAILS</span>
        <h2>{theatre.name}</h2>
        <p className="drawer-sub"><MapPin size={14} /> {theatre.area} · {show.time}</p>
        <div className="drawer-price">
          <div>
            <small>Price from</small>
            <strong>{show.priceFromPaise != null ? rupees(show.priceFromPaise) : show.price != null ? rupees(show.price * 100) : 'Not provided'}</strong>
            <span>Source: {show.source ?? theatre.source ?? 'Not provided'}</span>
          </div>
          <Availability value={show.availability ?? 'Plenty'} />
        </div>
        <div className="spec-grid">
          {details.map(([label, value]) => <div key={label}><small>{label}</small><b>{value || 'Not provided'}</b></div>)}
        </div>
        <form className="drawer-alert-form" onSubmit={handleAlert}>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com for show reminder" aria-label="Email for show reminder" />
          <button type="submit" className="reminder-button" disabled={saving}><CalendarDays size={15} /> {saving ? 'Saving…' : 'Add reminder'}</button>
        </form>
        <p className="outbound"><Info size={13} /> ShowScout never holds seats or adds hidden fees.</p>
      </aside>
    </div>
  );
}

const LEGAL_SECTIONS = {
  privacy: {
    eyebrow: 'SHOWSCOUT / PRIVACY POLICY',
    title: 'Privacy, without the mystery.',
    lede: 'Effective December 1, 2026. This Privacy Policy explains what information ShowScout collects, how it is processed, and your rights under applicable Indian data protection law (including the Digital Personal Data Protection Act, 2023).',
    sections: [
      {
        heading: '1. Information We Collect',
        body: 'ShowScout is designed to work without requiring an account or personal profile to browse movies, theatres, formats, or showtimes.',
        bullets: [
          'Show & Price Alerts: If you subscribe to a show reminder or price-drop alert, we collect your email address, selected show ID, and alert preference.',
          'Theatre Operator Portal: If you register or submit a venue claim, we collect your operator name, email address, theatre identifier, and a PBKDF2-SHA256 hashed password (never stored in plain text).',
          'Device Preferences: Your Light/Dark theme choice is stored locally in your browser via localStorage under the key showscout-theme.',
          'Transient Request Metadata: Standard HTTP metadata (such as IP address for abuse rate-limiting and request routing) is processed in memory and not sold or profiled.',
        ],
      },
      {
        heading: '2. How We Use Information',
        body: 'We process collected information strictly to operate and protect ShowScout:',
        bullets: [
          'Delivering opt-in seat availability, reminder, or price-drop notifications.',
          'Authenticating verified theatre operators and moderating schedule or CSV feed submissions.',
          'Preventing spam, automated abuse, and excessive API traffic via rate-limiting.',
          'Diagnosing service reliability and improving Kerala district coverage.',
        ],
      },
      {
        heading: '3. Cookies, Local Storage & Tracking',
        body: 'ShowScout does not use third-party advertising cookies, behavioral ad pixels, or cross-site tracking networks. We only use browser localStorage for theme persistence and an optional offline-shell Service Worker cache for static assets.',
      },
      {
        heading: '4. Third-Party Data Providers & Outbound Links',
        body: 'ShowScout integrates public metadata and external links to help you complete your movie night:',
        bullets: [
          'TMDB (The Movie Database): Provides movie titles, synopses, posters, and popularity metadata.',
          'OpenStreetMap & Overpass API: Provides cinema directory locations and map tiles.',
          'Google Maps & Ticketing Partners: Clicking Map or external booking links redirects you to third-party services governed by their own privacy policies.',
        ],
      },
      {
        heading: '5. Data Retention, Security & Your Rights',
        body: 'We retain alert subscriptions and operator records only as long as needed to provide the requested service. All traffic is served over HTTPS with strict Content Security Policy (CSP) headers. You may request access to, correction of, or deletion of your email or operator account at any time.',
      },
    ],
  },
  terms: {
    eyebrow: 'SHOWSCOUT / TERMS OF SERVICE',
    title: 'Terms that stay readable.',
    lede: 'Effective December 1, 2026. By accessing or using ShowScout, you agree to these Terms of Service. Please read them carefully before relying on any listing or comparison.',
    sections: [
      {
        heading: '1. Nature of Service',
        body: 'ShowScout is an independent cinema discovery, format comparison, and showtime directory platform focused on Kerala. ShowScout is not a cinema operator, ticket seller, payment gateway, or booking agent, and never holds seats or collects ticket payments.',
      },
      {
        heading: '2. Data Accuracy, Demo Inventory & Pricing',
        body: 'Every theatre, showtime, format, sound system, and price displayed on ShowScout carries a source and freshness label (such as Demo, OpenStreetMap, TMDB, or Operator Reported).',
        bullets: [
          'Displayed prices reflect base or indicative ticket pricing and may exclude convenience fees, taxes, or dynamic surge charges applied at checkout by third-party ticketing platforms or theatres.',
          'Demo inventory is provided for demonstration and fallback where live operator feeds are not yet connected.',
          'Showtimes, screen formats (e.g., IMAX, 4DX, EPIQ, 4K RGB Laser), and sound systems (e.g., Dolby Atmos, DTS:X, Auro 11.1) are subject to last-minute changes by cinema management.',
        ],
      },
      {
        heading: '3. Third-Party Bookings & External Links',
        body: 'When you follow an outbound link to Google Maps or an external ticketing platform, you leave ShowScout. Ticket purchases, seat selection, cancellations, refunds, and customer disputes are governed solely by the terms and policies of the respective theatre or ticketing provider.',
      },
      {
        heading: '4. Theatre Operator Portal & Submissions',
        body: 'Operators submitting schedules, CSV imports, or venue claims represent and warrant that they are authorised representatives of the named theatre and that submitted pricing and showtime data is accurate and lawful. ShowScout reserves the right to verify, suspend, or remove any listing or feed without notice.',
      },
      {
        heading: '5. Acceptable Use & Restrictions',
        body: 'You agree not to misuse ShowScout or interfere with its availability:',
        bullets: [
          'Do not run unauthorised automated scrapers, bots, or stress tests against ShowScout APIs.',
          'Do not submit false community reports, fraudulent theatre claims, or malicious payloads.',
          'Do not attempt to bypass authentication, rate limits, or security headers.',
        ],
      },
      {
        heading: '6. Intellectual Property & Attribution',
        body: 'ShowScout branding, UI, and original software are protected by applicable intellectual property laws. Movie metadata and posters are provided via TMDB; map data and tiles are © OpenStreetMap contributors. All cinema chain logos and format trademarks (including PVR INOX, Cinépolis, Palaxi, IMAX, Dolby, DTS, and 4DX) belong to their respective owners.',
      },
      {
        heading: '7. Disclaimer, Limitation of Liability & Governing Law',
        body: 'ShowScout is provided on an "AS IS" and "AS AVAILABLE" basis without warranties of any kind, express or implied. To the maximum extent permitted by law, ShowScout shall not be liable for any indirect, incidental, or consequential damages arising from missed shows, price discrepancies, or third-party booking failures. These Terms are governed by the laws of India, with exclusive jurisdiction in the courts of Kerala.',
      },
    ],
  },
  'data-transparency': {
    eyebrow: 'SHOWSCOUT / DATA TRANSPARENCY',
    title: 'Know exactly what you\'re looking at.',
    lede: 'Every price, showtime and seat figure on ShowScout includes its source, freshness label, and data-quality rating. We never mix demo inventory with live operator feeds without clearly marking them.',
    sections: [
      {
        heading: 'Source Labels',
        body: 'Every theatre card and show chip displays its data source:',
        bullets: [
          'Operator Reported — a verified theatre has published this price or showtime directly via CSV or JSON feed.',
          'TMDB — movie metadata (title, poster, genre, popularity, release date) is sourced from The Movie Database (tmdb.org) under their API terms.',
          'OpenStreetMap — cinema directory listings (name, address, GPS) are from OpenStreetMap contributors under ODbL.',
          'Demo — synthetic fallback data used when no live feed is connected; clearly distinguishable by the DEMO DATA badge at the top of the Live Comparison section.',
        ],
      },
      {
        heading: 'Freshness Indicators',
        body: 'Each theatre card shows how recently its data was ingested. Live operator feeds update every time a schedule is published. TMDB catalog refreshes once per day at midnight IST. OpenStreetMap directory data is cached for 24 hours per district.',
      },
      {
        heading: 'Price Accuracy',
        body: 'Displayed prices reflect the base ticket price as reported by the operator or demo data. They exclude dynamic surge charges, booking convenience fees, and GST applied at checkout. Always verify the final price on the ticketing platform.',
      },
      {
        heading: 'Availability Signals',
        body: 'Seat availability labels (Plenty / Filling fast / Almost full) are derived from the available_seats count in operator feeds or estimated proportionally for demo data. ShowScout never holds seats, confirms bookings, or guarantees availability.',
      },
      {
        heading: 'No Scraping, No Guessing',
        body: 'ShowScout does not scrape BookMyShow, District, TicketNew, or any other ticketing platform. All live data comes from operator-submitted feeds, the TMDB public API, or the OpenStreetMap Overpass API. We only display data that is either openly licensed or directly provided by an authorised operator.',
      },
      {
        heading: 'Requesting Corrections',
        body: 'If you spot an incorrect price, missing format, or wrong show time, use the Operator Portal to submit updated data or contact us. We take data accuracy seriously and act on corrections quickly.',
      },
    ],
  },
  about: {
    eyebrow: 'SHOWSCOUT / ABOUT',
    title: 'Better movie nights start with clarity.',
    lede: 'ShowScout is built for moviegoers across all 14 districts of Kerala—bringing every screen, ticket price, projection format, and sound system into one fast, transparent comparison.',
    sections: [
      {
        heading: 'Why We Built ShowScout',
        body: 'Choosing where to watch a film in Kerala often means checking multiple apps, guessing whether a screen actually has 4K RGB Laser or Dolby Atmos, and discovering hidden convenience fees only at checkout. ShowScout puts the full picture—price, showtime, distance, picture format, and sound system—on one screen.',
      },
      {
        heading: 'Built for Every District in Kerala',
        body: 'From Ernakulam and Thiruvananthapuram to Kozhikode, Thrissur, Kollam, Kottayam, Alappuzha, Kannur, Palakkad, Malappuram, Kasaragod, Idukki, Pathanamthitta, and Wayanad, ShowScout combines curated local venue data with OpenStreetMap cinema directories and interactive maps.',
      },
      {
        heading: 'Picture & Sound Transparency',
        body: 'Kerala has one of the richest cinema-projection ecosystems in India—spanning IMAX with Laser, Dolby Vision, EPIQ, 4DX, 4K RGB Laser, Dolby Atmos, DTS:X, and Auro 11.1. ShowScout lets you filter directly by both picture and sound technology so you never pay premium prices for a standard screen.',
      },
      {
        heading: 'Honest Source Labelling',
        body: 'Every listing on ShowScout displays its data source and freshness—whether live TMDB release popularity, OpenStreetMap directory data, verified theatre operator feeds, or clearly marked demo inventory. We never disguise demo data as live availability.',
      },
      {
        heading: 'For Independent & Multiplex Theatres',
        body: 'Single-screen heritage theatres and regional multiplexes deserve equal visibility alongside national chains. Through the ShowScout Operator Portal, verified theatres can publish schedules and pricing directly via CSV or JSON feed with zero commission.',
      },
    ],
  },
};

function SimplePage({ path, navigate, theme = 'light', mobileMenu, setMobileMenu }) {
  const [toast, setToast] = useState('');
  const page = path.slice(1) || 'about';
  const doc = LEGAL_SECTIONS[page];
  function action(message) { setToast(message); setTimeout(() => setToast(''), 2000); }

  return (
    <div className={`app stitch-page legal-screen ${theme}`}>
      <SiteHeader path={path} navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell"><div className="stitch-hero legal-hero"><div className="stitch-hero-content">
          <span className="stitch-kicker">{doc ? doc.eyebrow.replace('SHOWSCOUT / ', '') : `ShowScout / ${page}`}</span>
          <h1>{doc ? doc.title : 'Know what you’re looking at.'}</h1>
          <p>{doc ? doc.lede : 'Every price, showtime and seat figure on ShowScout includes its source, last-updated time and data-quality label.'}</p>
        </div></div></section>

        {doc ? (
          <div className="stitch-section stitch-legal-grid">
            {doc.sections.map((section) => (
              <section className="legal-card" key={section.heading}>
                <h2>{section.heading}</h2>
                <p>{section.body}</p>
                {section.bullets && (
                  <ul>
                    {section.bullets.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                )}
              </section>
            ))}
          </div>
        ) : (
          <div className="stitch-section"><div className="stitch-panel info-panel">
            <h2>Clear by design.</h2>
            <p>Every price, showtime and seat figure includes its source, last-updated time and data-quality label. Demo data is never presented as live.</p>
            <button className="primary-button" onClick={() => navigate('/')}>Start comparing <ArrowRight size={15} /></button>
          </div></div>
        )}
        {toast && <div className="toast"><Check size={15} /> {toast}</div>}
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function FormatsPage({ navigate, theme = 'light', mobileMenu, setMobileMenu }) {
  const [formats, setFormats] = useState([]);
  useEffect(() => {
    let active = true;
    getFormats().then((res) => { if (active) setFormats(res.data); }).catch(() => { });
    return () => { active = false; };
  }, []);
  const fallback = [
    { key: 'imax', kind: 'picture', name: 'IMAX with Laser', verified: true, imageUrl: '/formats/imax.svg', bestFor: 'Giant curved screen & laser contrast · Cinepolis Kochi, PVR Lulu Trivandrum' },
    { key: 'dolby-vision', kind: 'picture', name: 'Dolby Vision', verified: true, imageUrl: '/formats/dolby-vision.svg', bestFor: 'Dual-laser HDR projection · EVM Dolby Cinema Fort Kochi' },
    { key: 'epiq', kind: 'picture', name: 'EPIQ', verified: true, imageUrl: '/formats/epiq.png', bestFor: 'Qube 4K RGB Laser PLF · Palaxi Kozhikode & Thrissur' },
    { key: '4dx', kind: 'picture', name: '4DX', verified: false, imageUrl: '/formats/4dx.svg', bestFor: 'Motion seats & effects · PVR Lulu Kochi' },
    { key: '4k-rgb-laser', kind: 'picture', name: '4K RGB Laser', verified: true, imageUrl: '/formats/4k-laser.png', bestFor: 'High-brightness 4K laser · Shenoys, Vanitha, Ariesplex' },
    { key: '3d', kind: 'picture', name: 'Laser 3D', verified: true, imageUrl: '/formats/reald-3d.svg', bestFor: 'High-lumen stereoscopic 3D projection across major multiplexes' },
    { key: '2k-digital', kind: 'picture', name: '2K Digital', verified: true, imageUrl: '/formats/2k-digital.svg', bestFor: 'Standard digital projection across regional screens' },
    { key: 'dolby-atmos', kind: 'sound', name: 'Dolby Atmos', verified: true, imageUrl: '/formats/dolby-atmos.svg', bestFor: 'Object-based 3D surround · PVR, Cinepolis, Ariesplex, EVM' },
    { key: 'dts-x', kind: 'sound', name: 'DTS:X', verified: true, imageUrl: '/formats/dts-x.png', bestFor: 'Multi-dimensional object audio · Padma, Vanitha Screen 4' },
    { key: 'auro-11-1', kind: 'sound', name: 'Auro 11.1', verified: true, imageUrl: '/formats/auro-11-1.png', bestFor: 'Barco 3-tier height surround · SP Cinemas, Dhanya' },
    { key: 'dolby-7-1', kind: 'sound', name: 'Dolby 7.1', verified: true, imageUrl: '/formats/dolby-surround-7-1.svg', bestFor: '8-channel surround · standard modern & regional halls' },
    { key: 'dolby-5-1', kind: 'sound', name: 'Dolby 5.1', verified: true, imageUrl: '/formats/dolby-digital.svg', bestFor: '6-channel digital surround · classic single screens' },
  ];
  const list = formats.length ? formats : fallback;
  const pictureFormats = list.filter((f) => f.kind !== 'sound');
  const soundSystems = list.filter((f) => f.kind === 'sound');
  const renderFormatCard = (fmt, idx, palette) => {
    const isLogo = Boolean(fmt.imageUrl?.endsWith('.svg') || fmt.imageUrl?.startsWith('/formats/'));
    return (
      <a className="stitch-format-card" key={fmt.key} id={fmt.key} href={`/formats/${encodeURIComponent(fmt.key)}`} onClick={localLink(navigate, `/formats/${encodeURIComponent(fmt.key)}`)}>
        <div className="stitch-format-logo" style={{ '--tile': palette[idx % 4] }}>
          {fmt.imageUrl ? <img className={[isDarkInkAsset(fmt.imageUrl) && 'is-dark-ink', isLightInkAsset(fmt.imageUrl) && 'is-light-ink'].filter(Boolean).join(' ')} src={fmt.imageUrl} alt={`${fmt.name} format`} width="128" height="128" loading="lazy" /> : <Sparkles size={26} />}
        </div>
        <h3>{fmt.name}</h3>
        <p>{fmt.bestFor}</p>
      </a>
    );
  };
  return (
    <div className={`app stitch-page formats-screen ${theme}`}>
      <SiteHeader path="/formats" navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell">
          <div className="stitch-hero formats-hero"><div className="stitch-hero-content formats-hero-content">
            <h1>Find your perfect <em>screen.</em></h1>
            <p>A curated technical guide to projection standards, acoustic systems, and premium large formats available across Kerala's multiplexes and heritage cinema halls.</p>
          </div></div>
        </section>
        <section className="stitch-section formats-content">
          <div className="formats-overview"><div><h2>Picture formats</h2><p>Explore the screen technologies available across the state.</p></div><span>{pictureFormats.length} formats</span></div>
          <div className="stitch-format-grid">
            {pictureFormats.map((fmt, idx) => renderFormatCard(fmt, idx, [PALETTE.cyan, PALETTE.pink, PALETTE.magenta, PALETTE.plum]))}
          </div>
          <div className="formats-overview sound-overview"><div><h2>Sound systems</h2><p>Compare channel layouts and object-based theatre sound.</p></div><span>{soundSystems.length} systems</span></div>
          <div className="stitch-format-grid">
            {soundSystems.map((fmt, idx) => renderFormatCard(fmt, idx, [PALETTE.magenta, PALETTE.cyan, PALETTE.plum, PALETTE.pink]))}
          </div>
        </section>
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function FormatDetailPage({ navigate, theme = 'light', mobileMenu, setMobileMenu, formatSlug }) {
  const [format, setFormat] = useState(() => PUBLIC_FORMATS.find((item) => item.slug === formatSlug) ?? null);
  useEffect(() => {
    let active = true;
    getFormats().then((response) => {
      const found = response.data.find((item) => item.key === formatSlug);
      if (active && found) setFormat(found);
    }).catch(() => { });
    return () => { active = false; };
  }, [formatSlug]);
  const name = format?.name ?? formatSlug.replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
  useEffect(() => { updateSeoMetadata(`/formats/${formatSlug}`, format ?? { name }); }, [formatSlug, format, name]);
  return (
    <div className={`app stitch-page format-detail-screen ${theme}`}>
      <SiteHeader path="/formats" navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell"><div className="stitch-hero formats-hero"><div className="stitch-hero-content formats-hero-content">
          <h1>{name}</h1>
          <p>{format?.bestFor || `Explore ${name} information listed in the ShowScout format catalogue.`}</p>
          <p>{format?.verified ? 'This catalogue entry is marked verified.' : 'This catalogue entry is not marked verified. Confirm screen specifications with the cinema.'}</p>
          <a className="primary-button" href="/formats" onClick={localLink(navigate, '/formats')}>Browse all formats <ArrowRight size={15} /></a>
        </div></div></section>
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function AlertsPage({ navigate, theme = 'light', mobileMenu, setMobileMenu, theatres, notify, toast }) {
  const [email, setEmail] = useState('');
  const [showId, setShowId] = useState(theatres[0]?.shows[0]?.id ?? 'show-0-0-0');
  const [kind, setKind] = useState('availability');
  const [statusMsg, setStatusMsg] = useState('');
  async function handleSubmit(e) {
    e.preventDefault();
    try {
      const res = await createAlert({ email, showId, kind });
      setStatusMsg(res.message);
      notify('Alert registered');
      setEmail('');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to register alert');
    }
  }
  return (
    <div className={`app stitch-page alerts-screen ${theme}`}>
      <SiteHeader path="/alerts" navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell"><div className="stitch-hero alerts-hero"><div className="stitch-hero-content">
          <span className="stitch-kicker">Your seat, your timing</span>
          <h1>Never miss the <em>good seat.</em></h1>
          <p>Get a timely heads-up when seats open, prices change, or your show is about to start.</p>
        </div></div></section>
        <section className="stitch-section stitch-two-column alerts-layout">
          <div className="alerts-explainer">
            <span className="stitch-kicker">Stay in the loop</span>
            <h2>Pick the moment that matters.</h2>
            <p>Choose a show, an alert type, and the email where you want updates. You can create a separate alert for every movie night.</p>
            <div className="alerts-feature-list"><article><Bell size={18} /><div><b>Availability updates</b><span>Know when seats open up.</span></div></article><article><Zap size={18} /><div><b>Price drops</b><span>Get notified when ticket prices move.</span></div></article><article><CalendarDays size={18} /><div><b>Show reminders</b><span>A gentle reminder before showtime.</span></div></article></div>
          </div>
          <form className="stitch-panel portal-form alert-form" onSubmit={handleSubmit}>
            <h2>Register a show alert</h2>
            <label>Email address<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
            <label>Showtime<select value={showId} onChange={(e) => setShowId(e.target.value)}>{theatres.flatMap((t) => t.shows.map((s) => <option key={s.id} value={s.id}>{t.name} · {s.time} (₹{s.price})</option>))}</select></label>
            <label>Alert type<select value={kind} onChange={(e) => setKind(e.target.value)}><option value="availability">Availability update</option><option value="price_drop">Price drop</option><option value="reminder">Show reminder</option></select></label>
            <button type="submit" className="primary-button">Subscribe to alert <ArrowRight size={15} /></button>
            {statusMsg && <p className="directory-note">{statusMsg}</p>}
          </form>
        </section>
        {toast && <div className="toast"><Check size={15} /> {toast}</div>}
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function PortalPage({ navigate, theme = 'light', mobileMenu, setMobileMenu, notify, toast }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [theatreId, setTheatreId] = useState('thr-1');
  const [token, setToken] = useState('');
  const [csv, setCsv] = useState('movie_id,starts_at,format,language,price_paise\nmov-rekhachithram,2026-11-30T18:30:00+05:30,Dolby Atmos,Malayalam,22000');
  const [message, setMessage] = useState('');

  async function handleAuth(e) {
    e.preventDefault();
    try {
      if (mode === 'signup') {
        const res = await operatorSignup({ email, password, theatreId });
        setMessage(res.message);
        await submitClaim({ theatreId, operatorName: email.split('@')[0], email }).catch(() => { });
        setMode('login');
      } else {
        const res = await operatorLogin({ email, password });
        setToken(res.data.token);
        setMessage(`Signed in (${res.data.claimStatus} claim for ${res.data.theatreId}).`);
      }
      notify('Operator session updated');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Authentication failed');
    }
  }

  async function handleCsv(e) {
    e.preventDefault();
    try {
      const res = await importOperatorCsv(token, csv);
      setMessage(`Imported ${res.data.accepted} shows (${res.data.rejected} rejected).`);
      notify('CSV imported');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'CSV import failed');
    }
  }

  return (
    <div className={`app stitch-page portal-screen ${theme}`}>
      <SiteHeader path="/portal" navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell"><div className="stitch-two-column portal-layout">
          <div className="portal-intro">
            <span className="stitch-kicker">ShowScout for theatres</span>
            <h1>Make your theatre <em>easy to find.</em></h1>
            <p>Put your screens on the map. Publish schedules, ticket prices, and seat availability directly to moviegoers across Kerala.</p>
            <div className="portal-benefits"><div><Check size={16} /><span>Publish with CSV or JSON feeds</span></div><div><Check size={16} /><span>Update showtimes and prices directly</span></div><div><Check size={16} /><span>Reach local audiences without commission</span></div></div>
            <div className="stitch-kpi-strip"><div className="stitch-kpi"><strong>₹0</strong><span>Commission</span></div><div className="stitch-kpi"><strong>CSV</strong><span>Easy updates</span></div></div>
          </div>
          <div className="stitch-panel portal-panel">
            <span className="stitch-kicker">Operator access</span>
            <h2>Manage your listings</h2>
            <div className="portal-tabs">
              <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>Sign in</button>
              <button type="button" className={mode === 'signup' ? 'active' : ''} onClick={() => setMode('signup')}>Claim & sign up</button>
            </div>
            {!token ? (
              <form onSubmit={handleAuth} className="portal-form">
                <label>Operator email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ops@theatre.in" /></label>
                <label>Password<input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Minimum 8 characters" /></label>
                {mode === 'signup' && <label>Theatre ID<input value={theatreId} onChange={(e) => setTheatreId(e.target.value)} placeholder="thr-1" /></label>}
                <button type="submit" className="primary-button">{mode === 'signup' ? 'Create operator account' : 'Sign in to portal'} <ArrowRight size={15} /></button>
              </form>
            ) : (
              <form onSubmit={handleCsv} className="portal-form">
                <label>CSV show schedule<textarea rows={4} value={csv} onChange={(e) => setCsv(e.target.value)} /></label>
                <button type="submit" className="primary-button">Upload CSV feed <ArrowRight size={15} /></button>
              </form>
            )}
            {message && <p className="directory-note">{message}</p>}
          </div>
        </div></section>
        {toast && <div className="toast"><Check size={15} /> {toast}</div>}
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function MoviesPage({ navigate, theme = 'light', mobileMenu, setMobileMenu, liveMovies = [], moviesLoading = false, onSelectMovie }) {
  const [items, setItems] = useState(() => (liveMovies.length ? liveMovies : readCachedLiveMovies() ?? []));
  const [loading, setLoading] = useState(() => (liveMovies.length ? false : moviesLoading));
  const [query, setQuery] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  const [statusFilter, setStatusFilter] = useState('all');
  useEffect(() => {
    if (liveMovies.length) {
      setItems(liveMovies);
      setLoading(false);
    }
  }, [liveMovies]);
  useEffect(() => {
    if (liveMovies.length) return undefined;
    let active = true;
    getMovies().then((response) => {
      if (!active) return;
      if (response.data.length) {
        if (response.meta?.source !== 'demo') writeCachedLiveMovies(response.data);
        setItems(response.data);
      }
      setLoading(false);
    }).catch(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [liveMovies.length]);
  const sourceMovies = useMemo(() => {
    const rawList = items.length ? items.filter((item) => Boolean(item.posterUrl)) : (loading ? [] : fallbackMovies);
    if (rawList.length < 5) return rawList;
    const trimFive = (list) => list.slice(0, Math.floor(list.length / 5) * 5);
    return [
      ...trimFive(rawList.filter((item) => (item.status ?? 'now_showing') === 'now_showing')),
      ...trimFive(rawList.filter((item) => (item.status ?? 'now_showing') === 'upcoming')),
    ];
  }, [items, loading]);
  const nowShowingCount = sourceMovies.filter((item) => (item.status ?? 'now_showing') === 'now_showing').length;
  const upcomingCount = sourceMovies.filter((item) => (item.status ?? 'now_showing') === 'upcoming').length;
  const visibleMovies = sourceMovies.filter((item) => {
    const matchesQuery = `${item.title} ${(item.languages ?? []).join(' ')} ${(item.genres ?? []).join(' ')}`.toLowerCase().includes(query.trim().toLowerCase());
    const matchesStatus = statusFilter === 'all' || (item.status ?? 'now_showing') === statusFilter;
    return matchesQuery && matchesStatus;
  });
  return (
    <div className={`app stitch-page movies-screen ${theme}`}>
      <SiteHeader path="/movies" navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell">
          <div className="stitch-hero movies-hero"><div className="stitch-hero-content movies-hero-content">
            <h1>Movies in <em>Kerala.</em></h1>
            <p>Browse films now showing and coming soon across Kerala. Choose a title to compare theatres, showtimes, and ticket prices.</p>
            <label className="stitch-search movies-search"><Search size={19} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search movies, languages, or formats..." aria-label="Search movies, languages, or formats" /><button type="button" aria-label="Clear movie search" onClick={() => setQuery('')}><X size={17} /></button></label>
          </div></div>
        </section>
        <section className="stitch-section movies-results">
          <div className="stitch-filter-row" role="group" aria-label="Filter movie release status">
            <button className={statusFilter === 'all' ? 'active' : ''} onClick={() => setStatusFilter('all')}>All movies <span>{sourceMovies.length}</span></button>
            <button className={statusFilter === 'now_showing' ? 'active' : ''} onClick={() => setStatusFilter('now_showing')}>Now showing <span>{nowShowingCount}</span></button>
            <button className={statusFilter === 'upcoming' ? 'active' : ''} onClick={() => setStatusFilter('upcoming')}>Coming soon <span>{upcomingCount}</span></button>
          </div>
          <div className="stitch-section-heading"><div><h2>On screen across Kerala</h2><p>{visibleMovies.length} movies in the current catalogue</p></div></div>
          <div className="stitch-movie-grid">
            {loading && !visibleMovies.length ? (
              Array.from({ length: 10 }, (_, idx) => <div className="stitch-movie-card movie-card-skeleton" key={`m-skel-${idx}`} aria-hidden="true" />)
            ) : (
              visibleMovies.map((item, index) => {
                const slug = item.slug ?? item.id;
                const detailUrl = `/movies/${encodeURIComponent(slug)}`;
                return (
                  <a className="stitch-movie-card" id={`movie-${slug}`} key={item.id ?? item.title} href={detailUrl} onClick={localLink(navigate, detailUrl)}>
                    <div className="stitch-movie-art" style={{ '--tile': [PALETTE.cyan, PALETTE.pink, PALETTE.magenta, PALETTE.plum][index % 4] }}>
                      {item.posterUrl ? <img src={item.posterUrl} alt={`${item.title} poster`} width="300" height="450" loading="lazy" /> : <Film size={26} />}
                      <div className="stitch-art-copy"><b>{item.title}</b><span>{item.source === 'demo' ? 'Demo catalogue' : item.status === 'upcoming' ? 'Coming soon' : 'Now showing'}</span></div>
                    </div>
                    <div className="stitch-movie-meta"><strong>{item.source === 'demo' ? `${item.languages?.[0] ?? item.language ?? 'English'} · Demo catalogue` : item.status === 'upcoming' ? `${item.languages?.[0] ?? item.language ?? 'English'} · Releasing ${item.releaseDate ? formatDateDDMMYY(item.releaseDate) : 'soon'}` : formatMovieCardMeta(item.languages?.[0] ?? item.language ?? 'English', item.genres, item.genre || 'In theatres')}</strong><span><span>★ {item.voteAverage ? Number(item.voteAverage).toFixed(1) : '—'}</span><span>{item.source === 'demo' ? 'Details →' : item.status === 'upcoming' ? 'Preview →' : 'Showtimes →'}</span></span></div>
                  </a>
                );
              })
            )}
          </div>
          {!loading && !visibleMovies.length && <p className="directory-note">No movies match your search. Try another title or language.</p>}
        </section>
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function formatDateChipLabel(isoDate) {
  if (!isoDate) return '';
  const parsed = new Date(`${isoDate}T00:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return formatDateDDMMYY(isoDate);
  const weekday = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short' }).format(parsed);
  return `${weekday} · ${formatDateDDMMYY(isoDate)}`;
}

function MovieDetailPage({ navigate, theme = 'light', mobileMenu, setMobileMenu, movieSlug, liveMovies = [] }) {
  const [movie, setMovie] = useState(() => liveMovies.find((item) => item.slug === movieSlug || item.id === movieSlug) ?? null);
  const [details, setDetails] = useState(null);
  const [dates, setDates] = useState([]);
  const [theatres, setTheatres] = useState([]);
  const [selectedDate, setSelectedDate] = useState('all');
  const [selectedDistrict, setSelectedDistrict] = useState('All');
  const [viewMode, setViewMode] = useState('list');
  const [selectedShow, setSelectedShow] = useState(null);
  const [toast, setToast] = useState('');
  const [status, setStatus] = useState('loading');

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
    setSelectedDistrict('All');
    getMovieDetail(movieSlug)
      .then((response) => {
        if (!active) return;
        setMovie(response.data ?? preloaded ?? null);
        setDetails(response.details ?? null);
        const nextDates = response.dates ?? [];
        setDates(nextDates);
        setSelectedDate(nextDates[0] ?? 'all');
        setTheatres(response.theatres ?? []);
        setStatus(response.data || preloaded ? 'ready' : 'missing');
      })
      .catch(() => {
        getMovies()
          .then((fallback) => {
            if (!active) return;
            const found = fallback.data.find((item) => item.slug === movieSlug || item.id === movieSlug) ?? preloaded ?? null;
            setMovie(found);
            setDetails(null);
            setDates([]);
            setTheatres([]);
            setStatus(found ? 'ready' : 'missing');
          })
          .catch(() => {
            if (active) setStatus(preloaded ? 'ready' : 'missing');
          });
      });
    return () => { active = false; };
  }, [movieSlug]);

  useEffect(() => { updateSeoMetadata(`/movies/${movieSlug}`, movie); }, [movieSlug, movie]);

  const dateFilteredTheatres = useMemo(() => {
    return theatres
      .map((theatre) => {
        const shows = (theatre.shows ?? []).filter(
          (show) => selectedDate === 'all' || String(show.startsAt ?? '').slice(0, 10) === selectedDate,
        );
        return shows.length ? { ...theatre, shows } : null;
      })
      .filter(Boolean);
  }, [theatres, selectedDate]);

  const availableDistricts = useMemo(() => {
    const counts = new Map();
    for (const theatre of dateFilteredTheatres) {
      if (theatre.district) counts.set(theatre.district, (counts.get(theatre.district) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [dateFilteredTheatres]);

  const visibleTheatres = useMemo(() => {
    if (selectedDistrict === 'All') return dateFilteredTheatres;
    return dateFilteredTheatres.filter((theatre) => theatre.district === selectedDistrict);
  }, [dateFilteredTheatres, selectedDistrict]);

  if (!movie && status === 'missing') return <NotFoundPage navigate={navigate} />;

  const poster = movie?.posterUrl || details?.posterUrl || '';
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
      <SiteHeader path="/movies" navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell">
          <div className="movie-detail-hero">
            {backdrop && <div className="movie-detail-backdrop" style={{ backgroundImage: `url(${backdrop})` }} aria-hidden="true" />}
            <div className="movie-detail-hero-grid">
              <div className="movie-detail-poster-wrap">
                {poster ? (
                  <img className="movie-detail-poster" src={poster} alt={`${movie?.title ?? 'Movie'} poster`} width="300" height="450" loading="eager" />
                ) : (
                  <div className="movie-detail-poster-fallback"><Film size={40} /></div>
                )}
              </div>
              <div className="movie-detail-summary">
                <div className="movie-detail-badges">
                  {movie?.status && (
                    <span className={`movie-detail-status ${movie.status === 'coming_soon' ? 'is-upcoming' : 'is-live'}`}>
                      {movie.status === 'coming_soon' ? 'Coming soon' : 'Now showing'}
                    </span>
                  )}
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
                  {languages.length > 0 && <span>{languages.join(' · ')}</span>}
                  {movie?.releaseDate && <span>Released {formatDateDDMMYY(movie.releaseDate)}</span>}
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
                      <span>{theatres.length} {theatres.length === 1 ? 'theatre' : 'theatres'} running</span>
                    </a>
                  )}
                  {details?.trailerUrl && (
                    <a className="movie-detail-secondary-btn" href={details.trailerUrl} target="_blank" rel="noopener noreferrer">
                      <span>Watch trailer</span>
                      <ArrowRight size={15} />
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
                <p>
                  {visibleTheatres.length > 0
                    ? `${visibleTheatres.length} ${visibleTheatres.length === 1 ? 'theatre' : 'theatres'} with scheduled shows`
                    : 'No active theatre showtimes are listed for this title right now.'}
                </p>
              </div>
              {visibleTheatres.length > 0 && (
                <div className="view-toggle" role="tablist" aria-label="Theatre view mode">
                  <button type="button" role="tab" aria-selected={viewMode === 'list'} className={viewMode === 'list' ? 'active' : ''} onClick={() => setViewMode('list')}>
                    <List size={14} /> List
                  </button>
                  <button type="button" role="tab" aria-selected={viewMode === 'map'} className={viewMode === 'map' ? 'active' : ''} onClick={() => setViewMode('map')}>
                    <Map size={14} /> Map
                  </button>
                </div>
              )}
            </div>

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
                    onClick={() => { setSelectedDate(date); setSelectedDistrict('All'); }}
                  >
                    {formatDateChipLabel(date)}
                  </button>
                ))}
              </div>
            )}

            {availableDistricts.length > 1 && (
              <div className="movie-detail-filter-bar is-districts" role="group" aria-label="Filter by district">
                <button
                  type="button"
                  className={`movie-detail-filter-pill ${selectedDistrict === 'All' ? 'is-active' : ''}`}
                  onClick={() => setSelectedDistrict('All')}
                >
                  All districts ({dateFilteredTheatres.length})
                </button>
                {availableDistricts.map(([district, count]) => (
                  <button
                    key={district}
                    type="button"
                    className={`movie-detail-filter-pill ${selectedDistrict === district ? 'is-active' : ''}`}
                    onClick={() => setSelectedDistrict(district)}
                  >
                    {district} ({count})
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
                city={selectedDistrict !== 'All' ? selectedDistrict : 'Kerala'}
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
                            <span>{theatre.district}</span>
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
                      <p className="movie-detail-data-note">Show data: {theatre.source ?? 'Provider'}{theatre.lastUpdatedAt ? ` · Updated ${minutesAgo(theatre.lastUpdatedAt)}` : ''}</p>

                      <div className="movie-detail-date-groups">
                        {[...showsByDate.entries()].map(([dateKey, shows]) => (
                          <div key={dateKey} className="movie-detail-date-group">
                            {selectedDate === 'all' && <div className="movie-detail-date-label">{formatDateChipLabel(dateKey)}</div>}
                            <div className="movie-detail-showtime-grid">
                              {shows.map((show) => {
                                const timeLabel = formatShowTime(show.startsAt);
                                const priceLabel = show.priceFromPaise != null ? rupees(show.priceFromPaise) : null;
                                const availClass = show.status === 'fast_filling' ? 'is-filling' : show.status === 'sold_out' ? 'is-sold' : '';
                                const availabilityLabel = show.status === 'fast_filling' ? 'Filling fast' : show.status === 'sold_out' ? 'Sold out' : show.status === 'cancelled' ? 'Cancelled' : show.availableSeats != null ? `${show.availableSeats} seats shown` : 'Availability not provided';
                                return (
                                  <button
                                    key={show.id}
                                    type="button"
                                    className={`movie-detail-showtime-btn ${availClass}`}
                                    onClick={() => setSelectedShow({
                                      theatre: { ...theatre, area: theatre.address },
                                      show: {
                                        ...show,
                                        time: timeLabel,
                                        price: show.priceFromPaise != null ? Math.round(show.priceFromPaise / 100) : null,
                                        availability: mapStatusToAvailability(show.status),
                                      },
                                    })}
                                  >
                                    <strong>{timeLabel}</strong>
                                    <span>{[show.format, show.language, priceLabel, availabilityLabel].filter(Boolean).join(' · ')}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
      {selectedShow && <ShowDrawer selected={selectedShow} onClose={() => setSelectedShow(null)} onNotify={notify} />}
      {toast && <div className="toast" role="status">{toast}</div>}
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function theatreInitials(name) {
  return (name ?? 'SC').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');
}

function TheatresPage({ navigate, theme = 'light', city = 'Ernakulam', onCityChange, onCompareTheatre, mobileMenu, setMobileMenu }) {
  const [selectedCity, setSelectedCity] = useState(city === 'Kochi' ? 'Ernakulam' : city);
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState('list');
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    let active = true;
    const slug = selectedCity.toLowerCase().replaceAll(' ', '-');
    const [lat, lng] = getDistrictMapCenter(selectedCity);
    const localCurated = createDistrictTheatres({ id: `reg-${slug}`, state: 'Kerala', district: selectedCity, city: selectedCity, slug, lat, lng, isActive: true });
    setItems(localCurated);
    setStatus('ready');
    getTheatres(selectedCity)
      .then((response) => {
        if (active && response.data?.length) { setItems(response.data); setStatus('ready'); }
      })
      .catch(() => {
        if (active) { setItems(localCurated); setStatus('ready'); }
      });
    return () => { active = false; };
  }, [selectedCity]);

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
      <SiteHeader path="/theatres" navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell">
          <div className="stitch-hero theatres-hero"><div className="stitch-hero-content theatres-hero-content">
            <h1>Find a <em>theatre.</em></h1>
            <p>Explore projection formats, premium sound, and venue details across cinema halls in Kerala. Select a district to find a screen near you.</p>
            <div className="stitch-kpi-strip">
              <div className="stitch-kpi"><strong>{visibleTheatres.length}</strong><span>Venues listed</span></div>
              <div className="stitch-kpi"><strong>14</strong><span>Districts</span></div>
            </div>
          </div></div>
        </section>
        <section className="stitch-section theatres-results">
          <div className="theatre-dir-controls stitch-theatre-controls">
            <label className="directory-select">District
              <select value={selectedCity} onChange={(event) => { const next = event.target.value; setSelectedCity(next); onCityChange?.(next); }}>
                {districts.map((district) => <option key={district} value={district}>{district}</option>)}
              </select>
            </label>
            <label className="theatre-dir-search stitch-search">
              <Search size={15} />
              <input value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Filter by theatre, format or sound..." aria-label="Filter theatres" />
            </label>
            <span className="theatre-results-count">{visibleTheatres.length} screens in {selectedCity}</span>
            <div className="view-toggle" role="tablist" aria-label="Theatres view mode">
              <button type="button" role="tab" aria-selected={viewMode === 'list'} className={viewMode === 'list' ? 'active' : ''} onClick={() => setViewMode('list')}>
                <List size={14} /> List
              </button>
              <button type="button" role="tab" aria-selected={viewMode === 'map'} className={viewMode === 'map' ? 'active' : ''} onClick={() => setViewMode('map')}>
                <Map size={14} /> Map
              </button>
            </div>
          </div>
          {status === 'loading' && <p className="directory-note">Finding cinemas in {selectedCity}…</p>}
          {status === 'error' && <p className="directory-note">The directory is temporarily unavailable. Try again shortly.</p>}
          {status === 'ready' && !visibleTheatres.length && <p className="directory-note">No theatres match your filter in {selectedCity}.</p>}
          {viewMode === 'map' ? (
            <MapView
              theatres={visibleTheatres.map((item, idx) => {
                const [lat, lng] = getDistrictMapCenter(selectedCity);
                return adaptApiTheatre(item, idx, { lat, lng });
              })}
              city={selectedCity}
              theme={theme}
              actionLabel="Compare shows"
              onSelect={(theatre) => onCompareTheatre(theatre, selectedCity)}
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
                    {((item.formats?.length ?? 0) > 0 || (item.soundSystems?.length ?? 0) > 0) && (
                      <div className="stitch-venue-stats">
                        {(item.formats ?? []).slice(0, 3).map((fmt) => <span key={fmt}>{fmt}</span>)}
                        {(item.soundSystems ?? []).slice(0, 2).map((snd) => <span className="sound-tag" key={snd}>{snd}</span>)}
                      </div>
                    )}
                    <div className="stitch-venue-actions">
                      <button type="button" onClick={() => onCompareTheatre(item, selectedCity)}>
                        {minPaise ? `From ${rupees(minPaise)}` : 'Compare shows'} <ArrowRight size={14} />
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
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function TheatreDetailPage({ navigate, theme = 'light', mobileMenu, setMobileMenu, theatreSlug }) {
  const [theatre, setTheatre] = useState(null);
  const [status, setStatus] = useState('loading');
  useEffect(() => {
    let active = true;
    Promise.all(PUBLIC_CITIES.map((city) => getTheatres(city.district).catch(() => ({ data: [] }))))
      .then((responses) => {
        const found = responses.flatMap((response) => response.data ?? []).find((item) => item.slug === theatreSlug && item.source !== 'demo' && item.dataQuality !== 'demo');
        if (active) { setTheatre(found ?? null); setStatus(found ? 'ready' : 'missing'); }
      });
    return () => { active = false; };
  }, [theatreSlug]);
  useEffect(() => { updateSeoMetadata(`/theatres/${theatreSlug}`, theatre); }, [theatreSlug, theatre]);
  if (status === 'missing') return <NotFoundPage navigate={navigate} />;
  return (
    <div className={`app stitch-page theatre-detail-screen ${theme}`}>
      <SiteHeader path="/theatres" navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell"><div className="stitch-hero theatres-hero"><div className="stitch-hero-content">
          <span className="stitch-kicker">Kerala cinema directory</span>
          <h1>{theatre?.name ?? 'Loading cinema details…'}</h1>
          {theatre?.address && <p>{theatre.address}</p>}
        </div></div></section>
        {theatre && <section className="stitch-section">
          <h2>Venue information</h2>
          <p>{theatre.address || 'Address not provided'}</p>
          {theatre.formats?.length > 0 && <p>Picture formats: {theatre.formats.join(', ')}</p>}
          {theatre.soundSystems?.length > 0 && <p>Sound systems: {theatre.soundSystems.join(', ')}</p>}
          <p>Source: {theatre.source}{theatre.lastUpdatedAt ? ` · Updated ${theatre.lastUpdatedAt}` : ''}.</p>
          <p>Schedules and ticket information appear when supplied by a source. Confirm the current details with the cinema.</p>
        </section>}
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function CityMoviesPage({ navigate, theme = 'light', mobileMenu, setMobileMenu, citySlug }) {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState('loading');
  const [cityName, setCityName] = useState(citySlug);
  useEffect(() => {
    let active = true;
    setStatus('loading');
    getCityMovies(citySlug).then((response) => {
      if (active) { setItems(response.data.filter((item) => item.source !== 'demo' && item.dataQuality !== 'demo')); setStatus('ready'); }
    }).catch(() => {
      if (active) { setItems([]); setStatus('ready'); };
    });
    return () => { active = false; };
  }, [citySlug]);
  const displayName = cityName.charAt(0).toUpperCase() + cityName.slice(1);
  return (
    <div className={`app stitch-page city-movies-screen ${theme}`}>
      <SiteHeader path="/cities" navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell"><div className="stitch-hero city-movies-hero"><div className="stitch-hero-content">
          <span className="stitch-kicker">Kerala cinema directory · {displayName}</span>
          <h1>Movies in <em>{displayName}.</em></h1>
          <p>Choose a film to see local theatres, showtimes, ticket prices, and available formats.</p>
        </div></div></section>
        {status === 'loading' && <p className="directory-note">Loading movies in {displayName}…</p>}
        <section className="stitch-section"><div className="stitch-section-heading"><div><h2>Playing in {displayName}</h2><p>Select a movie to compare your screens</p></div></div><div className="stitch-movie-grid">
          {items.map((item, index) => (
            <a className="stitch-movie-card" key={item.id} href={`/cities/${encodeURIComponent(citySlug)}/movies/${encodeURIComponent(item.slug)}`} onClick={localLink(navigate, `/cities/${encodeURIComponent(citySlug)}/movies/${encodeURIComponent(item.slug)}`)}>
              <div className="stitch-movie-art" style={{ '--tile': [PALETTE.cyan, PALETTE.pink, PALETTE.magenta, PALETTE.plum][index % 4] }}>
                {item.posterUrl ? <img src={item.posterUrl} alt={`${item.title} poster`} width="300" height="450" loading="lazy" /> : <Film size={26} />}
                <div className="stitch-art-copy"><b>{item.title}</b><span>{item.status ?? 'Now showing'}</span></div>
              </div>
              <div className="stitch-movie-meta"><strong>{item.language ?? 'Not provided'} · {item.releaseDate ? formatDateDDMMYY(item.releaseDate) : 'In theatres'}</strong><span><span>{item.status ?? 'Now showing'}</span><span>See theatres →</span></span></div>
            </a>
          ))}
        </div></section>
        {status === 'ready' && !items.length && <p className="directory-note">No movies found in {displayName}. Check back after a feed is ingested.</p>}
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function formatTimeHM(iso) {
  try {
    return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)).toUpperCase();
  } catch { return iso; }
}

function CityMovieTheatresPage({ navigate, theme = 'light', mobileMenu, setMobileMenu, citySlug, movieSlug }) {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState('loading');
  const [date, setDate] = useState(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()));
  const [movieTitle, setMovieTitle] = useState(movieSlug);
  const dateOptions = useMemo(() => {
    const now = new Date();
    const isoFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
    const labelFmt = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
    return Array.from({ length: 5 }, (_, offset) => {
      const d = new Date(now.getTime() + offset * 86_400_000);
      return { iso: isoFmt.format(d), label: offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : labelFmt.format(d) };
    });
  }, []);
  useEffect(() => {
    let active = true;
    setStatus('loading');
    getCityMovieTheatres(citySlug, movieSlug, date).then((response) => {
      if (active) { setItems(response.data); setStatus('ready'); }
    }).catch(() => {
      if (active) { setItems([]); setStatus('ready'); };
    });
    return () => { active = false; };
  }, [citySlug, movieSlug, date]);
  const displayName = movieTitle.charAt(0).toUpperCase() + movieTitle.slice(1).replace(/-/g, ' ');
  const cityDisplay = citySlug.charAt(0).toUpperCase() + citySlug.slice(1).replace(/-/g, ' ');
  return (
    <div className={`app stitch-page city-showtimes-screen ${theme}`}>
      <SiteHeader path="/cities" navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell"><div className="stitch-hero city-showtimes-hero"><div className="stitch-hero-content">
          <span className="stitch-kicker">{cityDisplay} · Kerala showtimes</span>
          <h1>{displayName} <em>showtimes.</em></h1>
          <p>Choose a screen and showtime in {cityDisplay}. Every listing includes theatre details, formats, and price information.</p>
        </div></div></section>
        <section className="stitch-section city-showtimes-content"><div className="stitch-section-heading"><div><h2>Theatres showing {displayName}</h2><p>Pick a date, then select a show to view seat prices</p></div></div><div className="date-strip">
          {dateOptions.map((item) => (
            <button className={date === item.iso ? 'active' : ''} key={item.iso} onClick={() => setDate(item.iso)}>
              <b>{new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit' }).format(new Date(item.iso))}</b><span>{item.label}</span>
            </button>
          ))}
        </div>
          {status === 'loading' && <p className="directory-note">Loading theatres for {displayName}…</p>}
          <div className="stitch-theatre-grid">
            {items.map((theatre, index) => (
              <article className="stitch-venue-card city-show-card" key={theatre.id}>
                <div className="stitch-venue-art" style={{ '--tile': [PALETTE.cyan, PALETTE.pink, PALETTE.magenta, PALETTE.plum][index % 4] }}>
                  <span className="theatre-monogram">{theatreInitials(theatre.name)}</span>
                  <span className="stitch-venue-badge">{theatre.shows?.length ?? 0} SHOWTIMES</span>
                </div>
                <div className="stitch-venue-body">
                  <h3>{theatre.name}</h3>
                  <p>{theatre.address ?? theatre.area}</p>
                  <div className="theatre-dir-tags">
                    {(theatre.formats ?? []).slice(0, 3).map((fmt) => <span key={fmt}>{fmt}</span>)}
                  </div>
                  <div className="shows">
                    <div className="show-header"><Freshness theatre={{ updated: theatre.lastUpdatedAt, source: theatre.source }} /></div>
                    <div className="show-chips">
                      {(theatre.shows ?? []).filter((s) => s.status !== 'cancelled').map((show) => {
                        const minPrice = show.prices?.length ? Math.min(...show.prices.map((p) => p.price)) : (show.priceFromPaise != null ? show.priceFromPaise / 100 : null);
                        const href = `/shows/${encodeURIComponent(show.id)}`;
                        const content = <>
                          <b>{formatTimeHM(show.startsAt)}</b>
                          {show.screen && <span> · {show.screen}</span>}
                          <strong>{minPrice != null ? `₹${minPrice}` : '—'}</strong>
                          <Availability value={show.status === 'selling' ? 'Plenty' : show.status === 'fast_filling' ? 'Filling fast' : 'Almost full'} />
                        </>;
                        return theatre.source !== 'demo' && show.source !== 'demo'
                          ? <a className="show-chip" key={show.id} href={href} onClick={localLink(navigate, href)}>{content}</a>
                          : <button className="show-chip" key={show.id} onClick={() => navigate(href)}>{content}</button>;
                      })}
                    </div>
                  </div>
                  <div className="transparency-bar" style={{ marginTop: 10 }}>
                    <Info size={14} />
                    <span style={{ fontSize: 9 }}>{theatre.source} · {minutesAgo(theatre.lastUpdatedAt)}</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
          {status === 'ready' && !items.length && <p className="directory-note">No theatres showing {displayName} in {cityDisplay} on {date}.</p>}
        </section>
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function ShowDetailPage({ navigate, theme = 'light', mobileMenu, setMobileMenu, showId }) {
  const [item, setItem] = useState(null);
  const [status, setStatus] = useState('loading');
  const data = item?.data ?? item;
  useEffect(() => { if (data) updateSeoMetadata(`/shows/${showId}`, data); }, [showId, data]);
  useEffect(() => {
    let active = true;
    setStatus('loading');
    getShow(showId).then((response) => {
      if (active) { setItem(response.data); setStatus('ready'); }
    }).catch(() => {
      if (active) { setItem(null); setStatus('error'); };
    });
    return () => { active = false; };
  }, [showId]);
  if (status === 'loading') return (
    <div className={`app stitch-page show-detail-screen ${theme}`}>
      <SiteHeader path="/shows" navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main"><section className="stitch-shell"><div className="stitch-hero show-detail-hero"><div className="stitch-hero-content"><span className="stitch-kicker">ShowScout / show details</span><h1>Loading show details…</h1></div></div></section></main>
      <SiteFooter navigate={navigate} />
    </div>
  );
  if (status === 'error' || !item) return (
    <div className={`app stitch-page show-detail-screen ${theme}`}>
      <SiteHeader path="/shows" navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main"><section className="stitch-shell"><div className="stitch-hero show-detail-hero"><div className="stitch-hero-content"><span className="stitch-kicker">ShowScout / show details</span><h1>Show not found.</h1><p>The showtime you requested is not available.</p><button className="primary-button" onClick={() => navigate('/theatres')}>Browse theatres <ArrowRight size={15} /></button></div></div></section></main>
      <SiteFooter navigate={navigate} />
    </div>
  );
  const bestPrice = data.prices?.length ? Math.min(...data.prices.map((p) => p.price ?? p.total)) : null;
  return (
    <div className={`app stitch-page show-detail-screen ${theme}`}>
      <SiteHeader path="/shows" navigate={navigate} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell"><div className="stitch-hero show-detail-hero"><div className="stitch-hero-content">
          <span className="stitch-kicker">{data.theatre?.name ?? 'Theatre'} · {data.screen ?? 'Screen 1'}</span>
          <h1>{data.movie?.title ?? 'Show Details'}</h1>
          <p>{formatTimeHM(data.startsAt ?? '')} · {data.language ?? 'Language not provided'} · {data.format ?? 'Format not provided'}</p>
        </div></div></section>
        <section className="stitch-section show-detail-prices">
          <div className="stitch-section-heading"><div><h2>Seat categories & prices</h2><p>Choose the ticket type that works for you</p></div>{bestPrice != null && <span className="show-detail-best-price">From ₹{bestPrice}</span>}</div>
          <div className="stitch-panel portal-form">
            <div className="directory-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
              {(data.prices ?? []).map((price, index) => (
                <article className="directory-card" key={price.id}>
                  <div className="directory-art" style={{ '--tile': [PALETTE.cyan, PALETTE.pink, PALETTE.magenta, PALETTE.plum][index % 4] }}>
                    <Armchair size={26} />
                  </div>
                  <b>{price.category}</b>
                  <strong>₹{price.price}</strong>
                  {price.total != null && price.total !== price.price && <small>incl. taxes & fees</small>}
                  {price.fetchedAt && <span style={{ fontSize: 9, color: 'var(--text-subtle)' }}>{minutesAgo(price.fetchedAt)}</span>}
                  {data.booking_url && (
                    <button type="button" className="primary-button" style={{ marginTop: 10 }} onClick={() => { navigate(data.booking_url); }}>
                      Book <ArrowRight size={14} />
                    </button>
                  )}
                </article>
              ))}
              {!data.prices?.length && <p className="directory-note">No seat categories published for this show yet.</p>}
            </div>
            <div className="transparency-bar" style={{ marginTop: 16 }}>
              <Info size={14} />
              <span style={{ fontSize: 9 }}>Source: {data.source ?? 'Not provided'} · Updated {minutesAgo(data.lastUpdatedAt ?? '')} · Status: {data.status ?? '—'}</span>
            </div>
          </div>
          <button className="primary-button" onClick={() => navigate('/theatres')}>Browse all theatres <ArrowRight size={15} /></button>
        </section>
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
