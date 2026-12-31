import { useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { api } from './api.js';
import { Avatar, Confetti, Loading, PullToRefresh } from './components.jsx';
import { claimConfetti, newYearSeason } from './season.js';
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

const MONEY_PATHS = ['/pockets', '/transactions', '/approvals', '/budgets', '/goals', '/bills', '/split-rules'];
const HOUSEHOLD_PATHS = ['/members', '/settings'];
const groupFor = (pathname) =>
  MONEY_PATHS.some((p) => pathname.startsWith(p)) ? 'money' : HOUSEHOLD_PATHS.some((p) => pathname.startsWith(p)) ? 'household' : null;

// Splits waiting for approval. Refreshes when the page changes.
function useApprovalsCount(householdId) {
  const { pathname } = useLocation();
  const { data } = useLoad(
    () => (householdId ? api(`/households/${householdId}/allocations?status=proposed`) : Promise.resolve(null)),
    [householdId, pathname],
  );
  return data?.allocations.length ?? 0;
}

// Unread alerts. Refreshes when the page changes.
function useUnreadCount() {
  const { pathname } = useLocation();
  const { data } = useLoad(() => api('/notifications').catch(() => null), [pathname]);
  return data?.unreadCount ?? 0;
}

const Count = ({ n }) => (n > 0 ? <span className="nav-count">{n > 99 ? '99+' : n}</span> : null);

function MenuLink({ to, end, icon, label, count = 0, className = '' }) {
  return (
    <NavLink to={to} end={end} className={`nav-item ${className}`}>
      <Icon name={icon} />
      <span className="nav-label">{label}</span>
      <Count n={count} />
    </NavLink>
  );
}

// An accordion group: the title toggles its pages. A count on the title keeps a waiting item visible while closed.
function MenuGroup({ id, icon, title, open, onToggle, count = 0, children }) {
  return (
    <div className={`nav-group${open ? ' nav-group-open' : ''}`}>
      <button type="button" className="nav-item nav-group-title" aria-expanded={open} aria-controls={`nav-sub-${id}`} onClick={onToggle}>
        <Icon name={icon} />
        <span className="nav-label">{title}</span>
        {!open && <Count n={count} />}
        <svg className="nav-chevron" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
      </button>
      <div id={`nav-sub-${id}`} className="nav-sub" aria-hidden={!open}>
        <div className="nav-sub-inner">{children}</div>
      </div>
    </div>
  );
}

function Shell() {
  const { user, household, households, switchHousehold, loading, logout, refresh } = useAuth();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [group, setGroup] = useState(() => groupFor(pathname));
  const [celebrate] = useState(() => {
    const season = newYearSeason();
    return season.active && claimConfetti(season.year);
  });
  const menuRef = useRef(null);
  const approvals = useApprovalsCount(household?.id);
  const unread = useUnreadCount();

  // Going to a page closes the phone menu and opens the group that page belongs to.
  useEffect(() => {
    setMenuOpen(false);
    const g = groupFor(pathname);
    if (g) setGroup(g);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    menuRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.emailVerified) return <VerifyPending user={user} onRefresh={refresh} onLogout={logout} />;
  // First visit as admin: ask where the household lives before anything else.
  if (household?.role === 'admin' && !household.country && pathname !== '/settings') {
    return <Navigate to="/settings" replace />;
  }
  const toggle = (id) => setGroup((g) => (g === id ? null : id));

  return (
    <div className="shell">
      <PullToRefresh />
      {celebrate && <Confetti />}
      {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" />}
      <nav id="sidemenu" ref={menuRef} tabIndex={-1} className={`nav${menuOpen ? ' nav-open' : ''}`} aria-label="Main">
        <NavLink to="/profile" className="nav-me">
          <Avatar person={user} size={44} />
          <span className="nav-me-text">
            <span className="nav-me-name">{user.name}</span>
            <span className="nav-me-sub">{household?.name ?? 'No household'}</span>
          </span>
        </NavLink>
        <NavLink to="/transactions?add=1" className="nav-add"><Icon name="plus" /><span>Add a transaction</span></NavLink>
        <MenuLink to="/" end icon="home" label="Home" />
        <MenuGroup id="money" icon="pockets" title="Money" open={group === 'money'} onToggle={() => toggle('money')} count={approvals}>
          <MenuLink to="/pockets" icon="pockets" label="Pockets" />
          <MenuLink to="/transactions" icon="transactions" label="Transactions" />
          <MenuLink to="/approvals" icon="approvals" label="Approvals" count={approvals} />
          <MenuLink to="/budgets" icon="budgets" label="Budgets" />
          <MenuLink to="/goals" icon="goals" label="Goals" />
        </MenuGroup>
        <MenuGroup id="household" icon="members" title="Household" open={group === 'household'} onToggle={() => toggle('household')}>
          <MenuLink to="/members" icon="members" label="Members" />
          <MenuLink to="/settings" icon="settings" label="Settings" />
        </MenuGroup>
        <MenuLink to="/alerts" icon="bell" label="Alerts" count={unread} />
        <button type="button" className="nav-item nav-logout" onClick={logout}><Icon name="logout" /><span className="nav-label">Log out</span></button>
      </nav>
      <main className="main">
        <header className="topbar">
          <button type="button" className="menu-btn" aria-label="Open menu" aria-expanded={menuOpen} aria-controls="sidemenu" onClick={() => setMenuOpen(true)}>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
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
  const season = newYearSeason();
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
      {season.active && <p className="splash-ny">Happy New Year {season.year}</p>}
      {season.active && <span className="sparkle sparkle-a" />}
      {season.active && <span className="sparkle sparkle-b" />}
      {season.active && <span className="sparkle sparkle-c" />}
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
