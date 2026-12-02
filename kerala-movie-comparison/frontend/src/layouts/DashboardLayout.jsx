import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import {
  Building2,
  Cable,
  Clock3,
  Film,
  GitCompareArrows,
  History,
  IndianRupee,
  LayoutDashboard,
  Menu,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useMeta } from '../hooks/useMeta.js';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/theatres', label: 'Theatres', icon: Building2 },
  { to: '/movies', label: 'Movies', icon: Film },
  { to: '/showtimes', label: 'Showtimes', icon: Clock3 },
  { to: '/prices', label: 'Prices', icon: IndianRupee },
  { to: '/differences', label: 'Platform differences', icon: GitCompareArrows },
  { to: '/history', label: 'Collection history', icon: History },
  { to: '/sources', label: 'Sources & import', icon: Cable },
  { to: '/settings', label: 'Settings', icon: Settings },
];

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-9 items-center justify-center rounded-xl bg-brand/15 text-brand shadow-[inset_0_0_0_1px_rgba(45,212,191,0.3)]">
        <Film className="size-4.5" aria-hidden="true" />
      </div>
      <div className="leading-tight">
        <p className="text-sm font-semibold text-ink-text">Kerala Lens</p>
        <p className="text-[10.5px] tracking-wide text-muted uppercase">BMS vs District</p>
      </div>
    </div>
  );
}

function Navigation({ onNavigate }) {
  return (
    <nav className="flex flex-col gap-1" aria-label="Dashboard sections">
      {NAV_ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={({ isActive }) => `nav-link ${isActive ? 'nav-link-active' : ''}`}
        >
          <item.icon className="size-4" aria-hidden="true" />
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}

function GlobalSearch() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const [value, setValue] = useState(searchParams.get('search') || '');

  useEffect(() => {
    setValue(searchParams.get('search') || '');
  }, [searchParams, location.pathname]);

  const submit = (event) => {
    event.preventDefault();
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('page');
        if (value.trim()) next.set('search', value.trim());
        else next.delete('search');
        return next;
      },
      { replace: true },
    );
  };

  const supported = !['/settings', '/history', '/differences', '/sources'].includes(location.pathname);

  return (
    <form onSubmit={submit} className="relative w-full max-w-md" role="search">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-2" aria-hidden="true" />
      <input
        type="search"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={supported ? 'Search movie, theatre, city or district…' : 'Search applies on data pages'}
        className="input pl-9"
        aria-label="Global search"
      />
    </form>
  );
}

export default function DashboardLayout() {
  const { meta } = useMeta();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const dataMode = meta?.dataMode || 'demo';

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-panel/70 px-4 py-5 backdrop-blur lg:flex">
        <Brand />
        <div className="mt-7 flex-1 overflow-y-auto scrollbar-thin">
          <Navigation />
        </div>
        <div className="mt-4 rounded-xl border border-line bg-panel-2/60 p-3 text-[11px] leading-relaxed text-muted">
          <p className="flex items-center gap-1.5 font-semibold text-ink-text">
            <ShieldAlert className="size-3.5 text-amber-300" aria-hidden="true" />
            {dataMode === 'demo' ? 'DEMO DATA' : 'LIVE DATA'}
          </p>
          <p className="mt-1">
            {dataMode === 'demo'
              ? 'Fictional fixtures. No live BookMyShow or District listing is shown.'
              : 'District public listings are collected live. BookMyShow data arrives through the manual import.'}
          </p>
          {meta?.scheduler && (
            <p className="mt-2 border-t border-line-soft pt-2">
              Schedule every {meta.scheduler.intervalHours}h · {meta.scheduler.paused ? 'paused' : 'active'}
            </p>
          )}
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center gap-3 border-b border-line bg-ink/85 px-4 py-3 backdrop-blur lg:px-6">
          <button
            type="button"
            className="btn btn-ghost lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="size-4" />
          </button>
          <div className="mr-auto flex items-center gap-3 lg:hidden">
            <Brand />
          </div>
          <div className="order-last w-full sm:order-none sm:w-auto sm:flex-1">
            <GlobalSearch />
          </div>
          <Link to="/history" className="btn hidden sm:inline-flex">
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Collection log
          </Link>
          <span className={`badge ${dataMode === 'demo' ? 'badge-warning' : 'badge-success'}`}>
            {dataMode === 'demo' ? 'DEMO DATA' : 'LIVE'}
          </span>
        </header>

        <main className="flex-1 px-4 py-6 lg:px-6 lg:py-7">
          <Outlet />
        </main>

        <footer className="border-t border-line px-4 py-4 text-[11px] text-muted-2 lg:px-6">
          Kerala movie listing comparison · BookMyShow vs District · All times Asia/Kolkata. Prices are listed prices and may
          exclude convenience fees or taxes.
        </footer>
      </div>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/60"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative h-full w-72 max-w-[85%] border-r border-line bg-panel px-4 py-5">
            <div className="flex items-center justify-between">
              <Brand />
              <button type="button" className="btn btn-ghost" onClick={() => setMobileOpen(false)} aria-label="Close">
                <X className="size-4" />
              </button>
            </div>
            <div className="mt-6">
              <Navigation onNavigate={() => setMobileOpen(false)} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
