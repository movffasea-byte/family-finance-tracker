import { loginWithPasskey } from './passkeys.js';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { setCurrency } from './format.js';

const AuthContext = createContext(null);
const IDLE_MS = 10 * 60 * 1000;
const ACTIVE_KEY = 'lastActive';
const lastActive = () => {
  try {
    return Number(localStorage.getItem(ACTIVE_KEY)) || 0;
  } catch {
    return 0;
  }
};
const markActive = () => {
  try {
    localStorage.setItem(ACTIVE_KEY, String(Date.now()));
  } catch {
    /* storage unavailable */
  }
};
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ user: null, households: [], household: null, loading: true });
  const [idleOut, setIdleOut] = useState(false);
  const first = useRef(true);

  const pick = (households) => {
    let saved = null;
    try {
      saved = localStorage.getItem('householdId');
    } catch {
      /* storage unavailable */
    }
    return households.find((h) => h.id === saved) ?? households[0] ?? null;
  };

  const loadSession = async () => {
    // Opening the app after 10+ idle minutes asks for the password again.
    if (first.current) {
      first.current = false;
      const last = lastActive();
      if (last && Date.now() - last > IDLE_MS) {
        await api('/auth/logout', { method: 'POST' }).catch(() => {});
        setIdleOut(true);
        setState({ user: null, households: [], household: null, loading: false });
        return;
      }
    }
    try {
      const { user } = await api('/auth/me');
      // Unverified users cannot load households; the app shows the confirm-your-email screen instead.
      const { households } = user.emailVerified ? await api('/households') : { households: [] };
      setState({ user, households, household: pick(households), loading: false });
    } catch {
      setState({ user: null, households: [], household: null, loading: false });
    }
  };

  const switchHousehold = (id) => {
    try {
      localStorage.setItem('householdId', id);
    } catch {
      /* storage unavailable */
    }
    setState((s) => ({ ...s, household: s.households.find((h) => h.id === id) ?? s.household }));
  };

  useEffect(() => {
    loadSession();
  }, []);

  // Sign out after 10 minutes without a tap, key press or scroll (also checked when the app returns to the foreground).
  useEffect(() => {
    if (!state.user) return undefined;
    markActive();
    let lastMark = Date.now();
    const bump = () => {
      if (Date.now() - lastMark > 5000) {
        lastMark = Date.now();
        markActive();
      }
    };
    const check = () => {
      if (Date.now() - lastActive() > IDLE_MS) {
        api('/auth/logout', { method: 'POST' }).catch(() => {});
        setIdleOut(true);
        setState({ user: null, households: [], household: null, loading: false });
      }
    };
    const onVisible = () => document.visibilityState === 'visible' && check();
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(check, 15000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump));
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [state.user]);

  // Money formatting follows the active household. Set before children render so the first paint is right.
  setCurrency(state.household?.currency);

  const login = async (email, password) => {
    await api('/auth/login', { method: 'POST', body: { email, password } });
    setIdleOut(false);
    markActive();
    await loadSession();
  };

  const loginPasskey = async () => {
    await loginWithPasskey();
    setIdleOut(false);
    markActive();
    await loadSession();
  };

  const register = async (fields) => {
    await api('/auth/register', { method: 'POST', body: fields });
    await loadSession();
  };

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setIdleOut(false);
    setState({ user: null, households: [], household: null, loading: false });
  };

  return (
    <AuthContext.Provider value={{ ...state, idleOut, login, loginPasskey, register, logout, switchHousehold, refresh: loadSession }}>{children}</AuthContext.Provider>
  );
}
