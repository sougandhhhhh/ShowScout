import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Clock, Film, MapPin, Search, Sparkles, X } from 'lucide-react';
import { getSuggestions } from '../api.ts';
import { ALL_DISTRICTS, DISTRICT_SEARCH_HINTS, resolveDistrictQuery } from '../regions.js';

const RECENT_KEY = 'showscout-recent-searches';

function readRecent() {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const parsed = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
  } catch {
    return [];
  }
}

function saveRecent(term) {
  const clean = String(term ?? '').trim();
  if (!clean) return;
  try {
    const next = [clean, ...readRecent().filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch { /* ignore storage restrictions */ }
}

export function SearchOverlay({ open, onClose, navigate, movies = [], theatres = [], formats = [], onSelectCity }) {
  const [query, setQuery] = useState('');
  const [apiItems, setApiItems] = useState([]);
  const [recent, setRecent] = useState(() => readRecent());
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef(null);
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    setActiveIndex(-1);
    setRecent(readRecent());
    const prevFocus = document.activeElement;
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      window.clearTimeout(t);
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const clean = query.trim();
    if (clean.length < 2) {
      setApiItems([]);
      return undefined;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      getSuggestions(clean)
        .then((res) => { if (active) setApiItems(res.data ?? []); })
        .catch(() => { if (active) setApiItems([]); });
    }, 140);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const list = [];
    const resolvedDistrict = resolveDistrictQuery(q);
    for (const d of ALL_DISTRICTS) {
      const hay = `${d.name} ${DISTRICT_SEARCH_HINTS[d.name] ?? ''}`.toLowerCase();
      if (hay.includes(q) || d.name === resolvedDistrict) {
        list.push({ kind: 'city', title: d.name, sub: 'Kerala district', url: `/cities/${d.slug}`, district: d.name });
      }
    }
    for (const m of movies) {
      const hay = `${m.title} ${(m.languages ?? []).join(' ')} ${(m.genres ?? []).join(' ')}`.toLowerCase();
      if (hay.includes(q)) {
        const slug = m.slug ?? m.id;
        list.push({
          kind: 'movie',
          title: m.title,
          sub: `${m.languages?.length > 1 ? 'Multi Lang' : m.languages?.[0] ?? m.language ?? 'Film'} · ${m.status === 'advance_booking' ? 'Advance booking' : m.status === 'upcoming' || m.status === 'coming_soon' ? 'Coming soon' : 'Now showing'}`,
          url: m.source === 'demo' ? `/movies?q=${encodeURIComponent(m.title)}` : `/movies/${encodeURIComponent(slug)}`,
        });
      }
    }
    for (const t of theatres) {
      const hay = `${t.name} ${t.area ?? t.address ?? ''}`.toLowerCase();
      if (hay.includes(q)) {
        list.push({
          kind: 'theatre',
          title: t.name,
          sub: t.area || t.address || 'Cinema venue',
          url: t.source && t.source !== 'demo' && t.slug ? `/theatres/${encodeURIComponent(t.slug)}` : `/theatres`,
        });
      }
    }
    for (const f of formats) {
      if (`${f.name} ${f.bestFor ?? ''}`.toLowerCase().includes(q)) {
        list.push({
          kind: 'format',
          title: f.name,
          sub: f.kind === 'sound' ? 'Sound system' : 'Picture format',
          url: `/formats/${encodeURIComponent(f.key ?? f.slug)}`,
        });
      }
    }
    for (const s of apiItems) {
      if (!list.some((item) => item.title.toLowerCase() === String(s.title).toLowerCase())) {
        list.push({
          kind: s.type === 'theatre' ? 'theatre' : 'movie',
          title: s.title,
          sub: s.type === 'theatre' ? 'Theatre listing' : 'Movie',
          url: s.type === 'theatre' ? `/theatres/${encodeURIComponent(s.slug)}` : `/movies/${encodeURIComponent(s.slug)}`,
        });
      }
    }
    return list.slice(0, 9);
  }, [query, movies, theatres, formats, apiItems]);

  function openResult(item) {
    saveRecent(query || item.title);
    if (item.kind === 'city' && item.district && onSelectCity) {
      onSelectCity(item.district);
    }
    onClose();
    navigate(item.url);
  }

  function submitSearch(event) {
    event.preventDefault();
    if (activeIndex >= 0 && results[activeIndex]) {
      openResult(results[activeIndex]);
      return;
    }
    const clean = query.trim();
    if (!clean) return;
    saveRecent(clean);
    onClose();
    navigate(`/search?q=${encodeURIComponent(clean)}`);
  }

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) => (results.length ? (prev + 1) % results.length : -1));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) => (results.length ? (prev <= 0 ? results.length - 1 : prev - 1) : -1));
      } else if (event.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll(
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
    return () => window.removeEventListener('keydown', onKey);
  }, [open, results.length, onClose]);

  if (!open) return null;

  return (
    <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div
        ref={dialogRef}
        className="staged-modal search-overlay-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Search ShowScout"
      >
        <form className="search-overlay-form" onSubmit={submitSearch}>
          <Search size={18} />
          <input
            id="search-overlay-input"
            name="q"
            ref={inputRef}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActiveIndex(-1); }}
            placeholder="Search movies, Kerala districts (Kochi, Trivandrum…), theatres, or formats..."
            aria-label="Search ShowScout"
          />
          {query && (
            <button type="button" className="clear-inline-btn" onClick={() => setQuery('')} aria-label="Clear query">
              <X size={16} />
            </button>
          )}
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close search">
            <X size={18} />
          </button>
        </form>

        <div className="search-overlay-body">
          {!query.trim() && recent.length > 0 && (
            <div className="search-group">
              <span className="search-group-label">Recent searches</span>
              <div className="search-recent-row">
                {recent.map((term) => (
                  <button key={term} type="button" className="search-recent-chip" onClick={() => setQuery(term)}>
                    <Clock size={13} />
                    <span>{term}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {!query.trim() && (
            <div className="search-group">
              <span className="search-group-label">Quick explore</span>
              <div className="search-quick-links">
                <a href="/showtimes" onClick={(e) => { e.preventDefault(); onClose(); navigate('/showtimes'); }}>Compare showtimes</a>
                <a href="/movies" onClick={(e) => { e.preventDefault(); onClose(); navigate('/movies'); }}>All Kerala movies</a>
                <a href="/theatres" onClick={(e) => { e.preventDefault(); onClose(); navigate('/theatres'); }}>Find theatres</a>
                <a href="/formats" onClick={(e) => { e.preventDefault(); onClose(); navigate('/formats'); }}>Screen formats</a>
              </div>
            </div>
          )}

          {query.trim() && (
            <span className="sr-only-live" role="status" aria-live="polite">
              {results.length} {results.length === 1 ? 'result' : 'results'} for {query.trim()}
            </span>
          )}

          {query.trim() && results.length > 0 && (
            <div className="search-results-list" role="listbox" aria-label="Search suggestions">
              {results.map((item, idx) => (
                <button
                  type="button"
                  key={`${item.kind}-${item.title}-${idx}`}
                  role="option"
                  aria-selected={idx === activeIndex}
                  className={`search-result-row ${idx === activeIndex ? 'is-highlighted' : ''}`}
                  onClick={() => openResult(item)}
                >
                  <span className="search-result-icon" aria-hidden="true">
                    {item.kind === 'city' ? <MapPin size={15} /> : item.kind === 'format' ? <Sparkles size={15} /> : <Film size={15} />}
                  </span>
                  <span className="search-result-text">
                    <strong>{item.title}</strong>
                    <small>{item.sub}</small>
                  </span>
                  <ArrowRight size={15} />
                </button>
              ))}
              <button
                type="button"
                className="search-view-all-btn"
                onClick={() => {
                  saveRecent(query.trim());
                  onClose();
                  navigate(`/search?q=${encodeURIComponent(query.trim())}`);
                }}
              >
                <span>See all results for &ldquo;{query.trim()}&rdquo;</span>
                <ArrowRight size={15} />
              </button>
            </div>
          )}

          {query.trim() && results.length === 0 && (
            <div className="search-empty-box">
              <p>No direct match for &ldquo;{query.trim()}&rdquo;.</p>
              <div className="search-quick-links">
                <button type="button" onClick={() => setQuery('')}>Clear search</button>
                <a href="/movies" onClick={(e) => { e.preventDefault(); onClose(); navigate('/movies'); }}>Browse all movies</a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
