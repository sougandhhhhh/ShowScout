import React, { useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { importOperatorCsv, operatorLogin, operatorSignup, submitClaim } from '../api.ts';

export default function PortalPage({ navigate, city, onOpenLocation, onOpenSearch, theme = 'light', mobileMenu, setMobileMenu, notify, toast, SiteHeader, SiteFooter }) {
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

