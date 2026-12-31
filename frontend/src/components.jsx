import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { monthName } from './format.js';

// Password input with a Show/Hide toggle.
export function PasswordField({ label, value, onChange, autoComplete, minLength, hint }) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <span className="pw">
        <input id={id} type={show ? 'text' : 'password'} autoComplete={autoComplete} required
          minLength={minLength} value={value} onChange={onChange} />
        <button type="button" className="btn-quiet pw-toggle" aria-pressed={show}
          aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow((s) => !s)}>
          {show ? 'Hide' : 'Show'}
        </button>
      </span>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

// Skeleton rows stand in for the content while it loads. The label is for screen readers.
export const Loading = ({ label = 'Loading…' }) => (
  <div className="skeleton" role="status" aria-busy="true">
    <span className="sr-only">{label}</span>
    {[72, 100, 86, 64].map((w, i) => (
      <div key={i} className="skeleton-row" aria-hidden="true">
        <span className="skeleton-bar" style={{ width: `${w}%` }} />
        <span className="skeleton-bar skeleton-short" />
      </div>
    ))}
  </div>
);

export const ErrorNote = ({ message, onRetry }) => (
  <div className="status error" role="alert">
    <p>{message}</p>
    {onRetry && (
      <button type="button" className="btn-quiet" onClick={onRetry}>
        Try again
      </button>
    )}
  </div>
);

export const Empty = ({ children }) => <p className="status empty">{children}</p>;

export function MonthNav({ period, onChange }) {
  const shift = (delta) => {
    const d = new Date(period.year, period.month - 1 + delta, 1);
    onChange({ month: d.getMonth() + 1, year: d.getFullYear() });
  };
  return (
    <div className="month-nav">
      <button type="button" className="btn-quiet" onClick={() => shift(-1)} aria-label="Previous month">
        ‹
      </button>
      <span aria-live="polite">{monthName(period.month, period.year)}</span>
      <button type="button" className="btn-quiet" onClick={() => shift(1)} aria-label="Next month">
        ›
      </button>
    </div>
  );
}

// Pull down from the top of the page to refresh the data on screen (every useLoad reloads).
export function PullToRefresh() {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const start = useRef(null);
  const pullRef = useRef(0);
  const THRESHOLD = 80;

  useEffect(() => {
    const onStart = (e) => {
      start.current = window.scrollY <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
    };
    const onMove = (e) => {
      if (start.current === null) return;
      const dy = e.touches[0].clientY - start.current;
      if (dy <= 0 || window.scrollY > 0) {
        pullRef.current = 0;
        setPull(0);
        return;
      }
      pullRef.current = Math.min(dy * 0.5, THRESHOLD + 20);
      setPull(pullRef.current);
    };
    const onEnd = () => {
      const done = pullRef.current >= THRESHOLD;
      start.current = null;
      pullRef.current = 0;
      setPull(0);
      if (done) {
        window.dispatchEvent(new Event('app:refresh'));
        setBusy(true);
        setTimeout(() => setBusy(false), 1100);
      }
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  if (!pull && !busy) return null;
  const ready = pull >= THRESHOLD;
  const label = busy ? 'Refreshing' : ready ? 'Release to refresh' : 'Pull to refresh';
  return (
    <div
      className={`ptr${busy ? ' ptr-launch' : ready ? ' ptr-ready' : ''}`}
      style={busy ? undefined : { transform: `translate(-50%, ${pull - 44}px)` }}
      role="status"
      aria-label={label}
    >
      <svg className="rocket" viewBox="0 0 24 32" width="30" height="40" aria-hidden="true">
        <path className="rocket-flame" d="M12 24c-2.2 2-2.6 4.6-2 7 .8-1 1.4-1.2 2-3 .6 1.8 1.2 2 2 3 .6-2.4.2-5-2-7z" />
        <path d="M12 1c3.4 2.8 5 6.6 5 11v8H7v-8c0-4.4 1.6-8.2 5-11z" fill="#fff" stroke="#0b5a54" strokeWidth="1.4" />
        <circle cx="12" cy="11" r="2.4" fill="#1d6fd6" stroke="#0b5a54" strokeWidth="1.2" />
        <path d="M7 15l-3.5 4.5V23L7 20.5zM17 15l3.5 4.5V23L17 20.5z" fill="#6d3fc0" />
      </svg>
      <span className="ptr-text">{label}</span>
    </div>
  );
}

// Profile photo, or the person's initial when they have none.
export function Avatar({ person, size = 40, className = '' }) {
  const style = { width: size, height: size, fontSize: size * 0.4 };
  return person?.avatar ? (
    <img className={`avatar avatar-img ${className}`} style={style} src={person.avatar} alt="" />
  ) : (
    <span className={`avatar ${className}`} style={style} aria-hidden="true">{(person?.name ?? '?').charAt(0).toUpperCase()}</span>
  );
}

const CONFETTI_COLORS = ['#e8b730', '#14b8a6', '#a78bfa', '#38bdf8', '#8cd13c'];

// A short burst of confetti, played once. It starts after the launch screen and removes itself.
export function Confetti() {
  const [show, setShow] = useState(true);
  const pieces = useMemo(
    () => Array.from({ length: 44 }, (_, i) => ({
      left: Math.random() * 100,
      delay: 1.5 + Math.random() * 0.9,
      dur: 2.4 + Math.random() * 1.6,
      size: 6 + Math.random() * 7,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      spin: 360 + Math.random() * 540,
    })),
    [],
  );
  useEffect(() => {
    const t = setTimeout(() => setShow(false), 6500);
    return () => clearTimeout(t);
  }, []);
  if (!show) return null;
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((p, i) => (
        <span key={i} style={{ left: `${p.left}%`, width: p.size, height: p.size * 1.6, background: p.color, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`, '--spin': `${p.spin}deg` }} />
      ))}
    </div>
  );
}
