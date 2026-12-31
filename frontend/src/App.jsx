import { useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { api } from './api.js';
import { Avatar, Loading, PullToRefresh } from './components.jsx';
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
import Profile from './pages/Profile.jsx';

// One icon in the side rail. The label shows as a tooltip and is read out by screen readers.
function RailLink({ to, end, icon, label, count = 0, className }) {
  return (
    <NavLink to={to} end={end} className={className} title={label} aria-label={count > 0 ? `${label}, ${count} waiting` : label}>
      <Icon name={icon} />
      {count > 0 && <span className="bell-count">{count > 99 ? '99+' : count}</span>}
    </NavLink>
  );
}

// The person's own photo (or initial) as the profile link.
function ProfileLink({ user }) {
  return (
    <NavLink to="/profile" className="rail-profile" title="Profile" aria-label="Profile">
      <Avatar person={user} size={32} />
    </NavLink>
  );
}

// Approvals icon with a count of splits waiting. Refreshes when the page changes.
function ApprovalsLink({ householdId }) {
  const { pathname } = useLocation();
  const { data } = useLoad(
    () => (householdId ? api(`/households/${householdId}/allocations?status=proposed`) : Promise.resolve(null)),
    [householdId, pathname],
  );
  return <RailLink to="/approvals" icon="approvals" label="Approvals" count={data?.allocations.length ?? 0} />;
}

// Bell in the side rail with the number of unread alerts. Refreshes when the page changes.
function AlertsLink() {
  const { pathname } = useLocation();
  const { data } = useLoad(() => api('/notifications').catch(() => null), [pathname]);
  return <RailLink to="/alerts" icon="bell" label="Alerts" count={data?.unreadCount ?? 0} />;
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
        <RailLink to="/transactions" icon="plus" label="Add a transaction" className="rail-add" />
        <div className="rail-group">
          <RailLink to="/" end icon="home" label="Home" />
          <RailLink to="/pockets" icon="pockets" label="Pockets" />
          <RailLink to="/transactions" icon="transactions" label="Transactions" />
          <ApprovalsLink householdId={household?.id} />
          <RailLink to="/budgets" icon="budgets" label="Budgets" />
          <RailLink to="/goals" icon="goals" label="Goals" />
          <RailLink to="/members" icon="members" label="Members" />
        </div>
        <div className="rail-group rail-end">
          <AlertsLink />
          <ProfileLink user={user} />
          <RailLink to="/settings" icon="settings" label="Settings" />
          <button type="button" className="rail-btn" onClick={logout} title="Log out" aria-label="Log out"><Icon name="logout" /></button>
        </div>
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
        <Route path="profile" element={<Profile />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
