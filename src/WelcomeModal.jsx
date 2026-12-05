import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Compass, MapPin, Moon, Search, Sparkles, Sun, X } from 'lucide-react';
import { Logo } from './Logo.jsx';
import { DISTRICT_ICONS } from './districtIcons.js';
import { setThemeMode, useTheme } from './theme.js';

const CITY_ACCENT = {
  Alappuzha: 'var(--teal)',
  Ernakulam: 'var(--accent)',
  Idukki: 'var(--teal)',
  Kannur: 'var(--magenta)',
  Kasaragod: 'var(--plum)',
  Kollam: 'var(--accent)',
  Kottayam: 'var(--teal)',
  Kozhikode: 'var(--magenta)',
  Malappuram: 'var(--plum)',
  Palakkad: 'var(--teal)',
  Pathanamthitta: 'var(--accent)',
  Thiruvananthapuram: 'var(--magenta)',
  Thrissur: 'var(--accent)',
  Wayanad: 'var(--teal)',
};

const CITY_ALIASES = {
  Ernakulam: 'kochi cochin',
  Kozhikode: 'calicut',
  Thiruvananthapuram: 'trivandrum',
  Alappuzha: 'alleppey',
  Kannur: 'cannanore',
  Palakkad: 'palghat',
  Kollam: 'quilon',
  Kottayam: 'kottyam',
};

const accentFor = (district) => CITY_ACCENT[district] ?? 'var(--accent)';

export function WelcomeModal({ districts, onBrowse, onSelectCity }) {
  const { resolved } = useTheme();
  const [step, setStep] = useState('welcome');
  const [filter, setFilter] = useState('');
  const [chosenCity, setChosenCity] = useState(null);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && !chosenCity) handleBrowse();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chosenCity]);

  const visibleDistricts = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return districts;
    return districts.filter((district) => `${district} ${CITY_ALIASES[district] ?? ''}`.toLowerCase().includes(q));
  }, [districts, filter]);

  function handleBrowse() {
    if (exiting) return;
    setExiting(true);
    window.setTimeout(() => {
      onBrowse();
    }, 280);
  }

  function handlePickCity(district) {
    if (chosenCity) return;
    setChosenCity(district);
    window.setTimeout(() => {
      setExiting(true);
      window.setTimeout(() => {
        onSelectCity(district);
      }, 280);
    }, 1080);
  }

  const chosenIcon = chosenCity ? DISTRICT_ICONS[chosenCity] : null;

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
        {!chosenCity && (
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
            <div className="welcome-theme-row" role="group" aria-label="Choose appearance theme">
              <span className="welcome-theme-label">Theme</span>
              <div className="welcome-theme-pills">
                <button
                  type="button"
                  className={resolved === 'dark' ? 'active' : ''}
                  aria-pressed={resolved === 'dark'}
                  onClick={() => setThemeMode('dark')}
                >
                  <Moon size={13} /> Dark
                </button>
                <button
                  type="button"
                  className={resolved === 'light' ? 'active' : ''}
                  aria-pressed={resolved === 'light'}
                  onClick={() => setThemeMode('light')}
                >
                  <Sun size={13} /> Light
                </button>
              </div>
            </div>
            <div className="welcome-foot-note">14 Kerala districts · IMAX, 4DX, Dolby Atmos &amp; Laser specs</div>
          </div>
        )}

        {step === 'cities' && (
          <div className={`welcome-cities-stage ${chosenCity ? 'is-locked' : ''}`}>
            <div className="welcome-cities-head">
              <button type="button" className="welcome-back" onClick={() => setStep('welcome')} disabled={Boolean(chosenCity)}>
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
                  disabled={Boolean(chosenCity)}
                />
              </label>
            </div>

            <div className="welcome-city-grid">
              {visibleDistricts.map((district, index) => {
                const icon = DISTRICT_ICONS[district];
                const isChosen = chosenCity === district;
                return (
                  <button
                    type="button"
                    key={district}
                    className={`welcome-city-card ${isChosen ? 'is-chosen' : ''}`}
                    style={{ '--city-accent': accentFor(district), '--stagger': `${Math.min(index, 13) * 26}ms` }}
                    onClick={() => handlePickCity(district)}
                    disabled={Boolean(chosenCity)}
                    aria-pressed={isChosen}
                  >
                    <span className="welcome-city-emblem" aria-hidden="true">
                      {icon
                        ? <span className="welcome-city-icon" dangerouslySetInnerHTML={{ __html: icon }} />
                        : <MapPin size={24} />}
                    </span>
                    <span className="welcome-city-text"><b>{district}</b></span>
                    <ArrowRight size={14} className="welcome-city-arrow" />
                  </button>
                );
              })}
              {!visibleDistricts.length && (
                <p className="welcome-city-empty">No matching district. Try Ernakulam, Thrissur, or Kozhikode.</p>
              )}
            </div>

            {chosenCity && (
              <div
                className="welcome-confirm-stage"
                style={{ '--city-accent': accentFor(chosenCity) }}
                role="status"
                aria-live="polite"
              >
                <div className="welcome-confirm-emblem-wrap">
                  <span className="welcome-pulse-ring ring-a" />
                  <span className="welcome-pulse-ring ring-b" />
                  <div className="welcome-confirm-emblem">
                    {chosenIcon
                      ? <span className="welcome-city-icon" dangerouslySetInnerHTML={{ __html: chosenIcon }} />
                      : <MapPin size={36} />}
                    <span className="welcome-confirm-check"><Check size={14} /></span>
                  </div>
                </div>
                <span className="welcome-eyebrow">DESTINATION LOCKED</span>
                <h2>Welcome to <em>{chosenCity}</em></h2>
                <p>Loading theatres, screen formats &amp; live showtimes…</p>
                <div className="welcome-progress-track"><span className="welcome-progress-bar" /></div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
