import { useEffect, useId, useRef, useState } from 'react';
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
        setTimeout(() => setBusy(false), 800);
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
  return (
    <div className="ptr" style={{ transform: `translate(-50%, ${busy ? 12 : pull - 36}px)` }} role="status">
      {busy ? 'Refreshing…' : ready ? 'Release to refresh' : 'Pull to refresh'}
    </div>
  );
}
