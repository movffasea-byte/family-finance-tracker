import { useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { api } from './api.js';
import { Loading, PullToRefresh } from './components.jsx';
import Icon from './icons.jsx';
import { useLoad } from './hooks.js';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import VerifyEmail, { VerifyPending } from './pages/VerifyEmail.jsx';
import Dashboard from './pages/Dashboard.jsx';
import SplitRules from './pages/SplitRules.jsx';
import Bills from './pages/Bills.jsx';
import Approvals from './pages/Approvals.jsx';
import Pockets from './pages/Pockets.jsx';
import PocketDetail from './pages/PocketDetail.jsx';
import Transactions from './pages/Transactions.jsx';
import Budgets from './pages/Budgets.jsx';
import Goals from './pages/Goals.jsx';
import Members from './pages/Members.jsx';
import Settings from './pages/Settings.jsx';
import Alerts from './pages/Alerts.jsx';
import More from './pages/More.jsx';

// Nav link to Approvals with a count of splits waiting. Refreshes when the page changes.
function ApprovalsLink({ householdId }) {
  const { pathname } = useLocation();
  const { data } = useLoad(
    () => (householdId ? api(`/households/${householdId}/allocations?status=proposed`) : Promise.resolve(null)),
    [householdId, pathname],
  );
  const n = data?.allocations.length ?? 0;
  return <NavLink to="/approvals"><Icon name="approvals" /><span>Approvals{n > 0 ? ` (${n})` : ''}</span></NavLink>;
}

// Bell in the top bar with the number of unread alerts. Refreshes when the page changes.
function AlertsLink() {
  const { pathname } = useLocation();
  const { data } = useLoad(() => api('/notifications').catch(() => null), [pathname]);
  const n = data?.unreadCount ?? 0;
  return (
    <NavLink to="/alerts" className="topbar-link bell" aria-label={n > 0 ? `Alerts, ${n} unread` : 'Alerts'}>
      <Icon name="bell" />{n > 0 && <span className="bell-count">{n > 99 ? '99+' : n}</span>}
    </NavLink>
  );
}

function Shell() {
  const { user, household, households, switchHousehold, loading, logout, refresh } = useAuth();
  const { pathname } = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.emailVerified) return <VerifyPending user={user} onRefresh={refresh} onLogout={logout} />;
  // First visit as admin: ask where the household lives before anything else.
  if (household?.role === 'admin' && !household.country && pathname !== '/settings') {
    return <Navigate to="/settings" replace />;
  }

  return (
    <div className="shell">
      <PullToRefresh />
      <nav className="nav" aria-label="Main">
        <p className="brand">Family Finance</p>
        <NavLink to="/" end><Icon name="home" /><span>Home</span></NavLink>
        <NavLink to="/pockets"><Icon name="pockets" /><span>Pockets</span></NavLink>
        <NavLink to="/transactions" className="nav-plus nav-mob" aria-label="Add a transaction"><Icon name="plus" /></NavLink>
        <NavLink to="/transactions" className="nav-desk"><Icon name="transactions" /><span>Transactions</span></NavLink>
        <ApprovalsLink householdId={household?.id} />
        <NavLink to="/budgets" className="nav-desk"><Icon name="budgets" /><span>Budgets</span></NavLink>
        <NavLink to="/goals" className="nav-desk"><Icon name="goals" /><span>Goals</span></NavLink>
        <NavLink to="/members" className="nav-desk"><Icon name="members" /><span>Members</span></NavLink>
        <NavLink to="/more" className="nav-mob"><Icon name="more" /><span>More</span></NavLink>
      </nav>
      <main className="main">
        <header className="topbar">
          <img className="topbar-logo" src="/logo.png" alt="Family Finance Tracker" width="52" height="57" />
          <div className="topbar-who">
            {households.length > 1 ? (
              <select className="household-switch" aria-label="Household" value={household?.id ?? ''}
                onChange={(e) => switchHousehold(e.target.value)}>
                {households.map((h) => (
                  <option key={h.id} value={h.id}>{h.name}</option>
                ))}
              </select>
            ) : (
              <p className="household">{household?.name ?? 'No household'}</p>
            )}
            <p className="who">{user.name}</p>
          </div>
          <div>
            <AlertsLink />
            <NavLink to="/settings" className="topbar-link">Settings</NavLink>
            <button type="button" className="btn-quiet" onClick={logout}>
              Log out
            </button>
          </div>
        </header>
        {household ? <Outlet /> : <p className="status">This account has no household yet.</p>}
      </main>
    </div>
  );
}

// Launch screen: the logo shows big, then flies into the top-bar logo (a shared element) as the screen fades.
function Splash() {
  const { loading } = useAuth();
  const [phase, setPhase] = useState(() =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'gone' : 'show');
  const startedAt = useRef(Date.now());
  const logo = useRef(null);
  const [fly, setFly] = useState(null);

  useEffect(() => {
    if (phase !== 'show' || loading) return undefined;
    const wait = Math.max(0, 900 - (Date.now() - startedAt.current));
    const t = setTimeout(() => {
      const target = document.querySelector('.topbar-logo')?.getBoundingClientRect();
      const from = logo.current?.getBoundingClientRect();
      if (target && from && target.width > 0) {
        setFly({
          x: target.left + target.width / 2 - (from.left + from.width / 2),
          y: target.top + target.height / 2 - (from.top + from.height / 2),
          scale: target.width / from.width,
        });
      }
      setPhase('leave');
    }, wait);
    return () => clearTimeout(t);
  }, [phase, loading]);

  useEffect(() => {
    if (phase !== 'leave') return undefined;
    const t = setTimeout(() => setPhase('gone'), 700);
    return () => clearTimeout(t);
  }, [phase]);

  if (phase === 'gone') return null;
  return (
    <div className={`splash${phase === 'leave' ? ' splash-leave' : ''}${phase === 'leave' && !fly ? ' splash-fade' : ''}`} aria-hidden="true">
      <img
        ref={logo}
        className="splash-logo"
        src="/logo.png"
        alt=""
        width="140"
        height="153"
        style={fly ? { transform: `translate(${fly.x}px, ${fly.y}px) scale(${fly.scale})` } : undefined}
      />
      <p className="splash-name">Family Finance</p>
    </div>
  );
}

export default function App() {
  return (
    <>
    <Splash />
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route element={<Shell />}>
        <Route index element={<Dashboard />} />
        <Route path="pockets" element={<Pockets />} />
        <Route path="split-rules" element={<SplitRules />} />
        <Route path="bills" element={<Bills />} />
        <Route path="approvals" element={<Approvals />} />
        <Route path="pockets/:id" element={<PocketDetail />} />
        <Route path="transactions" element={<Transactions />} />
        <Route path="budgets" element={<Budgets />} />
        <Route path="goals" element={<Goals />} />
        <Route path="members" element={<Members />} />
        <Route path="settings" element={<Settings />} />
        <Route path="alerts" element={<Alerts />} />
        <Route path="more" element={<More />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
