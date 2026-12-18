import { useEffect, useState } from 'react';

// Runs fn on mount and whenever deps change. reload() runs it again.
export function useLoad(fn, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    fn()
      .then((data) => live && setState({ data, error: null, loading: false }))
      .catch((e) => live && setState({ data: null, error: e.message, loading: false }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  // Pull-to-refresh asks every mounted page to reload its data.
  useEffect(() => {
    const again = () => setTick((t) => t + 1);
    window.addEventListener('app:refresh', again);
    return () => window.removeEventListener('app:refresh', again);
  }, []);

  return { ...state, reload: () => setTick((t) => t + 1) };
}

export function currentPeriod() {
  const d = new Date();
  return { month: d.getMonth() + 1, year: d.getFullYear() };
}
