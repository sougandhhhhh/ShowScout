import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Armchair, ArrowRight, ArrowUpRight, Bell, CalendarDays, Check, ChevronDown, Clock, Film, Heart, Info, LayoutGrid, List, Map as MapIcon, MapPin, Menu, Moon, Play, Search, SlidersHorizontal, Sparkles, Star, Sun, Ticket, X, Zap } from 'lucide-react';
import './styles.css';
import './stitch-redesign.css';
import './logo.css';
import './ui-polish.css';
import './pwa.js';
import { Logo } from './Logo.jsx';
import { WelcomeModal } from './WelcomeModal.jsx';
import { DISTRICT_ICONS } from './districtIcons.js';
import { LocationModal } from './components/LocationModal.jsx';
import { MoviePosterImage } from './components/MoviePosterImage.jsx';
import { SearchOverlay } from './components/SearchOverlay.jsx';
import { ShowtimeTile } from './components/ShowtimeTile.jsx';
import { KeralaLiveDashboard } from './components/KeralaLiveDashboard.jsx';
import { ThemedBackground } from './components/ThemedBackground.jsx';
import { DISTRICT_GROUPS, TIME_OF_DAY_GROUPS, districtLabel, nearestDistrict, resolveDistrictQuery, timeOfDayBucket } from './regions.js';
import { toggleTheme, useTheme } from './theme.js';
import { createAlert, getAllKeralaTheatres, getBmsMonitorStatus, getBmsScraperLogs, getBmsScraperStatus, getCompare, getCityMovies, getCityMovieTheatres, getCoverage, getDistrictOverview, getFormats, getKeralaMovieDetail, getKeralaMovies, getKeralaTheatreDetail, getKeralaTheatres, getLocationTheatres, getMovieDetail, getMovies, getShow, getTheatres, getTheatresNearby, importBmsMonitorFeed, importOperatorCsv, operatorLogin, operatorSignup, runBmsScraper, submitClaim, syncBmsMonitor } from './api.ts';
import { hasVerifiedTheatreLocation, minutesAgo, rupees } from '@showscout/shared';
import { createDistrictTheatres, getDistrictMapCenter } from '@showscout/providers/demo';
import { PUBLIC_CITIES, PUBLIC_FORMATS, updateSeoMetadata } from './seo.js';
import { findKeralaMovieRecord, findKeralaMovieRecords, mapKeralaMovieRecord, mapKeralaShowtimesToTheatres, mapKeralaTheatreRecord, mergeMovieCatalogs, mergeTheatreCatalogs } from './movieShowtimes.js';

const PALETTE = { cyan: 'var(--brand)', pink: 'var(--accent)', magenta: 'var(--accent-text)', plum: 'var(--brand)', gray: 'var(--text-subtle)' };
const districts = PUBLIC_CITIES.map((city) => city.district).sort((a, b) => a.localeCompare(b));

function districtLocation(cityName) {
  const district = DISTRICT_GROUPS.flatMap((group) => group.districts)
    .find((item) => item.name.toLowerCase() === String(cityName ?? '').toLowerCase());
  if (!district) return null;
  return {
    locationId: null,
    canonicalName: district.name,
    locationType: 'DISTRICT',
    districtName: district.name,
    districtAssignment: 'administrative',
    latitude: district.lat,
    longitude: district.lng,
    source: 'ShowScout district reference point',
  };
}

function persistedLocation() {
  try {
    const saved = JSON.parse(localStorage.getItem('showscout-location') ?? 'null');
    if (saved && Number.isFinite(saved.latitude) && Number.isFinite(saved.longitude)) return saved;
    return districtLocation(localStorage.getItem('showscout-city') ?? 'Ernakulam');
  } catch {
    return districtLocation('Ernakulam');
  }
}

function localLink(navigate, url) {
  return (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(url);
  };
}

function SiteFooter({ navigate }) {
  const links = [
    ['/about', 'About'],
    ['/terms', 'Terms'],
    ['/privacy', 'Privacy'],
  ];
  return (
    <footer>
      <div>
        <Logo compact />
        <p style={{ margin: 0, fontSize: 13 }}>Find shows. Compare theatres. Decide better.</p>
      </div>
      <nav aria-label="Footer">
        {links.map(([url, label]) => (
          <a key={url} href={url} onClick={localLink(navigate, url)}>{label}</a>
        ))}
      </nav>
    </footer>
  );
}

const CONTINUE_JOURNEY_KEY = 'showscout-last-journey-v1';

function readContinueJourney() {
  try {
    const raw = localStorage.getItem(CONTINUE_JOURNEY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.title || !parsed?.city) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeContinueJourney(payload) {
  try {
    if (!payload?.title) return;
    localStorage.setItem(CONTINUE_JOURNEY_KEY, JSON.stringify(payload));
  } catch { /* ignore */ }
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
  { id: 'thr-1', name: 'PVR Lulu Mall', area: 'Edappally · Kochi', imageUrl: '/theatres/pvr-logo.jpg', lat: 10.027913, lng: 76.3081097, mapLocationVerified: true, distance: '4.2 km', eta: '18 min', rating: '4.5', formats: ['4DX', '4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], price: 180, source: 'demo', updated: '4 min ago', verified: true, accent: PALETTE.cyan, shows: [{ id: 'show-0-0-0', time: '10:15 AM', price: 180, priceFromPaise: 18000, format: '4DX', soundSystem: 'Dolby Atmos', language: 'Malayalam', availableSeats: 37, source: 'demo', availability: 'Plenty' }, { id: 'show-0-1-0', time: '1:15 PM', price: 190, priceFromPaise: 19000, format: '4K RGB Laser', soundSystem: 'Dolby 7.1', language: 'Malayalam', availableSeats: 37, source: 'demo', availability: 'Plenty' }, { id: 'show-0-2-0', time: '4:15 PM', price: 200, priceFromPaise: 20000, format: '3D', soundSystem: 'Dolby Atmos', language: 'Malayalam', availableSeats: 37, source: 'demo', availability: 'Plenty' }, { id: 'show-0-3-0', time: '7:15 PM', price: 210, priceFromPaise: 21000, format: '2K Digital', soundSystem: 'Dolby 7.1', language: 'Malayalam', availableSeats: 37, source: 'demo', availability: 'Filling fast' }] },
  { id: 'thr-2', name: 'Cinepolis Centre Square', area: 'MG Road · Kochi', imageUrl: '/theatres/cinepolis-logo.jpg', lat: 9.9778722, lng: 76.2831639, mapLocationVerified: true, distance: '2.8 km', eta: '12 min', rating: '4.3', formats: ['IMAX', '4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], price: 150, source: 'demo', updated: '4 min ago', verified: true, accent: PALETTE.magenta, shows: [{ id: 'show-1-0-0', time: '10:15 AM', price: 150, priceFromPaise: 15000, format: 'IMAX', soundSystem: 'Dolby Atmos', language: 'Malayalam', availableSeats: 50, source: 'demo', availability: 'Plenty' }, { id: 'show-1-1-0', time: '1:15 PM', price: 160, priceFromPaise: 16000, format: '4K RGB Laser', soundSystem: 'Dolby 7.1', language: 'Malayalam', availableSeats: 50, source: 'demo', availability: 'Plenty' }, { id: 'show-1-2-0', time: '4:15 PM', price: 170, priceFromPaise: 17000, format: '3D', soundSystem: 'Dolby Atmos', language: 'Malayalam', availableSeats: 50, source: 'demo', availability: 'Filling fast' }, { id: 'show-1-3-0', time: '7:15 PM', price: 180, priceFromPaise: 18000, format: '2K Digital', soundSystem: 'Dolby 7.1', language: 'Malayalam', availableSeats: 50, source: 'demo', availability: 'Almost full' }] },
  { id: 'thr-3', name: 'Shenoys Theatre', area: 'MG Road · Kochi', imageUrl: '/theatres/shenoys-real.jpg', lat: 9.9774835, lng: 76.2841154, mapLocationVerified: true, distance: '3.1 km', eta: '14 min', rating: '4.2', formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], price: 120, source: 'demo', updated: '4 min ago', verified: false, accent: PALETTE.pink, shows: [{ id: 'show-2-0-0', time: '10:15 AM', price: 120, priceFromPaise: 12000, format: '4K RGB Laser', soundSystem: 'Dolby Atmos', language: 'Malayalam', availableSeats: 63, source: 'demo', availability: 'Plenty' }, { id: 'show-2-1-0', time: '1:15 PM', price: 130, priceFromPaise: 13000, format: '2K Digital', soundSystem: 'Dolby 7.1', language: 'Malayalam', availableSeats: 63, source: 'demo', availability: 'Plenty' }] },
  { id: 'thr-4', name: 'Vanitha Vineetha', area: 'Edappally · Kochi', imageUrl: '/theatres/vanitha-badge.svg', lat: 10.0308958484, lng: 76.3098943102, mapLocationVerified: true, distance: '5.6 km', eta: '22 min', rating: '4.4', formats: ['4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'DTS:X'], price: 200, source: 'demo', updated: '4 min ago', verified: true, accent: PALETTE.plum, shows: [{ id: 'show-3-0-0', time: '10:15 AM', price: 200, priceFromPaise: 20000, format: '4K RGB Laser', soundSystem: 'Dolby Atmos', language: 'Malayalam', availableSeats: 76, source: 'demo', availability: 'Plenty' }, { id: 'show-3-1-0', time: '1:15 PM', price: 210, priceFromPaise: 21000, format: '3D', soundSystem: 'DTS:X', language: 'Malayalam', availableSeats: 76, source: 'demo', availability: 'Plenty' }] },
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

function getTodayIstIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function normalizeDateIso(value) {
  if (!value) return null;
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function isFutureReleaseDate(value) {
  const iso = normalizeDateIso(value);
  return Boolean(iso && iso > getTodayIstIso());
}

function resolveUiMovieStatus(movie, dates = [], theatres = []) {
  if (!movie) return 'now_showing';
  const today = getTodayIstIso();
  const hasShows = (theatres?.length ?? 0) > 0 || (dates?.length ?? 0) > 0 || Number(movie.activeShowtimesCount) > 0;
  const futureRelease = isFutureReleaseDate(movie.releaseDate);
  const futureShowsOnly = (dates?.length ?? 0) > 0 && dates.every((d) => String(d).slice(0, 10) > today);
  if (movie.status === 'advance_booking') return 'advance_booking';
  if (futureRelease || futureShowsOnly) return hasShows ? 'advance_booking' : 'upcoming';
  if (movie.status === 'upcoming' || movie.status === 'coming_soon') return hasShows ? 'advance_booking' : 'upcoming';
  return 'now_showing';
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

function movieLanguageLabel(movie) {
  const languages = movie?.languages ?? (movie?.language ? [movie.language] : []);
  return languages.length > 1 ? 'Multi Lang' : languages[0] ?? 'Not provided';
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

function formatSourceLabel(source) {
  if (source === 'bms' || source === 'bookmyshow') return 'BookMyShow';
  if (source === 'district') return 'District by Zomato';
  if (source === 'combined') return 'BookMyShow + District by Zomato';
  if (source === 'scraped') return 'Scraped listing';
  if (source === 'operator' || source === 'operator_csv') return 'Operator Reported';
  if (source === 'openstreetmap' || source === 'curated+openstreetmap') return 'OpenStreetMap';
  return 'Demo';
}

function adaptApiTheatre(theatre, index, region) {
  const accentList = [PALETTE.cyan, PALETTE.magenta, PALETTE.pink, PALETTE.plum];
  const distKm = region ? approxDistanceKm(region.lat, region.lng, theatre.lat, theatre.lng) : 2.5 + index * 0.9;
  const mapLocationVerified = hasValidCoords(theatre);
  const hasCoords = hasMapCoords(theatre);
  const shows = (theatre.shows ?? []).map((show) => ({
    id: show.id,
    time: formatShowTime(show.startsAt),
    price: show.priceFromPaise > 0 ? Math.round(show.priceFromPaise / 100) : null,
    priceFromPaise: show.priceFromPaise,
    currency: show.currency ?? 'INR',
    format: show.formatRaw || show.format,
    formatRaw: show.formatRaw ?? show.format ?? null,
    formatSlug: show.formatSlug ?? null,
    soundSystem: show.soundSystem,
    language: show.language,
    availableSeats: show.availableSeats,
    bookingUrl: show.bookingUrl ?? theatre.sourceUrl ?? null,
    listingStatus: show.listingStatus ?? (show.status === 'stale' ? 'stale' : 'active'),
    fetchedAt: show.fetchedAt ?? show.lastUpdatedAt,
    source: show.source,
    dataQuality: show.dataQuality,
    availability: mapStatusToAvailability(show.status),
  }));
  const priced = shows.map((s) => s.price).filter((p) => p != null && p > 0);
  const minPrice = priced.length ? Math.min(...priced) : null;
  return {
    id: theatre.id,
    slug: theatre.slug,
    name: theatre.name,
    area: theatre.address,
    pin: theatre.pin ?? null,
    sourceHub: theatre.sourceHub ?? null,
    sourceUrl: theatre.sourceUrl ?? null,
    imageUrl: theatre.imageUrl,
    lat: theatre.lat,
    lng: theatre.lng,
    // The map re-checks these, so they must survive this mapping.
    locationSource: theatre.locationSource ?? null,
    locationVerificationStatus: theatre.locationVerificationStatus ?? null,
    lastLocationVerifiedAt: theatre.lastLocationVerifiedAt ?? null,
    mapLocationVerified,
    distance: hasCoords ? `${distKm.toFixed(1)} km` : 'Exact location unavailable',
    distanceKm: hasCoords ? distKm : Number.POSITIVE_INFINITY,
    eta: hasCoords ? `${Math.max(5, Math.round(distKm * 3.5))} min` : '—',
    rating: theatre.rating ? theatre.rating.toFixed(1) : '—',
    formats: theatre.formats?.length ? theatre.formats : ['2K Digital'],
    soundSystems: theatre.soundSystems ?? [],
    price: minPrice,
    source: formatSourceLabel(theatre.source),
    updated: minutesAgo(theatre.lastUpdatedAt),
    lastUpdatedAt: theatre.lastUpdatedAt,
    verified: Boolean(theatre.verified),
    accent: accentList[index % accentList.length],
    shows,
  };
}

function Poster({ movie }) {
  return (
    <div className="poster" style={{ '--poster': movie.accent }}>
      <MoviePosterImage movie={movie} className="poster-image" />
    </div>
  );
}

function Freshness({ theatre }) {
  return <span className="freshness">Source: {theatre.source} · Updated {theatre.updated}</span>;
}

function Availability({ value }) {
  const tone = value === 'Plenty' ? 'green' : value === 'Filling fast' ? 'cyan' : 'pink';
  return <span className={`availability ${tone}`}><i /> {value}</span>;
}

function VenueCardSkeleton() {
  return (
    <article className="venue-card-skeleton stitch-venue-card" aria-hidden="true">
      <div className="venue-art stitch-venue-art" />
      <div className="venue-body stitch-venue-body">
        <div className="venue-title" />
        <div className="venue-location" />
        <div className="venue-tags format-tags">
          <div className="venue-tag" />
          <div className="venue-tag" />
          <div className="venue-tag" />
        </div>
        <div className="venue-footer stitch-venue-actions">
          <div className="venue-freshness" />
          <div className="venue-button" />
        </div>
      </div>
    </article>
  );
}

function TicketStubSkeleton() {
  return (
    <button className="ticket-stub-skeleton ticket-stub-tile" type="button" aria-hidden="true" disabled>
      <div className="stub-time" />
      <div className="stub-format" />
      <div className="stub-bottom">
        <div className="stub-price" />
        <div className="stub-availability" />
      </div>
    </button>
  );
}

function TheatreShowtimeSkeleton({ count = 4 }) {
  return (
    <div className="ticket-stub-grid" role="list" aria-label="Loading showtimes">
      {Array.from({ length: count }, (_, i) => (
        <TicketStubSkeleton key={i} />
      ))}
    </div>
  );
}

function MovieCardSkeleton() {
  return (
    <div className="stitch-movie-card movie-card-skeleton" aria-hidden="true" />
  );
}

function ThemeControl({ resolved }) {
  const buttonRef = useRef(null);
  useEffect(() => {
    const onKey = (event) => {
      const target = event.target;
      const typing = target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (!typing && event.shiftKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        toggleTheme(buttonRef.current);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const label = resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  function handleToggle(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const clicked = event.detail > 0 && (event.clientX || event.clientY);
    toggleTheme(clicked
      ? { x: event.clientX, y: event.clientY }
      : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  }
  return (
    <div className="theme-control">
      <button ref={buttonRef} type="button" className="icon-button theme-arc-toggle" onClick={handleToggle} aria-label={label} aria-pressed={resolved === 'dark'} title={`${label} · Shift+D`}>
        <span className="theme-arc-icon" aria-hidden="true">
          <Sun size={17} className="theme-icon theme-icon-sun" />
          <Moon size={17} className="theme-icon theme-icon-moon" />
        </span>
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
        {districtLabel(city)} <ChevronDown size={14} />
      </button>
      {open && (
        <div className="city-menu" role="listbox" aria-label="Choose a Kerala district">
          {districts.map((district) => (
            <button key={district} role="option" aria-selected={city === district} onClick={() => { onChange(district); setOpen(false); }}>
              {districtLabel(district)}
              {city === district && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const DISTRICT_ACCENTS = {
  Alappuzha: 'var(--brand)', Ernakulam: 'var(--accent)', Idukki: 'var(--brand)', Kannur: 'var(--accent)',
  Kasaragod: 'var(--brand)', Kollam: 'var(--accent)', Kottayam: 'var(--brand)', Kozhikode: 'var(--accent)',
  Malappuram: 'var(--brand)', Palakkad: 'var(--accent)', Pathanamthitta: 'var(--brand)',
  Thiruvananthapuram: 'var(--accent)', Thrissur: 'var(--brand)', Wayanad: 'var(--accent)',
};

function CityChangeLoading({ city }) {
  const icon = DISTRICT_ICONS[city];
  return (
    <div className="welcome-backdrop city-change-backdrop" role="status" aria-live="polite" aria-label={`Loading ${districtLabel(city)}`}>
      <div className="welcome-ambient-orbit orbit-one" />
      <div className="welcome-ambient-orbit orbit-two" />
      <div className="welcome-modal city-change-modal">
        <div className="welcome-cities-stage">
          <div className="welcome-confirm-stage" style={{ '--city-accent': DISTRICT_ACCENTS[city] ?? 'var(--accent)' }}>
            <div className="welcome-confirm-emblem-wrap">
              <span className="welcome-pulse-ring ring-a" />
              <span className="welcome-pulse-ring ring-b" />
              <div className="welcome-confirm-emblem">
                {icon ? <span className="welcome-city-icon" dangerouslySetInnerHTML={{ __html: icon }} /> : <MapPin size={36} />}
                <span className="welcome-confirm-check"><Check size={14} /></span>
              </div>
            </div>
            <span className="welcome-eyebrow">DESTINATION LOCKED</span>
            <h2>Welcome to <em>{districtLabel(city)}</em></h2>
            <p>Loading theatres, screen formats &amp; live showtimes…</p>
            <div className="welcome-progress-track"><span className="welcome-progress-bar" /></div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SiteHeader({ path, navigate, city = 'Ernakulam', selectedLocation = persistedLocation(), onOpenLocation, onOpenSearch, resolved, mobileMenu, setMobileMenu }) {
  const navItems = [
    ['/movies', 'Movies'],
    ['/theatres', 'Theatres'],
    ['/formats', 'Formats'],
  ];
  const isNavActive = (url) => {
    if (path === url) return true;
    if (url === '/movies' && path.startsWith('/movies/')) return true;
    if (url === '/theatres' && (path.startsWith('/theatres/') || path.startsWith('/cities'))) return true;
    if (url === '/formats' && path.startsWith('/formats/')) return true;
    return false;
  };
  return (
    <>
      <header className="topbar stitch-topbar">
        <a href="/" className="brand stitch-brand" onClick={localLink(navigate, '/')} aria-label="ShowScout home"><Logo /></a>
        <nav aria-label="Primary" className={`stitch-nav ${mobileMenu ? 'open' : ''}`}>
          {navItems.map(([url, label]) => (
            <a key={url} className={isNavActive(url) ? 'nav-active' : ''} href={url} onClick={localLink(navigate, url)}>{label}</a>
          ))}
        </nav>
        <div className="header-actions">
          {onOpenSearch && (
            <button type="button" className="header-search-btn" onClick={onOpenSearch} aria-label="Search movies, theatres and districts">
              <Search size={15} />
              <span className="header-search-kbd" aria-hidden="true">/</span>
            </button>
          )}
          {onOpenLocation && (
            <button type="button" className="header-city-btn" onClick={onOpenLocation} aria-label={`Selected location: ${selectedLocation ? `${selectedLocation.canonicalName}, ${districtLabel(selectedLocation.districtName)}` : districtLabel(city)}. Click to change location`}>
              <MapPin size={15} />
              <span>{selectedLocation?.canonicalName ?? districtLabel(city)}</span>
              <ChevronDown size={13} />
            </button>
          )}
          <ThemeControl resolved={resolved} />
        </div>
      </header>
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <a className={path === '/' ? 'active' : ''} href="/" onClick={localLink(navigate, '/')}><Search size={18} /><span>Home</span></a>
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
    language: movieLanguageLabel(movie),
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
    return liveOnly.length ? mapLiveMovies(mergeMovieCatalogs([], liveOnly)) : null;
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
  const [timeOfDay, setTimeOfDay] = useState('all');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [availableOnly, setAvailableOnly] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [beamSweep, setBeamSweep] = useState(() => {
    try {
      if (sessionStorage.getItem('showscout-beam-seen')) return false;
      sessionStorage.setItem('showscout-beam-seen', '1');
      return true;
    } catch { return false; }
  });
  const [continueJourney, setContinueJourney] = useState(() => readContinueJourney());
  const [showContinue, setShowContinue] = useState(true);
  const [city, setCity] = useState(() => {
    try {
      const saved = localStorage.getItem('showscout-city');
      return saved && districts.includes(saved) ? saved : 'Ernakulam';
    } catch { return 'Ernakulam'; }
  });
  const [selectedLocation, setSelectedLocation] = useState(() => persistedLocation());
  const [showWelcome, setShowWelcome] = useState(() => {
    try { return !localStorage.getItem('showscout-onboarded'); } catch { return false; }
  });
  const [cityTransition, setCityTransition] = useState(null);
  const cityTransitionTimer = useRef(null);
  const { resolved } = useTheme();
  const [liked, setLiked] = useState(new Set());
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState('');
  const [dataState, setDataState] = useState({ status: 'loading', quality: 'demo', source: 'demo', lastUpdatedAt: null });
  const [coverageData, setCoverageData] = useState(null);
  const [nearestTheatres, setNearestTheatres] = useState([]);
  const [showAllFeaturedMovies, setShowAllFeaturedMovies] = useState(false);
  const [displayMovies, setDisplayMovies] = useState(() => cachedLiveMovies ?? []);
  const [moviesLoading, setMoviesLoading] = useState(() => !cachedLiveMovies?.length);
  const [apiTheatres, setApiTheatres] = useState([]);
  const [crossPlatform, setCrossPlatform] = useState(null);

  useEffect(() => {
    const handler = () => setPath(window.location.pathname);
    window.addEventListener('popstate', handler);
    return () => window.removeEventListener('popstate', handler);
  }, []);

  useEffect(() => {
    const onShortcut = (event) => {
      const target = event.target;
      const typing = target instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);
      if (!typing && event.key === '/') {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);

  useEffect(() => {
    updateSeoMetadata(path);
  }, [path]);

  useEffect(() => {
    if (!beamSweep) return undefined;
    const t = window.setTimeout(() => setBeamSweep(false), 850);
    return () => window.clearTimeout(t);
  }, [beamSweep]);

  useEffect(() => {
    let active = true;
    getCoverage().then((res) => {
      if (active && res?.data) setCoverageData(res.data);
    }).catch(() => {});
    getMovies().then((response) => {
      if (!active) return;
      if (response.data.length) {
        const liveMovies = mapLiveMovies(mergeMovieCatalogs([], response.data));
        if (response.meta?.source !== 'demo') writeCachedLiveMovies(response.data);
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
        setNearestTheatres(response.data.nearestTheatres ?? []);
        setCrossPlatform(response.data.crossPlatform ?? null);
        setDataState({ status: 'ready', quality: response.meta?.dataQuality ?? 'demo', source: response.meta?.source ?? 'demo', lastUpdatedAt: response.meta?.lastUpdatedAt ?? null });
      })
      .catch(() => {
        if (!active) return;
        setApiTheatres([]);
        setNearestTheatres([]);
        setCrossPlatform(null);
        setDataState({ status: 'offline', quality: 'demo', source: 'offline', lastUpdatedAt: null });
      });
    return () => { active = false; };
  }, [activeMovie?.id, activeMovie?.slug, city, dateIso, sort]);

  useEffect(() => {
    const match = displayMovies.find((movie) => movie.title.toLowerCase().includes(submittedQuery.toLowerCase()));
    if (submittedQuery && match) setActiveMovie(match);
  }, [submittedQuery, displayMovies]);

  function navigate(url) {
    const target = new URL(url, window.location.origin);
    const apply = () => {
      window.history.pushState({}, '', `${target.pathname}${target.search}${target.hash}`);
      setPath(target.pathname);
      setMobileMenu(false);
      if (target.hash) window.requestAnimationFrame(() => document.getElementById(decodeURIComponent(target.hash.slice(1)))?.scrollIntoView({ behavior: 'smooth' }));
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!reduceMotion && typeof document !== 'undefined' && typeof document.startViewTransition === 'function') {
      document.startViewTransition(apply);
    } else {
      apply();
    }
  }

  function recordJourney(movieObj, theatreName) {
    if (!movieObj?.title) return;
    const next = { title: movieObj.title, slug: movieObj.slug ?? movieObj.id, city, theatreName };
    writeContinueJourney(next);
    setContinueJourney(next);
  }

  function selectCityDirect(nextCity) {
    if (!nextCity) return;
    const nextLocation = districtLocation(nextCity);
    setSelectedLocation(nextLocation);
    try {
      if (nextLocation) localStorage.setItem('showscout-location', JSON.stringify(nextLocation));
      else localStorage.removeItem('showscout-location');
    } catch { }
    if (nextCity === city) return;
    try { localStorage.setItem('showscout-city', nextCity); } catch { }
    changeHomeCity(nextCity);
  }

  function selectLocationDirect(place) {
    const latitude = Number(place?.latitude);
    const longitude = Number(place?.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    const districtName = resolveDistrictQuery(place?.district_name) ?? nearestDistrict(latitude, longitude);
    const nextCity = districts.find((district) => district.toLowerCase() === String(districtName ?? '').toLowerCase());
    if (!nextCity) return;
    const selection = {
      locationId: place.location_id ?? null,
      canonicalName: place.canonical_name ?? place.display_name ?? `Near ${nextCity}`,
      locationType: place.location_type ?? 'LOCALITY',
      districtName: nextCity,
      districtAssignment: place.district_assignment ?? 'administrative',
      latitude,
      longitude,
      source: place.source ?? 'OpenStreetMap Nominatim',
    };
    setSelectedLocation(selection);
    try {
      localStorage.setItem('showscout-location', JSON.stringify(selection));
      localStorage.setItem('showscout-city', nextCity);
    } catch { }
    if (nextCity !== city) changeHomeCity(nextCity);
    else notify(`Now exploring ${selection.canonicalName}, ${nextCity}`);
  }

  const headerProps = {
    city,
    selectedLocation,
    onOpenLocation: () => setLocationOpen(true),
    onOpenSearch: () => setSearchOpen(true),
    resolved,
    mobileMenu,
    setMobileMenu,
  };

  function routePage(currentPath) {
    if (currentPath === '/map') return <MapPage navigate={navigate} theme={resolved} city={city} {...headerProps} onSelect={(theatre) => { setSelected({ theatre, show: theatre.shows[0] ?? { time: 'Directory only', price: null, source: theatre.source, availability: 'Plenty' } }); navigate('/'); }} />;
    if (currentPath === '/showtimes') return <ShowtimesPage navigate={navigate} theme={resolved} city={city} onSelectCity={selectCityDirect} movies={displayMovies} theatres={apiTheatres} crossPlatform={crossPlatform} activeMovie={activeMovie} setActiveMovie={setActiveMovie} dateOptions={dateOptions} dateIso={dateIso} setDateIso={setDateIso} format={format} setFormat={setFormat} sound={sound} setSound={setSound} timeOfDay={timeOfDay} setTimeOfDay={setTimeOfDay} sort={sort} setSort={setSort} dataState={dataState} liked={liked} onLike={toggleLike} onSelectShow={(theatre, show) => { recordJourney(activeMovie, theatre.name); setSelected({ theatre, show }); }} {...headerProps} />;
    if (currentPath === '/search') return <SearchResultsPage navigate={navigate} theme={resolved} movies={displayMovies} theatres={apiTheatres} onSelectCity={selectCityDirect} {...headerProps} />;
    const cityMatch = currentPath.match(/^\/cities\/([^/]+)$/);
    if (cityMatch) return <CityMoviesPage navigate={navigate} theme={resolved} {...headerProps} citySlug={cityMatch[1]} />;
    const theatreMatch = currentPath.match(/^\/cities\/([^/]+)\/movies\/([^/]+)$/);
    if (theatreMatch) return <CityMovieTheatresPage navigate={navigate} theme={resolved} {...headerProps} citySlug={theatreMatch[1]} movieSlug={theatreMatch[2]} />;
    const theatreDetailMatch = currentPath.match(/^\/theatres\/([^/]+)$/);
    if (theatreDetailMatch) return <TheatreDetailPage navigate={navigate} theme={resolved} {...headerProps} theatreSlug={decodeURIComponent(theatreDetailMatch[1])} />;
    const showMatch = currentPath.match(/^\/shows\/([^/]+)$/);
    if (showMatch) return <ShowDetailPage navigate={navigate} theme={resolved} {...headerProps} showId={showMatch[1]} />;
    const movieMatch = currentPath.match(/^\/movies\/([^/]+)$/);
    if (movieMatch) return <MovieDetailPage navigate={navigate} theme={resolved} {...headerProps} movieSlug={decodeURIComponent(movieMatch[1])} liveMovies={displayMovies} />;
    const formatMatch = currentPath.match(/^\/formats\/([^/]+)$/);
    if (formatMatch) return <FormatDetailPage navigate={navigate} theme={resolved} {...headerProps} formatSlug={formatMatch[1]} />;
    if (currentPath === '/movies') return <MoviesPage navigate={navigate} theme={resolved} {...headerProps} />;
    if (currentPath === '/theatres') return <TheatresPage navigate={navigate} theme={resolved} {...headerProps} onCityChange={selectCityDirect} onCompareTheatre={(theatre, district) => { selectCityDirect(district); setQuery(theatre.name); setSubmittedQuery(theatre.name); const tKey = theatre.slug || theatre.id || theatre.name; navigate(`/showtimes?city=${encodeURIComponent(district.toLowerCase())}&theatre=${encodeURIComponent(tKey)}`); notify(`Comparing shows at ${theatre.name}`); }} />;
    if (currentPath === '/alerts') return <AlertsPage navigate={navigate} theme={resolved} {...headerProps} theatres={apiTheatres} notify={notify} toast={toast} />;
    if (currentPath === '/formats') return <FormatsPage navigate={navigate} theme={resolved} {...headerProps} />;
    if (currentPath === '/for-theatres' || currentPath === '/portal') return <PortalPage navigate={navigate} theme={resolved} {...headerProps} notify={notify} toast={toast} />;
    if (currentPath === '/admin') return <AdminDashboardPage navigate={navigate} theme={resolved} {...headerProps} notify={notify} toast={toast} />;
    if (['/about', '/privacy', '/terms', '/data-transparency'].includes(currentPath)) return <SimplePage path={currentPath} navigate={navigate} theme={resolved} {...headerProps} />;
    return null;
  }

  function notify(message, durationMs = 1500) {
    setToast(message);
    window.clearTimeout(window.__showScoutToast);
    window.__showScoutToast = window.setTimeout(() => setToast(''), durationMs);
  }
  function changeHomeCity(nextCity) {
    if (nextCity === city) return;
    window.clearTimeout(cityTransitionTimer.current);
    setCityTransition(nextCity);
    setCity(nextCity);
    try { localStorage.setItem('showscout-city', nextCity); } catch { }
    notify(`Now exploring ${nextCity}`);
    cityTransitionTimer.current = window.setTimeout(() => setCityTransition(null), 1000);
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
      .map((theatre) => {
        const showsByTime = timeOfDay === 'all' ? theatre.shows : theatre.shows.filter((s) => timeOfDayBucket(s.startsAt || s.time) === timeOfDay);
        return { ...theatre, shows: showsByTime };
      })
      .filter((theatre) =>
        (!submittedQuery || `${theatre.name} ${theatre.area}`.toLowerCase().includes(submittedQuery.toLowerCase())) &&
        (format === 'Any picture' || theatre.formats.includes(format) || theatre.shows.some((s) => s.format === format)) &&
        (sound === 'Any sound' || (theatre.soundSystems ?? []).includes(sound) || theatre.shows.some((s) => s.soundSystem === sound)) &&
        (!verifiedOnly || theatre.verified) &&
        (!availableOnly || theatre.shows.some((show) => show.availability !== 'Almost full')) &&
        (timeOfDay === 'all' || theatre.shows.length > 0)
      )
      .sort((a, b) => {
        if (sort === 'Lowest price') return (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY);
        if (sort === 'Nearest') return (a.distanceKm ?? Number.parseFloat(a.distance)) - (b.distanceKm ?? Number.parseFloat(b.distance));
        return 0;
      });
  }, [apiTheatres, submittedQuery, format, sound, timeOfDay, verifiedOnly, availableOnly, sort]);

  const totalShowtimeCount = useMemo(() => filtered.reduce((sum, t) => sum + (t.shows?.length ?? 0), 0), [filtered]);
  const activeFilterChips = [
    submittedQuery ? { key: 'query', label: `Search: "${submittedQuery}"`, clear: () => { setSubmittedQuery(''); setQuery(''); } } : null,
    format !== 'Any picture' ? { key: 'format', label: format, clear: () => setFormat('Any picture') } : null,
    sound !== 'Any sound' ? { key: 'sound', label: sound, clear: () => setSound('Any sound') } : null,
    timeOfDay !== 'all' ? { key: 'tod', label: TIME_OF_DAY_GROUPS.find((g) => g.key === timeOfDay)?.label ?? timeOfDay, clear: () => setTimeOfDay('all') } : null,
  ].filter(Boolean);

  const globalModals = (
    <>
      <LocationModal
        open={locationOpen}
        currentCity={city}
        currentLocation={selectedLocation}
        onSelectCity={selectCityDirect}
        onSelectLocation={selectLocationDirect}
        onClose={() => setLocationOpen(false)}
      />
      <SearchOverlay
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        navigate={navigate}
        movies={displayMovies}
        theatres={apiTheatres}
        formats={PUBLIC_FORMATS}
        onSelectCity={selectCityDirect}
      />
      {cityTransition && <CityChangeLoading city={cityTransition} />}
      {selected && <ShowDrawer selected={selected} activeMovie={activeMovie} onClose={() => setSelected(null)} onNotify={notify} />}
      {toast && <div className="toast" role="status"><Check size={15} /> {toast}</div>}
    </>
  );

  const cityDisplay = districtLabel(city);
  const page = path !== '/' ? routePage(path) : null;

  return (
    <div className="app-shell">
      <ThemedBackground />
      {path !== '/' ? (
        page ?? <NotFoundPage navigate={navigate} />
      ) : (
        <div className="app stitch-page discover-screen">
          <SiteHeader path={path} navigate={navigate} {...headerProps} />
      <main className="stitch-main discover-main" style={{ paddingTop: 72 }}>
        <section className="stitch-shell">
          <div className="discover-hero-band">
            <div className={`hero-projector-beam ${beamSweep ? 'is-sweeping' : ''}`} aria-hidden="true" />
            <div className="discover-hero-grid">
              <div className="discover-hero-copy">
                <span className="editorial-kicker">14 Kerala districts</span>
                <h1>Find your next <em>cinematic</em> experience.</h1>
                <p className="hero-coverage-line">
                  {coverageData?.coverage
                    ? `Compare ${coverageData.coverage.theatres} theatres and ${coverageData.coverage.films} films listed by District by Zomato across Kerala with showtimes, screen formats, and lowest ticket prices alongside TMDB details.`
                    : 'Compare theatres listed by District by Zomato across Kerala with showtimes, screen formats, and lowest ticket prices alongside TMDB film details.'}
                </p>
                <form className="discover-search-row" onSubmit={(event) => {
                  event.preventDefault();
                  const matchedDistrict = resolveDistrictQuery(query);
                  if (matchedDistrict) {
                    selectCityDirect(matchedDistrict);
                    setSubmittedQuery('');
                  } else if (query.trim()) {
                    const matchedMovie = displayMovies.find((m) => m.title.toLowerCase().includes(query.trim().toLowerCase()));
                    if (matchedMovie) {
                      setActiveMovie(matchedMovie);
                      recordJourney(matchedMovie);
                    }
                    setSubmittedQuery(query.trim());
                    notify(`Showing results for “${query.trim()}”`);
                    document.getElementById('compare-section')?.scrollIntoView({ behavior: 'smooth' });
                  } else {
                    setSubmittedQuery('');
                    notify(`Showing theatres in ${cityDisplay}`);
                    document.getElementById('compare-section')?.scrollIntoView({ behavior: 'smooth' });
                  }
                }}>
                  <label className="stitch-search">
                    <Search size={18} />
                    <input id="hero-search-input" name="q" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search a movie, theatre or Kerala district..." aria-label="Search a movie, theatre or Kerala district" />
                    {query && <button type="button" className="clear-inline-btn" onClick={() => { setQuery(''); setSubmittedQuery(''); }} aria-label="Clear search"><X size={15} /></button>}
                  </label>
                  <button type="submit" className="search-submit-btn">
                    <span>Search</span>
                    <ArrowRight size={17} className="btn-arrow" />
                  </button>
                  <button type="button" className="hero-city-trigger" onClick={() => setLocationOpen(true)}>
                    <MapPin size={16} />
                    <span>{cityDisplay}</span>
                    <ChevronDown size={14} />
                  </button>
                </form>
              </div>

              <div className="hero-ticket-visual" aria-label="Current discovery summary">
                <span className="hero-ticket-kicker">{cityDisplay} · {activeDateObj.label}</span>
                <strong>{activeMovie?.title ?? 'Explore Kerala showtimes'}</strong>
                <div className="hero-ticket-stats">
                  <div><b>{displayMovies.length || 14}</b><span>Films listed</span></div>
                  <div><b>{filtered.length}</b><span>Theatres matched</span></div>
                </div>
              </div>
            </div>
          </div>

          {showContinue && continueJourney && (
            <div className="continue-banner" role="region" aria-label="Continue browsing">
              <div className="continue-banner-copy">
                <Clock size={16} />
                <span>Continue: <strong>{continueJourney.title}</strong> in <strong>{districtLabel(continueJourney.city)}</strong>{continueJourney.theatreName ? ` · ${continueJourney.theatreName}` : ''}</span>
              </div>
              <div className="continue-banner-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    selectCityDirect(continueJourney.city);
                    const found = displayMovies.find((m) => m.slug === continueJourney.slug || m.title === continueJourney.title);
                    if (found) setActiveMovie(found);
                    document.getElementById('compare-section')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                >
                  Resume <ArrowRight size={14} />
                </button>
                <button type="button" className="modal-close-btn" onClick={() => setShowContinue(false)} aria-label="Dismiss continue banner">
                  <X size={15} />
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="section discover-featured-section">
          <div className="section-head">
            <div>
              <span className="editorial-kicker">Featured catalogue</span>
              <h2>What are you watching?</h2>
            </div>
            <a className="link-button" href="/movies" onClick={localLink(navigate, '/movies')}>See all {displayMovies.length || ''} movies <ArrowRight size={15} /></a>
          </div>
          <div className="movie-rail">
            {moviesLoading && !displayMovies.length ? (
              Array.from({ length: 4 }, (_, idx) => <div className="movie-card movie-card-skeleton" key={`skel-${idx}`} aria-hidden="true" />)
            ) : (
              (showAllFeaturedMovies ? displayMovies : displayMovies.slice(0, 8)).map((movie) => {
                const isSelected = activeMovie?.id === movie.id;
                const detailHref = `/movies/${encodeURIComponent(movie.slug ?? movie.id)}`;
                return (
                  <article className={`movie-card ${isSelected ? 'selected' : ''}`} key={movie.id}>
                    <button
                      type="button"
                      className="movie-card-select"
                      aria-pressed={isSelected}
                      onClick={() => {
                        setActiveMovie(movie);
                        recordJourney(movie);
                        notify(`${movie.title} selected`);
                        document.getElementById('compare-section')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                    >
                      <Poster movie={movie} />
                      <div className="movie-info">
                        <span className="movie-title-line">{movie.title}</span>
                        <span>
                          <span>{movie.language}{movie.genres?.[0] ? ` · ${movie.genres[0]}` : ''}</span>
                          {movie.certification && <span className="movie-cert-badge">{movie.certification}</span>}
                          <span className="rating"><Star size={12} fill="currentColor" /> {movie.rating}</span>
                        </span>
                      </div>
                    </button>
                    <div className="movie-card-footer">
                      <span className="movie-card-state">{isSelected ? 'Comparing below' : 'Compare times'}</span>
                      <a className="movie-card-details-link" href={detailHref} onClick={localLink(navigate, detailHref)}>
                        Details <ArrowRight size={13} />
                      </a>
                    </div>
                  </article>
                );
              })
            )}
          </div>
          {displayMovies.length > 8 && (
            <div style={{ marginTop: 14, display: 'flex', justifyContent: 'center' }}>
              <button type="button" className="secondary-button" onClick={() => setShowAllFeaturedMovies((v) => !v)}>
                {showAllFeaturedMovies ? 'Show fewer films' : `Show all ${displayMovies.length} listed films`}
              </button>
            </div>
          )}
        </section>

        <section id="compare-section" className="compare-section">
          <div className="goal-gradient-bar" aria-label="Selection progress">
            <span className="goal-step is-done"><span className="goal-step-num"><Check size={12} /></span> 1. City: {cityDisplay}</span>
            <span className={`goal-step ${activeMovie ? 'is-done' : 'is-active'}`}><span className="goal-step-num">{activeMovie ? <Check size={12} /> : '2'}</span> 2. Film: {activeMovie?.title ?? 'Select a film'}</span>
            <span className="goal-step is-active"><span className="goal-step-num">3</span> 3. Showtime</span>
            <span className="goal-count" role="status" aria-live="polite">{filtered.length} theatres · {totalShowtimeCount} showtimes</span>
          </div>

          <div className="section-head compare-head">
            <div>
              <span className="editorial-kicker">Showtime comparison</span>
              <h2>Showing in {cityDisplay}</h2>
              <p>{activeMovie?.title ?? 'Loading catalogue…'} · {activeDateObj.label}, {activeDateObj.fullLabel}</p>
            </div>
            <div className="view-switcher" role="group" aria-label="Comparison view mode">
              <button type="button" aria-pressed={view === 'cards'} className={view === 'cards' ? 'active' : ''} onClick={() => setView('cards')}><LayoutGrid size={15} /> Cards</button>
              <button type="button" aria-pressed={view === 'list'} className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}><List size={15} /> List</button>
              <button type="button" aria-pressed={view === 'map'} className={view === 'map' ? 'active' : ''} onClick={() => setView('map')}><MapIcon size={15} /> Map</button>
            </div>
          </div>

          <div className="date-strip" role="group" aria-label="Select date">
            {dateOptions.map((item) => (
              <button type="button" className={dateIso === item.iso ? 'active' : ''} aria-pressed={dateIso === item.iso} key={item.iso} onClick={() => { setDateIso(item.iso); notify(`Showing ${item.label.toLowerCase()}`); }}>
                <b className="tabular-nums">{item.dayNum}</b><span>{item.label}</span>
              </button>
            ))}
          </div>

          <div className="filter-bar">
            <div className="filter-scroll">
              <select value={format} onChange={(event) => setFormat(event.target.value)} aria-label="Filter by picture format">
                <option>Any picture</option>
                {PICTURE_FORMATS.map((item) => <option key={item}>{item}</option>)}
              </select>
              <select value={sound} onChange={(event) => setSound(event.target.value)} aria-label="Filter by sound system">
                <option>Any sound</option>
                {SOUND_SYSTEMS.map((item) => <option key={item}>{item}</option>)}
              </select>
              <select value={timeOfDay} onChange={(event) => setTimeOfDay(event.target.value)} aria-label="Filter by time of day">
                {TIME_OF_DAY_GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label}{g.range ? ` (${g.range})` : ''}</option>)}
              </select>
              <button type="button" className={filtersOpen ? 'active-filter' : ''} onClick={() => setFiltersOpen(!filtersOpen)}>
                <SlidersHorizontal size={15} /> More filters
              </button>
            </div>
            <label className="sort-control">Sort by <select value={sort} onChange={(event) => setSort(event.target.value)}><option>Best value</option><option>Lowest price</option><option>Nearest</option></select></label>
          </div>

          {activeFilterChips.length > 0 && (
            <div className="active-filters-bar" aria-label="Active filters">
              {activeFilterChips.map((chip) => (
                <button key={chip.key} type="button" className="active-filter-chip" onClick={chip.clear}>
                  <span>{chip.label}</span>
                  <X size={13} />
                </button>
              ))}
            </div>
          )}

          {filtersOpen && (
            <div className="filter-panel">
              <div>
                <b>Additional options</b>
                <p>Filter live listings by availability or verification. Only confirmed feeds publish prices.</p>
                <div className="filter-panel-toggles">
                  <button
                    type="button"
                    className={`filter-toggle-chip ${availableOnly ? 'is-active' : ''}`}
                    aria-pressed={availableOnly}
                    onClick={() => setAvailableOnly((v) => !v)}
                  >
                    {availableOnly && <Check size={14} />}
                    <span>Hide sold-out shows</span>
                  </button>
                  <button
                    type="button"
                    className={`filter-toggle-chip ${verifiedOnly ? 'is-active' : ''}`}
                    aria-pressed={verifiedOnly}
                    onClick={() => setVerifiedOnly((v) => !v)}
                  >
                    {verifiedOnly && <Check size={14} />}
                    <span>Verified venues only</span>
                  </button>
                </div>
              </div>
              <button type="button" onClick={() => { setFormat('Any picture'); setSound('Any sound'); setTimeOfDay('all'); setAvailableOnly(false); setVerifiedOnly(false); setSubmittedQuery(''); setQuery(''); notify('Filters cleared'); }}>Clear all</button>
              <button type="button" className="primary-button" onClick={() => setFiltersOpen(false)}>Done</button>
            </div>
          )}

          {view === 'map' ? (
            <MapView theatres={filtered} city={cityDisplay} theme={resolved} onSelect={(theatre) => { recordJourney(activeMovie, theatre.name); setSelected({ theatre, show: theatre.shows[0] ?? { time: 'Directory only', price: null, source: theatre.source, availability: 'Plenty' } }); }} />
          ) : (
            <div className={`theatre-list ${view === 'list' ? 'list-view' : 'cards-view'}`}>
              {filtered.map((theatre) => (
                <TheatreCard key={theatre.id} theatre={theatre} liked={liked.has(theatre.id)} onLike={() => toggleLike(theatre.id)} onSelect={(show) => { recordJourney(activeMovie, theatre.name); setSelected({ theatre, show }); }} />
              ))}
            </div>
          )}

          {filtered.length === 0 && (
            <div className="empty-state">
              <Search size={22} />
              {apiTheatres.length === 0 && dataState.source === 'district' ? (
                <>
                  <h3>No theatre in {cityDisplay} is listed by District</h3>
                  <p>
                    No theatre in this district is listed by District{nearestTheatres.length ? '. Nearest listed theatres:' : ' for the selected date.'}
                  </p>
                  {nearestTheatres.length > 0 && (
                    <div className="nearest-theatres-list">
                      {nearestTheatres.map((nt) => (
                        <a key={nt.id} className="nearest-theatre-pill" href={`/cities/${encodeURIComponent(nt.districtSlug)}`} onClick={localLink(navigate, `/cities/${encodeURIComponent(nt.districtSlug)}`)}>
                          <strong>{nt.name}</strong>
                          <span>{districtLabel(nt.district)}{nt.distanceKm != null ? ` · ${nt.distanceKm} km` : ''}</span>
                        </a>
                      ))}
                    </div>
                  )}
                  <a className="primary-button" href={`/cities/${encodeURIComponent(city.toLowerCase())}`} onClick={localLink(navigate, `/cities/${encodeURIComponent(city.toLowerCase())}`)}>
                    Open {cityDisplay} district page <ArrowRight size={15} />
                  </a>
                </>
              ) : (
                <>
                  <h3>No theatres match those filters</h3>
                  <p>Try clearing a filter or switching to another Kerala district.</p>
                  <button type="button" className="primary-button" onClick={() => { setFormat('Any picture'); setSound('Any sound'); setTimeOfDay('all'); setAvailableOnly(false); setVerifiedOnly(false); setSubmittedQuery(''); setQuery(''); }}>Clear all filters</button>
                </>
              )}
            </div>
          )}

          <CrossPlatformComparePanel crossPlatform={crossPlatform} />

          <div className="transparency-bar district-coverage-banner">
            <Info size={15} />
            <span>
              Source: {dataState.source === 'district' ? 'District by Zomato' : dataState.source}
              {dataState.lastUpdatedAt ? ` · Updated ${minutesAgo(dataState.lastUpdatedAt)}` : ''}
              {coverageData?.coverage ? ` · Last run: ${coverageData.coverage.hubsRead} hubs, ${coverageData.coverage.theatres} theatres listed by District, ${coverageData.coverage.films} films, ${coverageData.coverage.shows} shows` : ''}
              {coverageData?.bookmyshow?.showtimesCount > 0 ? ` · BookMyShow Monitor: ${coverageData.bookmyshow.theatresCount} theatres, ${coverageData.bookmyshow.showtimesCount} shows` : ''}
              {' — District lists selected chains & multiplexes, not every theatre in Kerala.'}
            </span>
            <a href="/data-transparency" onClick={localLink(navigate, '/data-transparency')}>Coverage &amp; sources <ArrowRight size={14} /></a>
          </div>
        </section>

        <section className="section">
          <div className="section-head">
            <div>
              <span className="editorial-kicker">Districts across Kerala</span>
              <h2>Browse by region</h2>
            </div>
            <a className="link-button" href="/theatres" onClick={localLink(navigate, '/theatres')}>Find all theatres <ArrowRight size={15} /></a>
          </div>
          <div className="district-region-grid">
            {DISTRICT_GROUPS.map((group) => (
              <div className="district-region-card" key={group.region}>
                <h3>{group.region}</h3>
                <div className="district-region-links">
                  {group.districts.map((d) => (
                    <a key={d.slug} href={`/cities/${d.slug}`} onClick={localLink(navigate, `/cities/${d.slug}`)}>
                      <span>{districtLabel(d.name)}</span>
                      <ArrowRight size={14} />
                    </a>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="section">
          <div className="section-head">
            <div>
              <span className="editorial-kicker">Projection &amp; audio</span>
              <h2>Compare cinema formats</h2>
            </div>
            <a className="link-button" href="/formats" onClick={localLink(navigate, '/formats')}>Explore all formats <ArrowRight size={15} /></a>
          </div>
          <div className="stitch-format-grid">
            {PUBLIC_FORMATS.slice(0, 6).map((fmt) => (
              <a className="stitch-format-card" key={fmt.slug} href={`/formats/${fmt.slug}`} onClick={localLink(navigate, `/formats/${fmt.slug}`)}>
                <span className="editorial-kicker">Format guide</span>
                <h3>{fmt.name}</h3>
                <p>View theatres supporting {fmt.name} projection or sound across Kerala.</p>
              </a>
            ))}
          </div>
        </section>

        <section className="section">
          <div className="section-head">
            <div>
              <span className="editorial-kicker">Clarity first</span>
              <h2>How ShowScout works</h2>
            </div>
            <a className="link-button" href="/showtimes" onClick={localLink(navigate, '/showtimes')}>Open full showtimes <ArrowRight size={15} /></a>
          </div>
          <div className="faq-list">
            <details className="faq-item">
              <summary>Does ShowScout book tickets directly?</summary>
              <p>No. ShowScout helps you compare showtimes, formats, and prices across cinemas first, then points you to confirm final availability and seats with the cinema or ticketing platform.</p>
            </details>
            <details className="faq-item">
              <summary>Why do some districts show demo or directory listings?</summary>
              <p>Live showtimes and pricing appear where snapshots or verified operator feeds are published. In districts without a live feed yet, ShowScout marks directory and demo records honestly instead of hiding coverage gaps.</p>
            </details>
            <details className="faq-item">
              <summary>Can theatre operators publish schedules directly?</summary>
              <p>Yes. Cinema operators can sign up in the Operator Portal and submit verified CSV or JSON feeds with zero commission.</p>
            </details>
          </div>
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
            const nextLocation = districtLocation(nextCity);
            setSelectedLocation(nextLocation);
            try {
              localStorage.setItem('showscout-onboarded', 'city');
              localStorage.setItem('showscout-city', nextCity);
              if (nextLocation) localStorage.setItem('showscout-location', JSON.stringify(nextLocation));
            } catch { }
            setCity(nextCity);
            setShowWelcome(false);
            notify(`Now exploring ${nextCity}`);
          }}
        />
      )}
        </div>
      )}
      {globalModals}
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

function TheatreCard({ theatre, liked, onLike, onSelect, selectedShowId }) {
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
          <div className="name-row"><h3>{theatre.name}</h3></div>
          <p><MapPin size={13} /> {theatre.area}{(theatre.distance || theatre.eta) && <> <span>·</span> {theatre.distance} <span>·</span> {theatre.eta}</>}</p>
          <div className="format-tags">
            {theatre.formats.map((fmt) => <span key={fmt}>{fmt}</span>)}
            {(theatre.soundSystems ?? []).map((snd) => <span key={snd}>{snd}</span>)}
          </div>
        </div>
        <button type="button" className={`heart ${liked ? 'liked' : ''}`} onClick={onLike} aria-label={liked ? 'Remove favourite' : 'Add favourite'} aria-pressed={liked}>
          <Heart size={18} fill={liked ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className="theatre-show-row">
        {theatre.price != null && (
          <div className="price-block">
            <small>From</small>
            <strong className="tabular-nums">₹{theatre.price}</strong>
            <span>per seat</span>
          </div>
        )}
        <div className="shows">
          <div className="show-header">
            <span><Star size={12} fill="currentColor" /> {theatre.rating}</span>
            <Freshness theatre={theatre} />
          </div>
          {theatre.shows.length > 0 && (
            <div className="ticket-stub-grid">
              {theatre.shows.map((show) => (
                <ShowtimeTile
                  key={show.id ?? show.time}
                  time={show.time}
                  format={show.formatRaw || show.format}
                  language={show.language}
                  priceFromPaise={show.priceFromPaise}
                  price={show.price}
                  currency={show.currency}
                  status={show.status}
                  listingStatus={show.listingStatus}
                  availability={show.availability}
                  bookingUrl={show.bookingUrl}
                  selected={Boolean(selectedShowId && show.id === selectedShowId)}
                  onClick={() => onSelect(show)}
                />
              ))}
            </div>
          )}
        </div>
        <button type="button" className="open-show" onClick={() => onSelect(firstShow)} aria-label={`Open ${theatre.name}`}><ArrowRight size={18} /></button>
      </div>
    </article>
  );
}

/** A real Kerala coordinate is enough to drop a pin, verified or not. */
function hasMapCoords(theatre) {
  const lat = Number(theatre?.lat);
  const lng = Number(theatre?.lng);
  return Boolean(theatre) && Number.isFinite(lat) && lat >= 7 && lat <= 13.5 &&
    Number.isFinite(lng) && lng >= 74 && lng <= 78.5;
}

function hasValidCoords(theatre) {
  return hasMapCoords(theatre) && hasVerifiedTheatreLocation(theatre) && theatre.mapLocationVerified === true;
}

function googleMapsUrl(theatre) {
  if (hasMapCoords(theatre)) {
    const coordinates = `${Number(theatre.lat)},${Number(theatre.lng)}`;
    const params = new URLSearchParams({ api: '1', destination: coordinates });
    return `https://www.google.com/maps/dir/?${params.toString()}`;
  }
  const address = [theatre?.address, theatre?.area, theatre?.cityName, theatre?.district]
    .find((value) => value && !/^(address not provided|directory only)$/i.test(value));
  const placeQuery = [theatre?.name, address, 'Kerala', 'India'].filter(Boolean).join(', ');
  const params = new URLSearchParams({ api: '1', query: placeQuery || 'cinema in Kerala, India' });
  if (theatre?.googlePlaceId) params.set('query_place_id', theatre.googlePlaceId);
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

function MapView({ theatres, city, theme, onSelect, actionLabel = 'Showtimes' }) {
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const tileRef = useRef(null);
  const layerRef = useRef(null);
  const markersRef = useRef(new Map());
  const [activeId, setActiveId] = useState(theatres[0]?.id ?? null);
  const pinnedTheatres = useMemo(() => theatres.filter(hasMapCoords), [theatres]);
  const unpinnedCount = theatres.length - pinnedTheatres.length;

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
    markersRef.current.clear();
    pinnedTheatres.forEach((theatre) => {
      const lat = Number(theatre.lat);
      const lng = Number(theatre.lng);
      const icon = L.divIcon({
        className: 'leaflet-theatre-pin',
        html: '<span class="leaflet-pin-dot" aria-hidden="true"></span>',
        iconSize: [24, 24],
        iconAnchor: [12, 20],
      });
      const marker = L.marker([lat, lng], { icon, title: theatre.name, alt: theatre.name, riseOnHover: true, bubblingMouseEvents: false });
      marker.bindTooltip(theatre.name, { direction: 'top', offset: [0, -18], opacity: 0.95 });
      marker.on('click', () => {
        setActiveId(theatre.id);
        map.flyTo([lat, lng], Math.max(map.getZoom(), 16), { duration: 0.45 });
      });
      marker.addTo(layer);
      markersRef.current.set(theatre.id, marker);
    });
  }, [pinnedTheatres]);

  useEffect(() => {
    markersRef.current.forEach((marker, theatreId) => {
      marker.getElement()?.querySelector('.leaflet-pin-dot')?.classList.toggle('is-active', theatreId === activeId);
      marker.setZIndexOffset(theatreId === activeId ? 1000 : 0);
    });
  }, [activeId, pinnedTheatres]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.invalidateSize();
    if (pinnedTheatres.length > 1) {
      map.fitBounds(pinnedTheatres.map((t) => [Number(t.lat), Number(t.lng)]), { padding: [52, 52], maxZoom: 15 });
    } else if (pinnedTheatres.length === 1) {
      map.setView([Number(pinnedTheatres[0].lat), Number(pinnedTheatres[0].lng)], 14);
    } else {
      map.setView(getDistrictMapCenter(city), 12);
    }
  }, [pinnedTheatres, city]);

  function resetBounds() {
    const map = mapRef.current;
    if (!map) return;
    map.invalidateSize();
    if (pinnedTheatres.length > 1) map.fitBounds(pinnedTheatres.map((t) => [Number(t.lat), Number(t.lng)]), { padding: [52, 52], maxZoom: 15 });
    else if (pinnedTheatres.length === 1) map.flyTo([Number(pinnedTheatres[0].lat), Number(pinnedTheatres[0].lng)], 14, { duration: 0.4 });
    else map.flyTo(getDistrictMapCenter(city), 12, { duration: 0.4 });
  }

  function focusTheatre(theatre) {
    setActiveId(theatre.id);
    if (mapRef.current && hasMapCoords(theatre)) {
      mapRef.current.flyTo([Number(theatre.lat), Number(theatre.lng)], 16, { duration: 0.45 });
    }
  }

  const activeTheatre = theatres.find((t) => t.id === activeId) ?? theatres[0] ?? null;

  return (
    <div className="map-layout">
      <div className="map-canvas-wrap">
        <div ref={hostRef} className="map-leaflet-host" aria-label={`Interactive map of theatres in ${districtLabel(city)}`} />
        <div className="map-overlay-top">
          <button type="button" className="map-reset-btn" onClick={resetBounds}>Reset view · {districtLabel(city)}</button>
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
        {unpinnedCount > 0 && (
          <div className="map-location-note" role="status">{pinnedTheatres.length} of {theatres.length} venues have map pins. {unpinnedCount} remain in the list because their coordinates are unavailable.</div>
        )}
      </div>
      <div className="map-results">
        {theatres.map((theatre) => (
          <button type="button" className={theatre.id === activeId ? 'active' : ''} key={theatre.id} onClick={() => focusTheatre(theatre)}>
            <span className="mini-mark" style={{ background: theatre.accent }}><Film size={14} /></span>
            <span><b>{theatre.name}</b><small>{theatre.distance} · {theatre.price != null ? `From ₹${theatre.price}` : 'Directory listing'}{!hasMapCoords(theatre) ? ' · Pin unavailable' : ''}</small></span>
            <ArrowRight size={15} />
          </button>
        ))}
      </div>
    </div>
  );
}

function CrossPlatformComparePanel({ crossPlatform }) {
  if (!crossPlatform || !crossPlatform.providers?.bookmyshow?.active) return null;
  const { summary, providers, commonMovies = [], theatres = [] } = crossPlatform;
  return (
    <section className="cross-platform-panel" aria-label="BookMyShow and District comparison">
      <div className="cross-platform-head">
        <div>
          <span className="editorial-kicker">Cross-platform comparison</span>
          <h3>District by Zomato vs. BookMyShow (via BMS Monitor)</h3>
          <p>
            District updated {providers.district?.lastUpdatedAt ? `${minutesAgo(providers.district.lastUpdatedAt)} (${providers.district.lastUpdatedAt})` : 'N/A'} ·{' '}
            BookMyShow ({providers.bookmyshow?.sourceType || 'unverified'}) updated{' '}
            {providers.bookmyshow?.sourceUpdatedAt || providers.bookmyshow?.lastUpdatedAt
              ? `${minutesAgo(providers.bookmyshow.sourceUpdatedAt || providers.bookmyshow.lastUpdatedAt)} (${providers.bookmyshow.sourceUpdatedAt || providers.bookmyshow.lastUpdatedAt})`
              : 'N/A'}
          </p>
        </div>
        <div className="cross-platform-kpis">
          <span><strong>{summary.commonTheatresCount}</strong> Common theatres</span>
          <span><strong>{summary.commonMoviesCount}</strong> Movies on both</span>
          <span><strong>{summary.bothSlotsCount}</strong> Matched showtimes</span>
          <span><strong>{summary.bmsOnlySlotsCount}</strong> BMS-only</span>
        </div>
      </div>

      {commonMovies.length > 0 && (
        <p className="cross-platform-common-movies">
          Movies listed on both platforms: {commonMovies.map((m) => m.title).join(', ')}
        </p>
      )}

      <div className="platform-compare-list">
        {theatres.slice(0, 12).map((t) => (
          <article className="platform-compare-card" key={`${t.districtSlug}-${t.normalizedName}`}>
            <div className="platform-compare-card-head">
              <div>
                <strong>{t.canonicalName}</strong>
                <span>{districtLabel(t.district)}</span>
              </div>
              <span className={`platform-presence-badge is-${t.presence}`}>
                {t.presence === 'common' ? 'On both platforms' : t.presence === 'district_only' ? 'District only' : 'BookMyShow only'}
              </span>
            </div>
            <div className="platform-compare-slots">
              {t.slots.slice(0, 10).map((slot, idx) => (
                <div className="compare-slot-row" key={`${slot.showDate}-${slot.showTime}-${slot.format}-${idx}`}>
                  <div className="compare-slot-meta">
                    <b className="tabular-nums">{slot.showTime}</b>
                    <span>{slot.format} · {slot.language}</span>
                  </div>
                  <div className="compare-slot-prices">
                    <span>District: {slot.districtShow ? (slot.districtShow.priceFromPaise > 0 ? `From ${rupees(slot.districtShow.priceFromPaise)}` : 'Listed') : '—'}</span>
                    <span>BookMyShow: {slot.bmsShow ? (slot.bmsShow.priceFromPaise > 0 ? `From ${rupees(slot.bmsShow.priceFromPaise)} (${slot.bmsShow.availabilityLabel})` : slot.bmsShow.availabilityLabel) : '—'}</span>
                    {slot.priceDiffPaise !== null && (
                      <span className={`price-diff-badge is-${slot.cheaperProvider}`}>
                        {slot.cheaperProvider === 'same'
                          ? 'Same price'
                          : slot.cheaperProvider === 'district'
                            ? `${rupees(Math.abs(slot.priceDiffPaise))} cheaper on District`
                            : `${rupees(Math.abs(slot.priceDiffPaise))} cheaper on BMS`}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function ShowtimesPage({
  navigate, theme, city, onSelectCity, movies, theatres, crossPlatform, activeMovie, setActiveMovie,
  dateOptions, dateIso, setDateIso, format, setFormat, sound, setSound, timeOfDay, setTimeOfDay,
  sort, setSort, dataState, liked, onLike, onSelectShow, onOpenLocation, onOpenSearch, resolved, mobileMenu, setMobileMenu,
}) {
  const [view, setView] = useState('cards');
  const [theatreFilter, setTheatreFilter] = useState(() => new URLSearchParams(window.location.search).get('theatre') ?? 'All');
  const isInitialLoading = dataState?.status === 'loading' && theatres.length === 0;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qCity = resolveDistrictQuery(params.get('city'));
    if (qCity && qCity !== city) onSelectCity(qCity);
    const qFormat = params.get('format');
    if (qFormat) setFormat(qFormat);
    const qSound = params.get('sound');
    if (qSound) setSound(qSound);
    const qTod = params.get('tod');
    if (qTod) setTimeOfDay(qTod);
    const qTheatre = params.get('theatre');
    if (qTheatre) setTheatreFilter(qTheatre);
    const qDate = params.get('date');
    if (qDate && dateOptions.some((d) => d.iso === qDate)) setDateIso(qDate);
    const qMovie = params.get('movie');
    if (qMovie && movies.length) {
      const matched = movies.find((m) => m.slug === qMovie || m.id === qMovie);
      if (matched) setActiveMovie(matched);
    }
  }, [movies.length]);

  useEffect(() => {
    const params = new URLSearchParams();
    params.set('city', city.toLowerCase());
    if (activeMovie?.slug) params.set('movie', activeMovie.slug);
    if (theatreFilter !== 'All') params.set('theatre', theatreFilter);
    params.set('date', dateIso);
    if (format !== 'Any picture') params.set('format', format);
    if (sound !== 'Any sound') params.set('sound', sound);
    if (timeOfDay !== 'all') params.set('tod', timeOfDay);
    window.history.replaceState({}, '', `/showtimes?${params.toString()}`);
  }, [city, activeMovie?.slug, theatreFilter, dateIso, format, sound, timeOfDay]);

  const visibleTheatres = useMemo(() => {
    const qT = theatreFilter.trim().toLowerCase();
    return theatres
      .map((theatre) => {
        const showsByTime = timeOfDay === 'all' ? theatre.shows : theatre.shows.filter((s) => timeOfDayBucket(s.startsAt || s.time) === timeOfDay);
        return { ...theatre, shows: showsByTime };
      })
      .filter((theatre) =>
        (theatreFilter === 'All' || theatre.slug === theatreFilter || theatre.id === theatreFilter || theatre.name.toLowerCase().includes(qT)) &&
        (format === 'Any picture' || theatre.formats.includes(format) || theatre.shows.some((s) => s.format === format)) &&
        (sound === 'Any sound' || (theatre.soundSystems ?? []).includes(sound) || theatre.shows.some((s) => s.soundSystem === sound)) &&
        (timeOfDay === 'all' || theatre.shows.length > 0)
      );
  }, [theatres, theatreFilter, format, sound, timeOfDay]);

  const showCount = visibleTheatres.reduce((sum, t) => sum + (t.shows?.length ?? 0), 0);

  return (
    <div className={`app stitch-page showtimes-screen ${theme}`}>
      <SiteHeader path="/showtimes" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell">
          <div className="stitch-hero">
            <div className="stitch-hero-content">
              <span className="editorial-kicker">Shareable schedule view</span>
              <h1>Showtimes in <em>{districtLabel(city)}.</em></h1>
              <p>Compare dates, formats, time bands, and ticket prices for {activeMovie?.title ?? 'films across Kerala'} with shareable filter URLs.</p>
            </div>
          </div>
        </section>

        <section className="stitch-section">
          <div className="goal-gradient-bar" aria-label="Selection progress">
            <span className="goal-step is-done"><span className="goal-step-num"><Check size={12} /></span> 1. City: {districtLabel(city)}</span>
            <span className={`goal-step ${activeMovie ? 'is-done' : 'is-active'}`}><span className="goal-step-num">{activeMovie ? <Check size={12} /> : '2'}</span> 2. Film: {activeMovie?.title ?? 'Any film'}</span>
            <span className="goal-step is-active"><span className="goal-step-num">3</span> 3. Showtime</span>
            <span className="goal-count" role="status" aria-live="polite">{visibleTheatres.length} theatres · {showCount} showtimes</span>
          </div>

          <div className="section-head">
            <div className="filter-scroll">
              <button type="button" className="secondary-button" onClick={onOpenLocation}><MapPin size={15} /> {districtLabel(city)}</button>
              <select
                aria-label="Select film"
                value={activeMovie?.slug ?? ''}
                onChange={(e) => {
                  const next = movies.find((m) => (m.slug ?? m.id) === e.target.value);
                  if (next) setActiveMovie(next);
                }}
              >
                {movies.map((m) => <option key={m.id} value={m.slug ?? m.id}>{m.title}</option>)}
              </select>
              <select
                aria-label="Filter by theatre"
                value={theatreFilter}
                onChange={(e) => setTheatreFilter(e.target.value)}
              >
                <option value="All">All theatres ({theatres.length})</option>
                {theatres.map((t) => <option key={t.id} value={t.slug ?? t.id}>{t.name}</option>)}
              </select>
            </div>
            <div className="view-switcher" role="group" aria-label="View mode">
              <button type="button" className={view === 'cards' ? 'active' : ''} aria-pressed={view === 'cards'} onClick={() => setView('cards')}><LayoutGrid size={14} /> Cards</button>
              <button type="button" className={view === 'list' ? 'active' : ''} aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={14} /> List</button>
              <button type="button" className={view === 'map' ? 'active' : ''} aria-pressed={view === 'map'} onClick={() => setView('map')}><MapIcon size={14} /> Map</button>
            </div>
          </div>

          <div className="date-strip" role="group" aria-label="Choose date">
            {dateOptions.map((item) => (
              <button key={item.iso} type="button" className={dateIso === item.iso ? 'active' : ''} aria-pressed={dateIso === item.iso} onClick={() => setDateIso(item.iso)}>
                <b className="tabular-nums">{item.dayNum}</b><span>{item.label}</span>
              </button>
            ))}
          </div>

          <div className="filter-bar">
            <div className="filter-scroll">
              <select value={format} onChange={(e) => setFormat(e.target.value)} aria-label="Picture format">
                <option>Any picture</option>
                {PICTURE_FORMATS.map((f) => <option key={f}>{f}</option>)}
              </select>
              <select value={sound} onChange={(e) => setSound(e.target.value)} aria-label="Sound system">
                <option>Any sound</option>
                {SOUND_SYSTEMS.map((s) => <option key={s}>{s}</option>)}
              </select>
              <select value={timeOfDay} onChange={(e) => setTimeOfDay(e.target.value)} aria-label="Time of day">
                {TIME_OF_DAY_GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label}{g.range ? ` (${g.range})` : ''}</option>)}
              </select>
            </div>
          <label className="sort-control">Sort by <select value={sort} onChange={(e) => setSort(e.target.value)}><option>Best value</option><option>Lowest price</option><option>Nearest</option></select></label>
        </div>

        {isInitialLoading ? (
          <div className="stitch-theatre-grid" role="status" aria-label="Loading showtimes">
            {Array.from({ length: 6 }, (_, idx) => <VenueCardSkeleton key={idx} />)}
          </div>
        ) : (
          <>
            {view === 'map' ? (
              <MapView theatres={visibleTheatres} city={city} theme={theme} onSelect={(theatre) => onSelectShow(theatre, theatre.shows[0] ?? { time: 'Directory only', price: null, source: theatre.source, availability: 'Plenty' })} />
            ) : (
              <div className={`theatre-list ${view === 'list' ? 'list-view' : 'cards-view'}`} style={{ marginTop: 18 }}>
                {visibleTheatres.map((theatre) => (
                  <TheatreCard key={theatre.id} theatre={theatre} liked={liked.has(theatre.id)} onLike={() => onLike(theatre.id)} onSelect={(show) => onSelectShow(theatre, show)} />
                ))}
              </div>
            )}

            {visibleTheatres.length === 0 && !isInitialLoading && (
              <div className="empty-state">
                <Search size={22} />
                <h3>No matching showtimes</h3>
                <p>Reset your theatre, format or time-of-day filters to see all available screens in {districtLabel(city)}.</p>
                <button type="button" className="primary-button" onClick={() => { setTheatreFilter('All'); setFormat('Any picture'); setSound('Any sound'); setTimeOfDay('all'); }}>Reset filters</button>
              </div>
            )}

            <CrossPlatformComparePanel crossPlatform={crossPlatform} />
          </>
        )}

        <div className="transparency-bar">
            <Info size={15} />
            <span>Source: {dataState.source} · {dataState.quality === 'demo' ? 'Demo fallback data where live feed is absent' : 'Verified catalogue'}</span>
            <a href="/data-transparency" onClick={localLink(navigate, '/data-transparency')}>Data sources <ArrowRight size={14} /></a>
          </div>
        </section>
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function SearchResultsPage({ navigate, theme, city, movies, theatres, onSelectCity, onOpenLocation, onOpenSearch, resolved, mobileMenu, setMobileMenu }) {
  const initialQ = new URLSearchParams(window.location.search).get('q') ?? '';
  const [term, setTerm] = useState(initialQ);
  const q = term.trim().toLowerCase();
  const matchedDistricts = PUBLIC_CITIES.filter((c) => !q || `${c.name} ${c.district}`.toLowerCase().includes(q) || resolveDistrictQuery(q) === c.district);
  const matchedMovies = movies.filter((m) => !q || `${m.title} ${(m.languages ?? []).join(' ')} ${(m.genres ?? []).join(' ')}`.toLowerCase().includes(q));
  const matchedTheatres = theatres.filter((t) => !q || `${t.name} ${t.area ?? t.address ?? ''}`.toLowerCase().includes(q));
  const matchedFormats = PUBLIC_FORMATS.filter((f) => !q || f.name.toLowerCase().includes(q));
  const totalCount = matchedMovies.length + matchedTheatres.length + matchedFormats.length + matchedDistricts.length;

  useEffect(() => {
    const clean = term.trim();
    const nextUrl = clean ? `/search?q=${encodeURIComponent(clean)}` : '/search';
    window.history.replaceState({}, '', nextUrl);
  }, [term]);

  return (
    <div className={`app stitch-page search-results-screen ${theme}`}>
      <SiteHeader path="/search" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={resolved} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell">
          <div className="stitch-hero">
            <div className="stitch-hero-content">
              <span className="editorial-kicker">Search ShowScout</span>
              <h1>Results {term.trim() ? <>for <em>&ldquo;{term.trim()}&rdquo;</em></> : 'across Kerala'}</h1>
              <label className="stitch-search" style={{ marginTop: 18 }}>
                <Search size={18} />
                <input id="search-page-input" name="q" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Filter movies, theatres, formats or districts..." aria-label="Filter search results" />
                {term && <button type="button" className="clear-inline-btn" onClick={() => setTerm('')} aria-label="Clear query"><X size={15} /></button>}
              </label>
              <p role="status" aria-live="polite" style={{ marginTop: 12 }}>
                {totalCount} {totalCount === 1 ? 'result' : 'results'} across films, districts, theatres, and formats
              </p>
            </div>
          </div>
        </section>

        <section className="stitch-section">
          {matchedDistricts.length > 0 && (
            <div style={{ marginBottom: 40 }}>
              <div className="section-head"><div><span className="editorial-kicker">Kerala coverage</span><h2>Districts ({matchedDistricts.length})</h2></div></div>
              <div className="search-districts-grid">
                {matchedDistricts.map((d) => (
                  <a
                    key={d.slug}
                    className="stitch-format-card"
                    href={`/cities/${encodeURIComponent(d.slug)}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onSelectCity?.(d.district);
                      navigate(`/cities/${encodeURIComponent(d.slug)}`);
                    }}
                  >
                    <span className="editorial-kicker">Kerala district</span>
                    <h3>{districtLabel(d.name)}</h3>
                    <p>Browse listed theatres and showtimes in {districtLabel(d.district)}.</p>
                  </a>
                ))}
              </div>
            </div>
          )}

          {matchedMovies.length > 0 && (
            <div style={{ marginBottom: 40 }}>
              <div className="section-head"><div><span className="editorial-kicker">Films</span><h2>Movies ({matchedMovies.length})</h2></div></div>
              <div className="stitch-movie-grid">
                {matchedMovies.map((item) => (
                  <a className="stitch-movie-card" key={item.id} href={`/movies/${encodeURIComponent(item.slug ?? item.id)}`} onClick={localLink(navigate, `/movies/${encodeURIComponent(item.slug ?? item.id)}`)}>
                    <Poster movie={item} />
                    <div className="stitch-movie-meta">
                      <span className="movie-title-line">{item.title}</span>
                      <strong>{item.language ?? item.languages?.[0] ?? 'Film'}</strong>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}

          {matchedTheatres.length > 0 && (
            <div style={{ marginBottom: 40 }}>
              <div className="section-head"><div><span className="editorial-kicker">Cinemas in {districtLabel(city)}</span><h2>Theatres ({matchedTheatres.length})</h2></div></div>
              <div className="stitch-theatre-grid">
                {matchedTheatres.map((t) => (
                  <article className="stitch-venue-card" key={t.id}>
                    <div className="stitch-venue-body">
                      <h3>{t.slug ? <a href={`/theatres/${encodeURIComponent(t.slug)}`} onClick={localLink(navigate, `/theatres/${encodeURIComponent(t.slug)}`)}>{t.name}</a> : t.name}</h3>
                      <p>{t.area || t.address}</p>
                      <div className="stitch-venue-actions">
                        {t.slug && (
                          <button type="button" onClick={() => navigate(`/theatres/${encodeURIComponent(t.slug)}`)}>
                            View shows <ArrowRight size={14} />
                          </button>
                        )}
                        <a href={googleMapsUrl(t)} target="_blank" rel="noreferrer"><MapPin size={14} /> Map</a>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {matchedFormats.length > 0 && (
            <div style={{ marginBottom: 40 }}>
              <div className="section-head"><div><span className="editorial-kicker">Technology</span><h2>Formats ({matchedFormats.length})</h2></div></div>
              <div className="stitch-format-grid">
                {matchedFormats.map((f) => (
                  <a key={f.slug} className="stitch-format-card" href={`/formats/${f.slug}`} onClick={localLink(navigate, `/formats/${f.slug}`)}>
                    <h3>{f.name}</h3>
                    <p>Explore Kerala cinemas equipped with {f.name}.</p>
                  </a>
                ))}
              </div>
            </div>
          )}

          {totalCount === 0 && (
            <div className="empty-state">
              <Search size={22} />
              <h3>Nothing matched &ldquo;{term}&rdquo;</h3>
              <p>Try searching a Kerala city like Kochi or Kozhikode, or browse all movies.</p>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 12 }}>
                {term.trim() && <button type="button" className="secondary-button" onClick={() => setTerm('')}>Clear search</button>}
                <a className="primary-button" href="/movies" onClick={localLink(navigate, '/movies')}>Browse all movies <ArrowRight size={15} /></a>
              </div>
            </div>
          )}
        </section>
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function MapPage({ navigate, theme, city, onOpenLocation, onOpenSearch, mobileMenu, setMobileMenu, onSelect }) {
  const [theatres, setTheatres] = useState([]);
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    let active = true;
    setStatus('loading');
    const district = PUBLIC_CITIES.find((item) => item.district === city)?.slug ?? city.toLowerCase();
    Promise.all([
      getTheatres(city).catch(() => null),
      getAllKeralaTheatres({ district }).catch(() => null),
    ]).then(([legacyResponse, keralaResponse]) => {
      if (!active) return;
      const legacyTheatres = Array.isArray(legacyResponse?.data) ? legacyResponse.data : [];
      const keralaTheatres = Array.isArray(keralaResponse?.data) ? keralaResponse.data : [];
      const merged = mergeTheatreCatalogs(legacyTheatres, keralaTheatres);
      setTheatres(merged);
      setStatus(merged.length ? 'ready' : 'empty');
    });
    return () => { active = false; };
  }, [city]);

  const mapTheatres = useMemo(() => theatres.map((theatre, index) => adaptApiTheatre(theatre, index)), [theatres]);

  return (
    <div className={`app stitch-page map-screen ${theme}`}>
      <SiteHeader path="/map" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main"><section className="stitch-shell">
        <div className="stitch-section-heading"><div><span className="editorial-kicker">All theatre locations</span><h1>Theatre map</h1><p>Browse all listed cinemas in {districtLabel(city)}. Venues without coordinates remain visible in the list and are marked as unpinned.</p></div></div>
        {status === 'loading' ? <p className="directory-note" role="status">Loading theatre locations…</p> : status === 'empty' ? <p className="directory-note" role="status">No theatre locations are available for {districtLabel(city)} right now.</p> : <MapView theatres={mapTheatres} city={city} theme={theme} actionLabel="Compare showtimes" onSelect={onSelect} />}
      </section></main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function ShowDrawer({ selected, activeMovie, onClose, onNotify }) {
  const { theatre, show } = selected;
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [invalidShake, setInvalidShake] = useState(false);
  const drawerRef = useRef(null);
  const closeBtnRef = useRef(null);

  useEffect(() => {
    const prevFocus = document.activeElement;
    const focusTimer = window.setTimeout(() => closeBtnRef.current?.focus(), 20);
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'Tab' && drawerRef.current) {
        const focusables = drawerRef.current.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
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
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setInvalidShake(true);
      window.setTimeout(() => setInvalidShake(false), 300);
      return;
    }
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
      <aside ref={drawerRef} className="drawer" role="dialog" aria-modal="true" aria-label={`${theatre.name} show details`} onClick={(event) => event.stopPropagation()}>
        <button ref={closeBtnRef} type="button" className="drawer-close" onClick={onClose} aria-label="Close show details"><X size={18} /></button>
        <span className="editorial-kicker">Showtime summary</span>
        <h2>{theatre.name}</h2>
        <p className="drawer-sub"><MapPin size={14} /> {theatre.area || theatre.address}</p>
        {activeMovie?.title && <p style={{ margin: '6px 0 0', fontWeight: 600 }}>{activeMovie.title} · {show.time}</p>}
        <div className="drawer-price">
          <div>
            <small>Lowest listed price</small>
            <strong className="tabular-nums">{show.priceFromPaise != null && show.priceFromPaise > 0 ? `From ${rupees(show.priceFromPaise)}` : show.price != null && show.price > 0 ? `From ${rupees(show.price * 100)}` : 'Price not listed'}</strong>
            <span>Source: {formatSourceLabel(show.source ?? theatre.source)}{(show.fetchedAt || show.lastUpdatedAt) ? ` · Updated ${minutesAgo(show.fetchedAt || show.lastUpdatedAt)}` : ''}</span>
            {show.listingStatus === 'stale' && <span className="stub-stale-note">Not seen in the latest update</span>}
          </div>
          <Availability value={show.availability ?? 'Plenty'} />
        </div>
        <div className="spec-grid">
          {details.map(([label, value]) => <div key={label}><small>{label}</small><b>{value || 'Not provided'}</b></div>)}
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
          {(show.bookingUrl || theatre.sourceUrl) && (
            <a className="primary-button" style={{ flex: 1 }} href={show.bookingUrl || theatre.sourceUrl} target="_blank" rel="noopener noreferrer">
              <Ticket size={15} /> Book on District <ArrowUpRight size={14} />
            </a>
          )}
          <a className="secondary-button" style={{ flex: 1 }} href={googleMapsUrl(theatre)} target="_blank" rel="noreferrer">
            <MapPin size={15} /> Open in Google Maps
          </a>
        </div>
        <form className="drawer-alert-form" noValidate onSubmit={handleAlert}>
          <input
            id="drawer-alert-email"
            name="email"
            type="email"
            className={invalidShake ? 'is-invalid-shake' : ''}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com for show reminder"
            aria-label="Email for show reminder"
          />
          <button type="submit" className="reminder-button" disabled={saving}><CalendarDays size={15} /> {saving ? 'Saving…' : 'Set reminder'}</button>
        </form>
        <p className="outbound"><Info size={13} /> ShowScout does not reserve seats. Confirm final pricing and availability directly with {theatre.name}.</p>
      </aside>
    </div>
  );
}

const LEGAL_SECTIONS = {
  privacy: {
    eyebrow: 'SHOWSCOUT / PRIVACY',
    title: 'Your data, clearly explained.',
    lede: 'Updated December 9, 2026. This page describes the information used by the current ShowScout site and API.',
    sections: [
      {
        heading: 'Browsing ShowScout',
        body: 'You can browse movies, theatres, maps, and showtimes without creating an account. The site stores a few preferences and recent browsing details in your browser so features can work between visits.',
        bullets: [
          'Browser storage can include your theme, selected city, onboarding status, and recent movie or showtime activity.',
          'The site uses a service worker to cache parts of its app shell. Google Fonts and map tiles may be requested from their providers when those features load.',
          'Clear site data in your browser settings to remove locally stored preferences and cached files.',
        ],
      },
      {
        heading: 'Alerts and operator accounts',
        body: 'If you submit an alert request, the request may include your email, selected show, and alert choice. The current API keeps these requests in memory; it does not send alert emails. Operator account and claim features may process the details you submit, including a password stored as a hash. Current API records and sessions are held in memory, and operator sessions expire after 24 hours.',
        bullets: [
          'Do not submit sensitive information in an alert or operator form.',
          'Information held in memory can be lost when the service restarts.',
        ],
      },
      {
        heading: 'Where listings come from',
        body: 'ShowScout combines information from District by Zomato, BookMyShow, TMDB, OpenStreetMap, theatre submissions, and demo records. Source and freshness labels help explain a listing. When you open a map, provider, or ticket link, that provider may receive information such as your IP address under its own privacy policy.',
      },
      {
        heading: 'Questions',
        body: 'For a privacy question or a request about information you submitted, contact hello@showscoutindia.vercel.app.',
      },
    ],
  },
  terms: {
    eyebrow: 'SHOWSCOUT / TERMS',
    title: 'How to use ShowScout.',
    lede: 'Updated December 9, 2026. These terms cover your use of ShowScout’s movie, theatre, showtime, map, and comparison features.',
    sections: [
      {
        heading: 'A discovery and comparison service',
        body: 'ShowScout helps you explore films, theatres, showtimes, formats, and indicative prices. It does not sell tickets, take ticket payments, reserve seats, or act as a cinema or booking agent. When you choose to book, you do so with the linked theatre or ticket provider.',
      },
      {
        heading: 'Listings can change',
        body: 'Showtimes, prices, availability, theatre details, and format information can be incomplete, delayed, or changed by a provider. Source and update labels describe what ShowScout currently knows; they are not a guarantee. Check the provider’s page before travelling or paying.',
        bullets: [
          'Displayed prices may exclude fees or taxes added at checkout.',
          'Demo listings are examples, not confirmation of a live show.',
        ],
      },
      {
        heading: 'External services',
        body: 'Maps and booking links lead to third-party services. Their terms, prices, booking steps, cancellations, and refunds are controlled by those providers. ShowScout cannot change or resolve a booking made with them.',
      },
      {
        heading: 'Information you submit',
        body: 'If you send a theatre claim, schedule, or other material, you must be allowed to submit it and should make it accurate. ShowScout may review, correct, or remove submissions and listings.',
      },
      {
        heading: 'Use the service responsibly',
        body: 'Do not interfere with ShowScout, attempt to access accounts or systems without permission, overload the service, or submit false or harmful information.',
      },
      {
        heading: 'Content and ownership',
        body: 'ShowScout’s original branding and software belong to their respective owners. Third-party names, marks, film details, posters, and map information remain with their owners or providers. Their appearance on the site does not imply endorsement.',
      },
      {
        heading: 'Availability and questions',
        body: 'ShowScout is provided as available and may change or be unavailable at times. Nothing in these terms removes rights that cannot be limited under applicable law. Questions about these terms can be sent to hello@showscoutindia.vercel.app.',
      },
    ],
  },
  'data-transparency': {
    eyebrow: 'SHOWSCOUT / DATA TRANSPARENCY',
    title: 'Know exactly what you\'re looking at.',
    lede: 'ShowScout shows theatres listed by District by Zomato across Kerala alongside TMDB film details. Every price, showtime, and venue displays its source, update time, and coverage limits.',
    sections: [
      {
        heading: 'Coverage Limits: Theatres Listed by District',
        body: 'District by Zomato primarily covers multiplexes and major chains in Kerala. Standalone single-screen or local halls not published by District are not collected from it — so ShowScout presents theatres listed by District rather than claiming every theatre in the state.',
      },
      {
        heading: 'Source Labels & What Comes From Where',
        body: 'Every theatre, film, and showtime clearly labels its origin:',
        bullets: [
          'District by Zomato — cinema names, addresses, PIN codes, coordinates, show dates/times, raw format labels, lowest listed ticket price, and the outbound "Book on District" link.',
          'TMDB — film posters, synopses, genres, runtimes, certifications, cast credits, and ratings. District descriptions, imagery, and user reviews are never copied.',
          'Operator Reported / Demo — only used when verified operators submit schedules directly or when live data is unavailable.',
        ],
      },
      {
        heading: 'Freshness & Stale Show Handling',
        body: 'Every listing shows its update time from fetched_at. Shows not seen in the latest collection run are marked "Not seen in the latest update" in muted text and hidden from the default view after 24 hours.',
      },
      {
        heading: 'Price Accuracy & Booking',
        body: 'Displayed prices reflect the lowest listed seat-class price published by District ("From ₹...") excluding convenience fees or checkout taxes. ShowScout does not sell tickets or hold seats; clicking "Book on District" opens District in a new tab.',
      },
      {
        heading: 'Polite Collection & Robots.txt',
        body: 'The collector re-reads District\'s robots.txt at the start of every run, avoids disallowed paths (including query strings and booking/checkout endpoints), runs with concurrency <= 2 and >= 1s jittered delays, caches via conditional requests, and verifies publish gates before updating the snapshot.',
      },
    ],
  },
  about: {
    eyebrow: 'SHOWSCOUT / ABOUT',
    title: 'Find a show with less guesswork.',
    lede: 'ShowScout brings movie listings, theatres, showtimes, maps, and screen details together so you can compare options before you book.',
    sections: [
      {
        heading: 'What you can do here',
        body: 'Browse movies and cinemas, compare available showtimes and listed prices, explore map locations, and learn about picture and sound formats. The information shown depends on the source and current coverage.',
      },
      {
        heading: 'Sources and coverage',
        body: 'ShowScout uses listings and data from District by Zomato, BookMyShow, TMDB, OpenStreetMap, theatre submissions, and demo records. Coverage differs by source and place. Labels on listings show their source and, when available, when they were updated.',
      },
      {
        heading: 'Choose the right screen',
        body: 'Format details can help you compare picture and sound options where data is available. Treat them as listing information and confirm with the cinema if a particular format matters to your visit.',
      },
      {
        heading: 'A guide, not a ticket seller',
        body: 'ShowScout helps with discovery and comparison. Booking links open a cinema or ticket provider, where you can check final availability, price, fees, and booking terms. ShowScout does not reserve seats or take ticket payments.',
      },
      {
        heading: 'Get in touch',
        body: 'Questions or corrections? Write to hello@showscoutindia.vercel.app.',
      },
    ],
  },
};

function SimplePage({ path, navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu }) {
  const [toast, setToast] = useState('');
  const [coverage, setCoverage] = useState(null);
  const page = path.slice(1) || 'about';
  const doc = LEGAL_SECTIONS[page];
  const isPolicyPage = ['about', 'terms', 'privacy'].includes(page);

  useEffect(() => {
    if (page !== 'data-transparency') return undefined;
    let active = true;
    getCoverage().then((res) => { if (active && res?.data) setCoverage(res.data); }).catch(() => {});
    return () => { active = false; };
  }, [page]);

  return (
    <div className={`app stitch-page legal-screen ${theme}`}>
      <SiteHeader path={path} navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell"><div className="stitch-hero legal-hero"><div className="stitch-hero-content">
          <span className="stitch-kicker">{doc ? doc.eyebrow.replace('SHOWSCOUT / ', '') : `ShowScout / ${page}`}</span>
          {isPolicyPage && <nav className="policy-nav" aria-label="ShowScout information"><a className={page === 'about' ? 'is-current' : ''} aria-current={page === 'about' ? 'page' : undefined} href="/about" onClick={localLink(navigate, '/about')}>About</a><a className={page === 'terms' ? 'is-current' : ''} aria-current={page === 'terms' ? 'page' : undefined} href="/terms" onClick={localLink(navigate, '/terms')}>Terms</a><a className={page === 'privacy' ? 'is-current' : ''} aria-current={page === 'privacy' ? 'page' : undefined} href="/privacy" onClick={localLink(navigate, '/privacy')}>Privacy</a></nav>}
          <h1>{doc ? doc.title : 'Know what you’re looking at.'}</h1>
          <p>{doc ? doc.lede : 'Every price, showtime and seat figure on ShowScout includes its source, last-updated time and data-quality label.'}</p>
        </div></div></section>

        {page === 'data-transparency' && coverage?.coverage && (
          <section className="stitch-section">
            <div className="movie-detail-panel" style={{ marginBottom: 20 }}>
              <h2>Latest District Collection Snapshot</h2>
              <p>
                District by Zomato lists only selected chains and multiplexes, so ShowScout shows <strong>theatres listed by District</strong> (not every theatre in Kerala).
                Last run read <strong>{coverage.coverage.hubsRead}</strong> Kerala hubs (of {coverage.coverage.hubsDiscovered} discovered),{' '}
                <strong>{coverage.coverage.theatres}</strong> theatres, <strong>{coverage.coverage.films}</strong> films, and{' '}
                <strong>{coverage.coverage.shows}</strong> shows ({coverage.coverage.activeShows} active, {coverage.coverage.staleShows} stale).
                Updated {minutesAgo(coverage.coverage.lastRunAt)} ({coverage.coverage.lastRunAt}).
              </p>
              {Array.isArray(coverage.districts) && (
                <div className="district-coverage-table-wrap">
                  <table className="district-coverage-table">
                    <thead>
                      <tr><th>District</th><th>Theatres</th><th>Films</th><th>Active shows</th></tr>
                    </thead>
                    <tbody>
                      {coverage.districts.map((d) => (
                        <tr key={d.slug}>
                          <td><a href={`/cities/${d.slug}`} onClick={localLink(navigate, `/cities/${d.slug}`)}>{districtLabel(d.district)}</a></td>
                          <td className="tabular-nums">{d.theatresCount}</td>
                          <td className="tabular-nums">{d.filmsCount}</td>
                          <td className="tabular-nums">{d.activeShowsCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            {coverage.bookmyshow && (
              <div className="movie-detail-panel" style={{ marginBottom: 20 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div>
                    <h2>BookMyShow Monitor Provider</h2>
                    <p style={{ margin: '4px 0 0' }}>
                      Status: <strong>{coverage.bookmyshow.connectionStatus}</strong> · Method: <code>{coverage.bookmyshow.method}</code> ·{' '}
                      {coverage.bookmyshow.moviesCount} movies, {coverage.bookmyshow.theatresCount} theatres, {coverage.bookmyshow.showtimesCount} showtimes
                      {coverage.bookmyshow.lastSuccessAt ? ` · Last synced ${minutesAgo(coverage.bookmyshow.lastSuccessAt)}` : ''}
                    </p>
                  </div>
                  <a className="secondary-button" href="/admin" onClick={localLink(navigate, '/admin')}>
                    Open Admin Dashboard <ArrowRight size={14} />
                  </a>
                </div>
              </div>
            )}
          </section>
        )}

        {doc ? (
          <div className={`stitch-section stitch-legal-grid ${isPolicyPage ? 'policy-copy' : ''}`}>
            {doc.sections.map((section) => (
              <section className={isPolicyPage ? 'policy-section' : 'legal-card'} key={section.heading}>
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

function FormatsPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu }) {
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
      <SiteHeader path="/formats" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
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

function FormatDetailPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, formatSlug }) {
  const [format, setFormat] = useState(() => PUBLIC_FORMATS.find((item) => item.slug === formatSlug) ?? null);
  const [loading, setLoading] = useState(!format);
  useEffect(() => {
    if (format) { setLoading(false); return; }
    let active = true;
    getFormats().then((response) => {
      const found = response.data.find((item) => item.key === formatSlug);
      if (active && found) { setFormat(found); setLoading(false); }
    }).catch(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [formatSlug]);
  const name = format?.name ?? formatSlug.replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
  useEffect(() => { updateSeoMetadata(`/formats/${formatSlug}`, format ?? { name }); }, [formatSlug, format, name]);
  const filterParam = format?.kind === 'sound' ? `sound=${encodeURIComponent(name)}` : `format=${encodeURIComponent(name)}`;
  if (loading) {
    return (
      <div className={`app stitch-page format-detail-screen ${theme}`}>
        <SiteHeader path="/formats" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
        <main className="stitch-main"><section className="stitch-shell"><div className="stitch-hero formats-hero"><div className="stitch-hero-content formats-hero-content">
          <span className="editorial-kicker">Format details</span>
          <h1>Loading format details…</h1>
        </div></div></section></main>
        <SiteFooter navigate={navigate} />
      </div>
    );
  }
  return (
    <div className={`app stitch-page format-detail-screen ${theme}`}>
      <SiteHeader path="/formats" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell"><div className="stitch-hero formats-hero"><div className="stitch-hero-content formats-hero-content">
          <span className="editorial-kicker">{format?.kind === 'sound' ? 'Sound system' : 'Picture format'}</span>
          <h1>{name}</h1>
          <p>{format?.bestFor || `Explore ${name} information listed in the ShowScout format catalogue.`}</p>
          <div className="movie-detail-actions" style={{ marginTop: 20 }}>
            <a className="primary-button" href={`/showtimes?${filterParam}`} onClick={localLink(navigate, `/showtimes?${filterParam}`)}>
              Find theatres with {name} <ArrowRight size={15} />
            </a>
            <a className="secondary-button" href="/formats" onClick={localLink(navigate, '/formats')}>All formats</a>
          </div>
        </div></div></section>
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function AlertsPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, theatres, notify, toast }) {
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
      <SiteHeader path="/alerts" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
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
            <label htmlFor="alerts-page-email">Email address<input id="alerts-page-email" name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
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

function PortalPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, notify, toast }) {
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
      <SiteHeader path="/portal" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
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
                <label htmlFor="portal-email">Operator email<input id="portal-email" name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ops@theatre.in" /></label>
                <label htmlFor="portal-password">Password<input id="portal-password" name="password" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Minimum 8 characters" /></label>
                {mode === 'signup' && <label htmlFor="portal-theatre-id">Theatre ID<input id="portal-theatre-id" name="theatreId" value={theatreId} onChange={(e) => setTheatreId(e.target.value)} placeholder="thr-1" /></label>}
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

function AdminDashboardPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, notify, toast }) {
  const [status, setStatus] = useState(null);
  const [scraperHealth, setScraperHealth] = useState(null);
  const [scraperLogs, setScraperLogs] = useState(null);
  const [showLogs, setShowLogs] = useState(false);
  const [selectedDistrict, setSelectedDistrict] = useState('thiruvananthapuram');
  const [adminSecret, setAdminSecret] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importFormat, setImportFormat] = useState('json');
  const [importText, setImportText] = useState('');
  const [message, setMessage] = useState('');

  async function refreshStatus(secretOverride = adminSecret) {
    setLoading(true);
    const authOpts = secretOverride ? { adminSecret: secretOverride } : {};
    try {
      const [monRes, scrRes] = await Promise.allSettled([
        getBmsMonitorStatus(authOpts),
        getBmsScraperStatus(authOpts),
      ]);
      if (monRes.status === 'fulfilled') {
        setStatus(monRes.value.data);
      }
      if (scrRes.status === 'fulfilled') {
        setScraperHealth(scrRes.value.data || null);
      }
      if (monRes.status === 'rejected' && scrRes.status === 'rejected') {
        throw monRes.reason;
      }
      setMessage('');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to load BookMyShow Monitor status');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refreshStatus('');
  }, []);

  async function handleScraperCollect(mode, districtSlug = null) {
    setSyncing(true);
    setMessage('');
    const authOpts = adminSecret ? { adminSecret } : {};
    try {
      const payload = districtSlug ? { mode, district: districtSlug } : { mode };
      const res = await runBmsScraper(payload, authOpts);
      if (res.data) setScraperHealth(res.data);
      await refreshStatus();
      const summaryMsg = districtSlug
        ? `BookMyShow ${mode} collection finished for ${districtSlug}`
        : `BookMyShow ${mode} collection completed`;
      setMessage(summaryMsg);
      notify(summaryMsg);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Scraper run failed (falling back to monitor if cloud-hosted)');
    } finally {
      setSyncing(false);
    }
  }

  async function handleToggleLogs() {
    if (showLogs) {
      setShowLogs(false);
      return;
    }
    try {
      const res = await getBmsScraperLogs(adminSecret ? { adminSecret } : {});
      setScraperLogs(res.data || { jobs: [], errors: [] });
      setShowLogs(true);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to fetch scraper logs');
    }
  }

  async function handleManualSync() {
    setSyncing(true);
    setMessage('');
    try {
      const res = await syncBmsMonitor(adminSecret ? { adminSecret } : {});
      setStatus(res.data);
      if (res.sync?.ok) {
        const msg = res.sync.duplicate
          ? `BookMyShow synced (snapshot unchanged, ${res.sync.fetched} shows)`
          : `BookMyShow synced ${res.sync.fetched} shows`;
        setMessage(msg);
        notify(msg);
      } else {
        setMessage(res.sync?.error || `Sync status: ${res.sync?.status}`);
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Manual sync failed');
    } finally {
      setSyncing(false);
    }
  }

  async function handleImport(event) {
    event.preventDefault();
    if (!importText.trim()) return;
    setImporting(true);
    setMessage('');
    try {
      const res = await importBmsMonitorFeed(
        { format: importFormat, payload: importText },
        adminSecret ? { adminSecret } : {},
      );
      setStatus(res.data);
      if (res.imported.shows > 0) {
        const summary = `Imported ${res.imported.shows} BookMyShow shows across ${res.imported.theatres} theatres (${res.imported.movies} movies).`;
        setMessage(summary);
        notify('BookMyShow feed imported');
      } else {
        setMessage(`No usable BookMyShow shows imported (0 accepted, ${res.imported.rejectedCount} rejected).`);
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className={`app stitch-page admin-screen ${theme}`}>
      <SiteHeader path="/admin" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell">
          <div className="stitch-hero">
            <div className="stitch-hero-content">
              <span className="editorial-kicker">Provider administration</span>
              <h1>BookMyShow <em>Monitor</em> Admin.</h1>
              <p>Manage authorized BookMyShow-Monitor synchronization, inspect 14-district coverage, track failures, and upload manual authorized exports without bypassing Cloudflare.</p>
              <div className="movie-detail-actions" style={{ marginTop: 18, flexWrap: 'wrap', gap: 10 }}>
                <button type="button" className="primary-button" disabled={syncing} onClick={() => handleScraperCollect('full')}>
                  <Zap size={16} />
                  <span>{syncing ? 'Collecting…' : 'Start Full Collection (All 14)'}</span>
                </button>
                <button type="button" className="secondary-button" disabled={syncing} onClick={() => handleScraperCollect('showtimes')}>
                  <span>Refresh Showtimes</span>
                </button>
                <button type="button" className="secondary-button" disabled={syncing} onClick={() => handleScraperCollect('retry-failed')}>
                  <span>Retry Failed Jobs</span>
                </button>
                <button type="button" className="secondary-button" disabled={syncing} onClick={handleManualSync}>
                  <span>Sync Monitor API</span>
                </button>
                <button type="button" className="secondary-button" disabled={loading} onClick={() => refreshStatus()}>
                  <span>{loading ? 'Refreshing…' : 'Refresh Status'}</span>
                </button>
                <button type="button" className="secondary-button" onClick={handleToggleLogs}>
                  <span>{showLogs ? 'Hide Logs' : 'View Logs'}</span>
                </button>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
                <select aria-label="Select district to refresh" value={selectedDistrict} onChange={(e) => setSelectedDistrict(e.target.value)}>
                  {(scraperHealth?.districts || PUBLIC_CITIES).map((d) => {
                    const slug = d.districtSlug || d.slug;
                    const label = d.district;
                    return <option key={slug} value={slug}>{label}</option>;
                  })}
                </select>
                <button type="button" className="secondary-button" disabled={syncing} onClick={() => handleScraperCollect('full', selectedDistrict)}>
                  <span>Refresh Selected District</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="stitch-section">
          {message && (
            <div className="continue-banner" role="status" aria-live="polite" style={{ marginBottom: 18 }}>
              <div className="continue-banner-copy">
                <Info size={16} />
                <span>{message}</span>
              </div>
            </div>
          )}

          {scraperHealth && (
            <>
              <div className="admin-kpi-grid" style={{ marginBottom: 20 }}>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">14-District Scraper Status</span>
                  <h2 style={{ marginTop: 6 }}>{scraperHealth.currentJob?.status || 'idle'} · {scraperHealth.operationalDistrictsCount ?? 0}/14 operational</h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13 }}>
                    Last successful collection: {scraperHealth.lastSuccessfulSyncAt ? minutesAgo(scraperHealth.lastSuccessfulSyncAt) : 'Never'}
                  </p>
                </div>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">SQLite Catalog Totals</span>
                  <h2 className="tabular-nums" style={{ marginTop: 6 }}>{scraperHealth.discoveredMoviesCount ?? 0} movies · {scraperHealth.discoveredTheatresCount ?? 0} theatres</h2>
                  <p className="tabular-nums" style={{ margin: '4px 0 0', fontSize: 13 }}>
                    {scraperHealth.collectedShowtimesCount ?? 0} active showtimes · {scraperHealth.enrichedMetadataCount ?? 0} metadata · {scraperHealth.theatresWithCoordsCount ?? 0} GPS coords
                  </p>
                </div>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">Request Telemetry</span>
                  <h2 className="tabular-nums" style={{ marginTop: 6 }}>{scraperHealth.successfulRequests ?? 0} ok · {scraperHealth.failedRequests ?? 0} failed</h2>
                  <p className="tabular-nums" style={{ margin: '4px 0 0', fontSize: 13 }}>
                    Retries: {scraperHealth.retries ?? 0} · Blocked: {scraperHealth.blockedRequests ?? 0} · Parse errors: {scraperHealth.parseErrors ?? 0}
                  </p>
                </div>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">Incomplete &amp; Errors</span>
                  <h2 className="tabular-nums" style={{ marginTop: 6 }}>{scraperHealth.incompleteDistricts?.length ?? 0} incomplete districts</h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13 }}>
                    {scraperHealth.lastError ? `Last error: ${scraperHealth.lastError}` : 'No active scraper error recorded'}
                  </p>
                </div>
              </div>

              <div className="movie-detail-panel" style={{ marginBottom: 20 }}>
                <h2>Automated 14-District Scraper Coverage (SQLite Live)</h2>
                <p>
                  Configured: <strong>{scraperHealth.totalConfiguredDistricts ?? 14}</strong> · Operational: <strong>{scraperHealth.operationalDistrictsCount ?? 0}</strong> · Partial: <strong>{scraperHealth.partialDistrictsCount ?? 0}</strong> · Unavailable: <strong>{scraperHealth.unavailableDistrictsCount ?? 0}</strong> · Incomplete: <strong>{scraperHealth.incompleteDistricts?.join(', ') || 'None'}</strong>
                </p>
                <div className="district-coverage-table-wrap">
                  <table className="district-coverage-table">
                    <thead>
                      <tr><th>District</th><th>BMS Slug</th><th>Status</th><th>Movies</th><th>Theatres</th><th>Showtimes</th><th>Last Error / Sync</th></tr>
                    </thead>
                    <tbody>
                      {(scraperHealth.districts ?? []).map((d) => (
                        <tr key={d.districtSlug}>
                          <td><a href={`/cities/${d.districtSlug}`} onClick={localLink(navigate, `/cities/${d.districtSlug}`)}>{districtLabel(d.district)}</a></td>
                          <td><code>{d.bmsSlug}</code></td>
                          <td><code>{d.status}</code></td>
                          <td className="tabular-nums">{d.moviesDiscovered}</td>
                          <td className="tabular-nums">{d.theatresDiscovered}</td>
                          <td className="tabular-nums">{d.showtimesCollected}</td>
                          <td style={{ fontSize: 12 }}>{d.lastError || (d.lastSuccessAt ? minutesAgo(d.lastSuccessAt) : 'Not run')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {showLogs && scraperLogs && (
                <div className="movie-detail-panel" style={{ marginBottom: 20 }}>
                  <h2>Scraper Jobs &amp; Error Logs (Sanitized)</h2>
                  <p style={{ fontSize: 13 }}>Recent jobs: {scraperLogs.jobs?.length ?? 0} · Recent errors: {scraperLogs.errors?.length ?? 0}</p>
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                    {(scraperLogs.jobs ?? []).slice(0, 6).map((j) => (
                      <li key={j.id} style={{ fontSize: 12, marginBottom: 4 }}>
                        <strong>Job #{j.id} [{j.job_type}]</strong> ({j.status}) · districts={j.districts_ok}/{j.districts_total} · movies={j.movies_count} · theatres={j.theatres_count} · showtimes={j.showtimes_count} · {j.started_at}
                      </li>
                    ))}
                    {(scraperLogs.errors ?? []).slice(0, 8).map((e) => (
                      <li key={e.id} style={{ fontSize: 12, marginBottom: 4, color: 'var(--accent-text)' }}>
                        <strong>[{e.district_slug || 'global'} · {e.stage} · {e.error_type}]</strong> {e.message} ({e.occurred_at})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          {status && (
            <>
              <div className="admin-kpi-grid">
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">Connection status</span>
                  <h2 style={{ marginTop: 6 }}>{status.connectionStatus}</h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13 }}>
                    Method: <code>{status.method}</code> · Provenance: <code>{status.sourceType || 'none'}</code> · Enabled: <strong>{status.enabled ? 'Yes' : 'No'}</strong>
                  </p>
                </div>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">Last successful sync</span>
                  <h2 style={{ marginTop: 6 }}>{status.lastSuccessAt ? minutesAgo(status.lastSuccessAt) : 'Never'}</h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13 }}>
                    {status.sourceUpdatedAt ? `Source updated: ${status.sourceUpdatedAt} · ` : ''}
                    {status.dataFreshnessMinutes != null ? `Fetched: ${status.lastSuccessAt} (${status.dataFreshnessMinutes} min ago)` : 'Zero synced records retrieved yet'}
                  </p>
                </div>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">Catalog collected</span>
                  <h2 className="tabular-nums" style={{ marginTop: 6 }}>{status.moviesCount} movies · {status.theatresCount} theatres</h2>
                  <p className="tabular-nums" style={{ margin: '4px 0 0', fontSize: 13 }}>
                    {status.showtimesCount} active showtimes · {status.operationalDistrictsCount ?? 0}/14 operational districts
                  </p>
                </div>
                <div className="movie-detail-panel">
                  <span className="editorial-kicker">Reliability &amp; discovery</span>
                  <h2 className="tabular-nums" style={{ marginTop: 6 }}>{status.failedRequests} failed attempts</h2>
                  <p className="tabular-nums" style={{ margin: '4px 0 0', fontSize: 13 }}>
                    Movie discovery: <code>{status.movieDiscoveryStatus || 'not_tested'}</code> · Theatre discovery: <code>{status.theatreDiscoveryStatus || 'not_tested'}</code> · Interval: {Math.round((status.refreshIntervalSec || 900) / 60)}m
                  </p>
                </div>
              </div>

              <div className="movie-detail-panel" style={{ marginTop: 20 }}>
                <h2>14 Kerala District Coverage (Configured vs. Operational)</h2>
                <p>
                  Configured districts: <strong>{status.districtCoverage?.length ?? 14}</strong> · Operational: <strong>{status.operationalDistrictsCount ?? 0}</strong> · Partial: <strong>{status.partialDistrictsCount ?? 0}</strong> · Source unavailable: <strong>{status.unavailableDistrictsCount ?? 0}</strong> · No data: <strong>{status.noDataDistrictsCount ?? 0}</strong> · Not tested: <strong>{status.notTestedDistrictsCount ?? 0}</strong>
                </p>
                <div className="district-coverage-table-wrap">
                  <table className="district-coverage-table">
                    <thead>
                      <tr><th>District</th><th>Hub Config</th><th>Operational Status</th><th>Theatres</th><th>Movies</th><th>Showtimes</th></tr>
                    </thead>
                    <tbody>
                      {(status.districtCoverage ?? []).map((d) => {
                        const stLabel =
                          d.operationalStatus === 'operational'
                            ? 'Operational'
                            : d.operationalStatus === 'partially_operational'
                              ? 'Partially operational'
                              : d.operationalStatus === 'source_unavailable'
                                ? 'Source unavailable'
                                : d.operationalStatus === 'no_data'
                                  ? 'No data'
                                  : 'Not tested';
                        return (
                          <tr key={d.slug}>
                            <td><a href={`/cities/${d.slug}`} onClick={localLink(navigate, `/cities/${d.slug}`)}>{districtLabel(d.district)}</a></td>
                            <td>{d.nativeBmsSupport ? 'Kochi built-in' : 'Override / feed'}</td>
                            <td><code>{stLabel}</code></td>
                            <td className="tabular-nums">{d.theatresCount}</td>
                            <td className="tabular-nums">{d.moviesCount}</td>
                            <td className="tabular-nums">{d.showtimesCount}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {status.recentErrors?.length > 0 && (
                <div className="movie-detail-panel" style={{ marginTop: 20 }}>
                  <h2>Recent Sync Errors</h2>
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                    {status.recentErrors.slice(0, 8).map((err, i) => (
                      <li key={`${err.at}-${i}`} style={{ fontSize: 13, marginBottom: 4 }}>
                        <strong>[{err.stage}]</strong> {err.at}: {err.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          <div className="movie-detail-panel" style={{ marginTop: 20 }}>
            <h2>Authorized Feed &amp; Manual Import Fallback</h2>
            <p>
              Paste JSON from BookMyShow-Monitor (<code>GET /api/v1/dataset</code> or <code>POST /api/v1/run-sync</code>) or CSV rows if direct sync is blocked by upstream protections.
            </p>
            <form onSubmit={handleImport} className="portal-form">
              <label>
                Admin Secret (optional in local dev)
                <input type="password" value={adminSecret} onChange={(e) => setAdminSecret(e.target.value)} placeholder="x-admin-secret if configured on server" />
              </label>
              <label>
                Format
                <select value={importFormat} onChange={(e) => setImportFormat(e.target.value)}>
                  <option value="json">BookMyShow-Monitor JSON (/api/v1/dataset or /run-sync)</option>
                  <option value="csv">CSV export</option>
                </select>
              </label>
              <label>
                Payload
                <textarea rows={5} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder='[{"movie":"Ramayana","event_code":"ET00439706","venue_name":"PVR Lulu Mall","city":"Kochi","date_code":"20261209","time":"07:30 PM","language":"Malayalam","screen_attr":"2D","categories":[{"priceDesc":"PRIME","curPrice":"220","availStatus":"3"}]}]' />
              </label>
              <button type="submit" className="primary-button" disabled={importing}>
                {importing ? 'Importing…' : 'Import Authorized BMS Payload'} <ArrowRight size={15} />
              </button>
            </form>
          </div>
        </section>
        {toast && <div className="toast" role="status"><Check size={15} /> {toast}</div>}
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function MoviesPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu }) {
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
      const legacyMovies = Array.isArray(legacyResponse?.data) ? legacyResponse.data : [];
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
        <section className="stitch-shell">
          <div className="stitch-hero movies-hero"><div className="stitch-hero-content movies-hero-content">
            <span className="editorial-kicker">Film directory</span>
            <h1>Movies in <em>{districtHeading}.</em></h1>
            <p>Browse films now showing and coming soon in {districtHeading}. Choose a title to compare theatres, showtimes, and ticket prices.</p>
            <label className="stitch-search movies-search" style={{ marginTop: 20 }}>
              <Search size={18} />
              <input id="movies-dir-search" name="q" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search movies, languages, or genres..." aria-label="Search movies, languages, or genres" />
              {query && <button type="button" className="clear-inline-btn" aria-label="Clear movie search" onClick={() => setQuery('')}><X size={16} /></button>}
            </label>
          </div></div>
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

          <div className="stitch-section-heading"><div><h2>On screen in {districtHeading}</h2><p role="status" aria-live="polite">{visibleMovies.length} movies in {districtHeading}</p></div></div>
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

function MovieDetailPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, movieSlug, liveMovies = [] }) {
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
      let movieData = legacyResponse?.data ?? preloaded ?? (keralaMovie ? mapKeralaMovieRecord(keralaMovie) : null);

      if (!movieData) {
        try {
          const fallback = await getMovies();
          movieData = fallback.data.find((item) => item.slug === movieSlug || item.id === movieSlug) ?? null;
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

        const query = { district: selectedDistrict ?? undefined, date: 'all', limit: 200 };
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
        setDates(mapped.dates);
        setSelectedDate(mapped.dates[0] ?? 'all');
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
                    const detailStatus = resolveUiMovieStatus(movie, dates, theatres);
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
                    : 'No active theatre showtimes are listed for this title right now.'}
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
                        onClick={() => { setSelectedDate(date); setSelectedDistrict('All'); }}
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
                                <div className="ticket-stub-grid">
                                  {shows.map((show) => {
                                    const timeLabel = formatShowTime(show.startsAt);
                                    return (
                                      <ShowtimeTile
                                        key={show.id}
                                        time={timeLabel}
                                        format={show.formatRaw || show.format}
                                        language={show.language}
                                        priceFromPaise={show.priceFromPaise}
                                        currency={show.currency}
                                    status={show.status}
                                    listingStatus={show.listingStatus}
                                    bookingUrl={show.bookingUrl ?? theatre.sourceUrl}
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
                                  />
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

function theatreInitials(name) {
  return (name ?? 'SC').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');
}

function TheatresPage({ navigate, theme = 'light', city = 'Ernakulam', selectedLocation, onCityChange, onOpenLocation, onOpenSearch, onCompareTheatre, mobileMenu, setMobileMenu }) {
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
        <section className="stitch-shell">
          <div className="stitch-hero theatres-hero"><div className="stitch-hero-content theatres-hero-content">
            <h1>Find a <em>theatre.</em></h1>
            <p>Explore verified cinema locations and available shows around your selected place, including theatres across district borders.</p>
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
              <Search size={15} />
              <input id="theatres-dir-search" name="q" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Filter by theatre, format or sound..." aria-label="Filter theatres" />
            </label>
            <span className="theatre-results-count" role="status" aria-live="polite">
              {visibleTheatres.length} {selectedLocation
                ? `verified theatres near ${selectedLocation.canonicalName}${meta?.expanded ? ` · expanded to ${meta.searchedRadiusKm} km` : ''}`
                : `screens in ${selectedCity}`}
            </span>
            <div className="view-toggle" role="tablist" aria-label="Theatres view mode">
              <button type="button" role="tab" aria-selected={viewMode === 'list'} className={viewMode === 'list' ? 'active' : ''} onClick={() => setViewMode('list')}>
                <List size={14} /> List
              </button>
              <button type="button" role="tab" aria-selected={viewMode === 'map'} className={viewMode === 'map' ? 'active' : ''} onClick={() => setViewMode('map')}>
                <MapIcon size={14} /> Map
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
              {meta?.emptyReason === 'no_district_listing' ? (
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

function TheatreDetailPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, theatreSlug }) {
  const [theatre, setTheatre] = useState(null);
  const [selectedFormat, setSelectedFormat] = useState('All');
  const [showPage, setShowPage] = useState(1);
  const [status, setStatus] = useState('loading');
  useEffect(() => {
    let active = true;
    setShowPage(1);
    setStatus('loading');
    getKeralaTheatreDetail(theatreSlug, { date: 'all', page: 1, limit: 200 })
      .then(async (firstPage) => {
        const totalPages = Math.max(1, Number(firstPage.pagination?.totalPages) || 1);
        const remainingPages = await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, index) =>
            getKeralaTheatreDetail(theatreSlug, { date: 'all', page: index + 2, limit: 200 }),
          ),
        );
        const showtimes = [
          ...(firstPage.data?.showtimes ?? []),
          ...remainingPages.flatMap((page) => page.data?.showtimes ?? []),
        ];
        const bmsShowtimesCount = showtimes.filter((show) => show.platform === 'bms').length;
        const districtShowtimesCount = showtimes.filter((show) => show.platform === 'district').length;
        const base = mapKeralaTheatreRecord({
          ...firstPage.data,
          bmsShowtimesCount,
          districtShowtimesCount,
        });
        const mapped = mapKeralaShowtimesToTheatres(showtimes, [base]).theatres[0];
        const found = mapped ? { ...base, ...mapped } : base;
        if (active) { setTheatre(found); setStatus('ready'); }
      })
      .catch(async () => {
        const districtResponses = await Promise.all(
          PUBLIC_CITIES.map((item) => getTheatres(item.district).catch(() => null)),
        );
        const normalizedSlug = theatreSlug.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const fallback = districtResponses
          .flatMap((response) => response?.data ?? [])
          .find((item) =>
            item.slug === theatreSlug
            || String(item.id) === theatreSlug
            || String(item.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') === normalizedSlug,
          );
        if (!active) return;
        if (fallback) {
          setTheatre(fallback);
          setStatus('ready');
        } else {
          setTheatre(null);
          setStatus('missing');
        }
      });
    return () => { active = false; };
  }, [theatreSlug]);
  useEffect(() => { updateSeoMetadata(`/theatres/${theatreSlug}`, theatre); }, [theatreSlug, theatre]);
  if (status === 'missing') return <NotFoundPage navigate={navigate} />;
  if (status === 'loading') {
    return (
      <div className={`app stitch-page theatre-detail-screen ${theme}`}>
        <SiteHeader path="/theatres" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
        <main className="stitch-main">
          <section className="stitch-shell" role="status" aria-label="Loading cinema details">
            <div className="stitch-hero theatres-hero"><div className="stitch-hero-content">
              <span className="editorial-kicker">Venue details</span>
              <h1>Loading cinema details…</h1>
            </div></div>
            <div className="stitch-theatre-grid">
              {Array.from({ length: 3 }, (_, idx) => <VenueCardSkeleton key={idx} />)}
            </div>
          </section>
        </main>
        <SiteFooter navigate={navigate} />
      </div>
    );
  }

  const formats = [...new Set([...(theatre?.formats ?? []), ...(theatre?.soundSystems ?? [])])];
  const visibleShows = (theatre?.shows ?? []).filter(
    (s) => selectedFormat === 'All' || s.format === selectedFormat || s.formatRaw === selectedFormat || s.formatSlug === selectedFormat || s.soundSystem === selectedFormat,
  );
  const SHOWS_PER_PAGE = 24;
  const totalPages = Math.max(1, Math.ceil(visibleShows.length / SHOWS_PER_PAGE));
  const pagedShows = visibleShows.slice((showPage - 1) * SHOWS_PER_PAGE, showPage * SHOWS_PER_PAGE);
  const matchedImg = theatre?.imageUrl
    ? { src: theatre.imageUrl, isLogo: theatre.imageUrl.endsWith('.svg') || theatre.imageUrl.includes('-logo.') }
    : resolveRealTheatreImage(theatre?.name);

  return (
    <div className={`app stitch-page theatre-detail-screen ${theme}`}>
      <SiteHeader path="/theatres" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell"><div className="stitch-hero theatres-hero"><div className="stitch-hero-content">
          <span className="editorial-kicker">Venue details</span>
          <h1>{theatre?.name ?? (status === 'error' ? 'Venue details unavailable' : 'Loading cinema details…')}</h1>
          {status === 'error' && <p role="status">Live theatre details could not be loaded. Please try again shortly.</p>}
          {theatre?.address && <p>{theatre.address}</p>}
          {theatre && (
            <div className="movie-detail-actions" style={{ marginTop: 18 }}>
              {theatre.sourceUrl && (
                <a className="primary-button" href={theatre.sourceUrl} target="_blank" rel="noopener noreferrer">
                  <Ticket size={15} /> {theatre.source === 'bms' ? 'Open BookMyShow' : theatre.source === 'combined' ? 'Open booking source' : 'Book on District'} <ArrowUpRight size={14} />
                </a>
              )}
              <a className="secondary-button" href={googleMapsUrl(theatre)} target="_blank" rel="noreferrer">
                <MapPin size={15} /> Open in Google Maps
              </a>
              <a className="secondary-button" href="/theatres" onClick={localLink(navigate, '/theatres')}>All theatres</a>
            </div>
          )}
        </div></div></section>
        {theatre && <section className="stitch-section">
          <div className="movie-detail-panel" style={{ marginBottom: 22 }}>
            {matchedImg && (
              <div className="stitch-venue-art" style={{ maxWidth: 420, borderRadius: 12, marginBottom: 16 }}>
                <img className={matchedImg.isLogo ? 'venue-logo' : ''} src={matchedImg.src} alt={`${theatre.name} cinema`} width="420" height="236" />
              </div>
            )}
            <h2>Venue information</h2>
            <p>{theatre.address || 'Address not provided'}</p>
            {theatre.pin && <p>PIN: {theatre.pin}</p>}
            {theatre.sourceHub && <p>District hub: {theatre.sourceHub}</p>}
            {theatre.screensCount != null && <p>Screens listed: {theatre.screensCount}</p>}
            {theatre.formats?.length > 0 && <p>Picture formats: {theatre.formats.join(', ')}</p>}
            {theatre.soundSystems?.length > 0 && <p>Sound systems: {theatre.soundSystems.join(', ')}</p>}
            <p className="directory-note">Source: {formatSourceLabel(theatre.source)}{theatre.lastUpdatedAt ? ` · Updated ${minutesAgo(theatre.lastUpdatedAt)}` : ''}. Confirm schedules and pricing directly on District or with the cinema.</p>
          </div>

          {formats.length > 0 && (
            <div className="stitch-filter-row" role="group" aria-label="Filter shows by format">
              <button type="button" className={selectedFormat === 'All' ? 'active' : ''} aria-pressed={selectedFormat === 'All'} onClick={() => { setSelectedFormat('All'); setShowPage(1); }}>All formats</button>
              {formats.map((fmt) => (
                <button key={fmt} type="button" className={selectedFormat === fmt ? 'active' : ''} aria-pressed={selectedFormat === fmt} onClick={() => { setSelectedFormat(fmt); setShowPage(1); }}>{fmt}</button>
              ))}
            </div>
          )}

          {pagedShows.length > 0 && (
            <>
              <div className="ticket-stub-grid" style={{ marginTop: 16 }}>
                {pagedShows.map((show) => (
                  <ShowtimeTile
                    key={show.id}
                    time={formatShowTime(show.startsAt)}
                    format={show.formatRaw || show.format}
                    language={show.language}
                    priceFromPaise={show.priceFromPaise}
                    currency={show.currency}
                    status={show.status}
                    listingStatus={show.listingStatus}
                    bookingUrl={show.bookingUrl ?? theatre.sourceUrl}
                    bookingLabel={show.source === 'bms' ? 'Book on BookMyShow' : 'Book on District'}
                    href={`/shows/${encodeURIComponent(show.id)}`}
                    onNavigate={navigate}
                  />
                ))}
              </div>
              {totalPages > 1 && (
                <div className="pagination-bar">
                  <button type="button" className="secondary-button" disabled={showPage <= 1} onClick={() => setShowPage((p) => p - 1)}>Previous</button>
                  <span>Page {showPage} of {totalPages} ({visibleShows.length} shows)</span>
                  <button type="button" className="secondary-button" disabled={showPage >= totalPages} onClick={() => setShowPage((p) => p + 1)}>Next</button>
                </div>
              )}
            </>
          )}
        </section>}
      </main>
      <SiteFooter navigate={navigate} />
    </div>
  );
}

function CityMoviesPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, citySlug }) {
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
        setStatus('ready');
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
        <section className="stitch-shell"><div className="stitch-hero city-movies-hero"><div className="stitch-hero-content">
          <span className="stitch-kicker">Source: District by Zomato · {displayName}{districtData?.generatedAt ? ` · Updated ${minutesAgo(districtData.generatedAt)}` : ''}</span>
          <h1>Theatres &amp; shows in <em>{displayName}.</em></h1>
          <p>
            {districtData?.hasListedTheatres
              ? `${filteredTheatres.length} ${filteredTheatres.length === 1 ? 'theatre' : 'theatres'}, ${totalFilmsInView} ${totalFilmsInView === 1 ? 'film' : 'films'} listed by District by Zomato.`
              : 'Showing theatres listed by District by Zomato in Kerala.'}
          </p>
        </div></div></section>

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
                                bookingUrl={show.bookingUrl ?? theatre.sourceUrl}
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
                    BookMyShow Live Theatres &amp; Showtimes ({bmsTheatresGrouped.length} theatres)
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
                              {mv.shows.map((s) => (
                                <a
                                  key={`bms-show-${s.id}`}
                                  href={s.bookingUrl || 'https://in.bookmyshow.com/'}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="ticket-stub"
                                  title={`Book ${mv.title} on BookMyShow`}
                                >
                                  <strong>{s.showTime}</strong>
                                  <span>{s.language} · {s.format}</span>
                                  <span style={{ fontSize: 11 }}>
                                    {s.screen ? `Screen: ${s.screen}` : 'Screen unavailable'}
                                  </span>
                                  <span style={{ fontSize: 11 }}>
                                    {s.price != null ? `₹${Math.round(s.price)}` : 'Price N/A'} · Book ↗
                                  </span>
                                </a>
                              ))}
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

        {status === 'ready' && (!districtData || !districtData.hasListedTheatres) && (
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

function formatTimeHM(iso) {
  try {
    return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)).toUpperCase();
  } catch { return iso; }
}

function CityMovieTheatresPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, citySlug, movieSlug }) {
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
  const cityDisplay = districtLabel(citySlug);
  return (
    <div className={`app stitch-page city-showtimes-screen ${theme}`}>
      <SiteHeader path="/cities" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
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
          {status === 'loading' && (
            <div className="stitch-theatre-grid" role="status" aria-label="Loading theatres">
              {Array.from({ length: 6 }, (_, idx) => <VenueCardSkeleton key={idx} />)}
            </div>
          )}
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
                    <div className="ticket-stub-grid">
                      {(theatre.shows ?? []).filter((s) => s.status !== 'cancelled').map((show) => {
                        const minPrice = show.prices?.length ? Math.min(...show.prices.map((p) => p.price)) : (show.priceFromPaise != null ? show.priceFromPaise / 100 : null);
                        const href = `/shows/${encodeURIComponent(show.id)}`;
                        return (
                          <ShowtimeTile
                            key={show.id}
                            time={formatTimeHM(show.startsAt)}
                            format={show.screen || 'Screen'}
                            price={minPrice}
                            status={show.status}
                            href={href}
                            onNavigate={navigate}
                          />
                        );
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

function ShowDetailPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, showId }) {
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
      <SiteHeader path="/shows" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main"><section className="stitch-shell"><div className="stitch-hero show-detail-hero"><div className="stitch-hero-content"><span className="editorial-kicker">Show details</span><h1>Loading show details…</h1></div></div></section></main>
      <SiteFooter navigate={navigate} />
    </div>
  );
  if (status === 'error' || !item) return (
    <div className={`app stitch-page show-detail-screen ${theme}`}>
      <SiteHeader path="/shows" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main"><section className="stitch-shell"><div className="stitch-hero show-detail-hero"><div className="stitch-hero-content"><span className="editorial-kicker">Show details</span><h1>Show not found.</h1><p>The showtime you requested is not available.</p><button className="primary-button" onClick={() => navigate('/theatres')}>Browse theatres <ArrowRight size={15} /></button></div></div></section></main>
      <SiteFooter navigate={navigate} />
    </div>
  );
  const bestPrice = data.prices?.length ? Math.min(...data.prices.map((p) => p.price ?? p.total)) : null;
  return (
    <div className={`app stitch-page show-detail-screen ${theme}`}>
      <SiteHeader path="/shows" navigate={navigate} city={city} onOpenLocation={onOpenLocation} onOpenSearch={onOpenSearch} resolved={theme} mobileMenu={mobileMenu} setMobileMenu={setMobileMenu} />
      <main className="stitch-main">
        <section className="stitch-shell"><div className="stitch-hero show-detail-hero"><div className="stitch-hero-content">
          <span className="stitch-kicker">{data.theatre?.name ?? 'Theatre'} · {data.screen ?? 'Screen 1'}</span>
          <h1>{data.movie?.title ?? 'Show Details'}</h1>
          <p>{formatTimeHM(data.startsAt ?? '')} · {data.language ?? 'Language not provided'} · {data.format ?? 'Format not provided'}</p>
        </div></div></section>
        <section className="stitch-section show-detail-prices">
          <div className="stitch-section-heading"><div><h2>Lowest listed ticket price</h2><p>Lowest seat-class price published by {formatSourceLabel(data.source)} (excludes convenience fees)</p></div>{bestPrice != null && <span className="show-detail-best-price">From ₹{bestPrice}</span>}</div>
          <div className="stitch-panel portal-form">
            <div className="directory-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
              {(data.prices ?? []).map((price, index) => (
                <article className="directory-card" key={price.id}>
                  <div className="directory-art" style={{ '--tile': [PALETTE.cyan, PALETTE.pink, PALETTE.magenta, PALETTE.plum][index % 4] }}>
                    <Armchair size={26} />
                  </div>
                  <b>{price.category}</b>
                  <strong>From ₹{price.price}</strong>
                  {price.fetchedAt && <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>Updated {minutesAgo(price.fetchedAt)}</span>}
                  {(data.bookingUrl || data.booking_url || data.theatre?.sourceUrl) && (
                    <a className="primary-button" style={{ marginTop: 10 }} href={data.bookingUrl || data.booking_url || data.theatre?.sourceUrl} target="_blank" rel="noopener noreferrer">
                      Book on District <ArrowUpRight size={14} />
                    </a>
                  )}
                </article>
              ))}
              {!data.prices?.length && <p className="directory-note">No price published for this show.</p>}
            </div>
            <div className="transparency-bar" style={{ marginTop: 16 }}>
              <Info size={14} />
              <span style={{ fontSize: 12 }}>Source: {formatSourceLabel(data.source)} · Updated {minutesAgo(data.fetchedAt || data.lastUpdatedAt || '')}{data.listingStatus === 'stale' ? ' · Not seen in the latest update' : ''}</span>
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
