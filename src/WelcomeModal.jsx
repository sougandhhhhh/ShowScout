import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Compass, MapPin, Search, Sparkles, X } from 'lucide-react';
import { Logo } from './Logo.jsx';

const CITY_META = {
  Alappuzha: {
    tagline: 'Backwaters & Snake Boats',
    accent: 'var(--teal)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M6 31c6 0 11-5 18-5s12 5 18 5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M10 37c5 0 9-3 14-3s9 3 14 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity=".65" />
        <path d="M13 26l4-10h14l4 10" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M20 16v-4h8v4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    ),
  },
  Ernakulam: {
    tagline: 'Fishing Nets & Metro',
    accent: 'var(--accent)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M10 34L22 12l16 14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M18 19l11 9-10 4-1-13z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <path d="M6 38c6-2 12 2 18 0s12 2 18 0" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    ),
  },
  Idukki: {
    tagline: 'Arch Dam & Misty Hills',
    accent: 'var(--teal)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M6 34L17 15l9 11 7-9 9 17" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M15 26c5 5 13 5 18 0" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M12 38h24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity=".65" />
      </svg>
    ),
  },
  Kannur: {
    tagline: 'Theyyam & Heritage Forts',
    accent: 'var(--magenta)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M14 27a10 10 0 0 1 20 0" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M10 27h28M16 14l8-5 8 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="24" cy="27" r="4" stroke="currentColor" strokeWidth="2.2" />
        <path d="M18 37h12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    ),
  },
  Kasaragod: {
    tagline: 'Bekal Fort & Coastline',
    accent: 'var(--plum)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M10 36V18h5v-4h5v4h8v-4h5v4h5v18H10z" stroke="currentColor" strokeWidth="2.3" strokeLinejoin="round" />
        <path d="M21 36v-8a3 3 0 0 1 6 0v8" stroke="currentColor" strokeWidth="2.2" />
      </svg>
    ),
  },
  Kollam: {
    tagline: 'Ashtamudi & Lighthouse',
    accent: 'var(--accent)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M21 12h6l2 24h-10l2-24z" stroke="currentColor" strokeWidth="2.3" strokeLinejoin="round" />
        <path d="M18 12h12M24 7v5M12 17l5 2M36 17l-5 2" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M8 38c6-2 10 2 16 0s10 2 16 0" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    ),
  },
  Kottayam: {
    tagline: 'Letters, Lakes & Hills',
    accent: 'var(--teal)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M10 14c5-2 10 0 14 3 4-3 9-5 14-3v20c-5-2-10 0-14 3-4-3-9-5-14-3V14z" stroke="currentColor" strokeWidth="2.3" strokeLinejoin="round" />
        <path d="M24 17v20" stroke="currentColor" strokeWidth="2" />
      </svg>
    ),
  },
  Kozhikode: {
    tagline: 'Malabar Coast & Sails',
    accent: 'var(--magenta)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M24 10v20M24 10l12 16H24" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M11 31h26l-4 7H15l-4-7z" stroke="currentColor" strokeWidth="2.3" strokeLinejoin="round" />
      </svg>
    ),
  },
  Malappuram: {
    tagline: 'Teak Valleys & Rivers',
    accent: 'var(--plum)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M24 10l-9 13h6l-7 10h20l-7-10h6L24 10z" stroke="currentColor" strokeWidth="2.3" strokeLinejoin="round" />
        <path d="M24 33v6M16 39h16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    ),
  },
  Palakkad: {
    tagline: 'Granite Fort & Palms',
    accent: 'var(--teal)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M24 37V19M24 19c-5-6-12-5-14 0M24 19c5-6 12-5 14 0M24 19c-3-8-1-12 0-12M24 19c3-8 1-12 0-12" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
        <path d="M12 37h24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    ),
  },
  Pathanamthitta: {
    tagline: 'Sabari Hills & Mirrors',
    accent: 'var(--accent)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <circle cx="24" cy="21" r="9" stroke="currentColor" strokeWidth="2.3" />
        <path d="M24 30v9M19 39h10M19 18l4-3" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    ),
  },
  Thiruvananthapuram: {
    tagline: 'Capital & Gopuram',
    accent: 'var(--magenta)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M14 37l3-22h14l3 22H14z" stroke="currentColor" strokeWidth="2.3" strokeLinejoin="round" />
        <path d="M19 15l2-5h6l2 5M16 23h16M15 30h18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
  Thrissur: {
    tagline: 'Cultural Capital & Pooram',
    accent: 'var(--accent)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M10 25a14 14 0 0 1 28 0H10z" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M24 9v2M24 25v13M14 25v4M20 25v4M28 25v4M34 25v4" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      </svg>
    ),
  },
  Wayanad: {
    tagline: 'Peaks, Caves & Mist',
    accent: 'var(--teal)',
    svg: (
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M7 35L20 13l7 11 5-7 9 18H7z" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M12 20h8M29 14h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity=".7" />
      </svg>
    ),
  },
};

export function WelcomeModal({ districts, onBrowse, onSelectCity }) {
  const [step, setStep] = useState('welcome');
  const [filter, setFilter] = useState('');
  const [chosenCity, setChosenCity] = useState(null);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && step !== 'confirming') handleBrowse();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step]);

  const visibleDistricts = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return districts;
    return districts.filter((district) => {
      const meta = CITY_META[district];
      const extra = district === 'Ernakulam' ? 'kochi' : district === 'Thiruvananthapuram' ? 'trivandrum' : district === 'Kozhikode' ? 'calicut' : '';
      return `${district} ${meta?.tagline ?? ''} ${extra}`.toLowerCase().includes(q);
    });
  }, [districts, filter]);

  function handleBrowse() {
    if (exiting) return;
    setExiting(true);
    window.setTimeout(() => {
      onBrowse();
    }, 280);
  }

  function handlePickCity(district) {
    setChosenCity(district);
    setStep('confirming');
    window.setTimeout(() => {
      setExiting(true);
      window.setTimeout(() => {
        onSelectCity(district);
      }, 280);
    }, 950);
  }

  const chosenMeta = chosenCity ? CITY_META[chosenCity] : null;

  return (
    <div
      className={`welcome-backdrop ${exiting ? 'is-exiting' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to ShowScout"
    >
      <div className="welcome-ambient-orbit orbit-one" />
      <div className="welcome-ambient-orbit orbit-two" />

      <div className={`welcome-modal ${step === 'cities' ? 'is-wide' : ''}`}>
        {step !== 'confirming' && (
          <button type="button" className="welcome-close" onClick={handleBrowse} aria-label="Skip and browse ShowScout">
            <X size={18} />
          </button>
        )}

        {step === 'welcome' && (
          <div className="welcome-stage">
            <div className="welcome-brand-row">
              <Logo />
              <span className="welcome-pill"><Sparkles size={12} /> KERALA CINEMA RADAR</span>
            </div>
            <h1>Kerala&apos;s showtimes,<br /><em>in one place.</em></h1>
            <p className="welcome-lede">
              Compare live ticket prices, projection formats, and sound systems across all 14 districts before you book.
            </p>
            <div className="welcome-actions">
              <button type="button" className="welcome-btn-primary" onClick={() => setStep('cities')}>
                <MapPin size={17} /> Choose your city <ArrowRight size={16} />
              </button>
              <button type="button" className="welcome-btn-secondary" onClick={handleBrowse}>
                <Compass size={17} /> Just roam around
              </button>
            </div>
            <div className="welcome-foot-note">14 Kerala districts · IMAX, 4DX, Dolby Atmos &amp; Laser specs</div>
          </div>
        )}

        {step === 'cities' && (
          <div className="welcome-cities-stage">
            <div className="welcome-cities-head">
              <button type="button" className="welcome-back" onClick={() => setStep('welcome')}>
                <ArrowLeft size={15} /> Back
              </button>
              <div>
                <span className="welcome-eyebrow">SELECT YOUR DISTRICT</span>
                <h2>Where are you watching?</h2>
              </div>
              <label className="welcome-city-search">
                <Search size={15} />
                <input
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Search district..."
                  aria-label="Filter Kerala districts"
                  autoFocus
                />
              </label>
            </div>

            <div className="welcome-city-grid">
              {visibleDistricts.map((district, index) => {
                const meta = CITY_META[district] ?? { tagline: 'Kerala District', accent: 'var(--teal)', svg: <MapPin size={22} /> };
                return (
                  <button
                    type="button"
                    key={district}
                    className="welcome-city-card"
                    style={{ '--city-accent': meta.accent, '--stagger': `${Math.min(index, 13) * 28}ms` }}
                    onClick={() => handlePickCity(district)}
                  >
                    <span className="welcome-city-emblem">{meta.svg}</span>
                    <span className="welcome-city-text">
                      <b>{district}</b>
                      <small>{meta.tagline}</small>
                    </span>
                    <ArrowRight size={14} className="welcome-city-arrow" />
                  </button>
                );
              })}
              {!visibleDistricts.length && (
                <p className="welcome-city-empty">No matching district. Try Ernakulam, Thrissur, or Kozhikode.</p>
              )}
            </div>
          </div>
        )}

        {step === 'confirming' && chosenCity && (
          <div className="welcome-confirm-stage" style={{ '--city-accent': chosenMeta?.accent ?? 'var(--accent)' }}>
            <div className="welcome-pulse-ring ring-a" />
            <div className="welcome-pulse-ring ring-b" />
            <div className="welcome-confirm-emblem">
              {chosenMeta?.svg}
              <span className="welcome-confirm-check"><Check size={14} /></span>
            </div>
            <span className="welcome-eyebrow">DESTINATION LOCKED</span>
            <h2>Welcome to <em>{chosenCity}</em></h2>
            <p>Loading theatres, screen formats &amp; live showtimes…</p>
            <div className="welcome-progress-track"><span className="welcome-progress-bar" /></div>
          </div>
        )}
      </div>
    </div>
  );
}
