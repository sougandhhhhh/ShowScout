import { Navigate, Route, Routes } from 'react-router-dom';
import DashboardLayout from './layouts/DashboardLayout.jsx';
import Overview from './pages/Overview.jsx';
import Theatres from './pages/Theatres.jsx';
import Movies from './pages/Movies.jsx';
import Showtimes from './pages/Showtimes.jsx';
import Prices from './pages/Prices.jsx';
import Differences from './pages/Differences.jsx';
import History from './pages/History.jsx';
import Sources from './pages/Sources.jsx';
import Settings from './pages/Settings.jsx';

export default function App() {
  return (
    <Routes>
      <Route element={<DashboardLayout />}>
        <Route index element={<Overview />} />
        <Route path="theatres" element={<Theatres />} />
        <Route path="movies" element={<Movies />} />
        <Route path="showtimes" element={<Showtimes />} />
        <Route path="prices" element={<Prices />} />
        <Route path="differences" element={<Differences />} />
        <Route path="history" element={<History />} />
        <Route path="sources" element={<Sources />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
