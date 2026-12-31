import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useLoad } from '../hooks.js';
import { Empty, ErrorNote, Loading } from '../components.jsx';

const toKey = (base64) => {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

// Turns phone (web push) alerts on or off for this device.
export function PushToggle() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supported) return;
    navigator.serviceWorker.getRegistration('/sw.js').then(async (reg) => {
      setOn(Boolean(reg && (await reg.pushManager.getSubscription())));
    });
  }, [supported]);

  if (!supported) {
    return <p className="status">Phone alerts need a browser that supports web push. On iPhone, add the app to your Home Screen first.</p>;
  }

  const toggle = async () => {
    setBusy(true);
    setError('');
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      if (on) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await api('/notifications/push-subscription', { method: 'DELETE', body: { endpoint: sub.endpoint } });
          await sub.unsubscribe();
        }
        setOn(false);
      } else {
        const { publicKey } = await api('/notifications/push-key');
        if (!publicKey) throw new Error('Phone alerts are not set up on the server yet.');
        if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked for this site in your browser settings.');
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) });
        await api('/notifications/push-subscription', { method: 'POST', body: sub.toJSON() });
        setOn(true);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <h2>Phone alerts</h2>
      <p>{on ? 'This device gets alerts even when the app is closed.' : 'Get alerts on this device even when the app is closed.'}</p>
      {error && <p className="field-error" role="alert">{error}</p>}
      <button type="button" className="btn" onClick={toggle} disabled={busy}>
        {busy ? 'Working…' : on ? 'Turn off phone alerts' : 'Turn on phone alerts'}
      </button>
    </section>
  );
}

const when = (iso) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function Alerts() {
  const { data, error, loading, reload } = useLoad(() => api('/notifications'), []);
  const navigate = useNavigate();

  const open = async (n) => {
    if (!n.read) await api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
    navigate(n.url);
  };
  const readAll = async () => {
    await api('/notifications/read-all', { method: 'POST' }).catch(() => {});
    reload();
  };

  return (
    <>
      <h1>Alerts</h1>
      {loading && !data && <Loading />}
      {error && <ErrorNote message={error} onRetry={reload} />}
      {data && data.notifications.length === 0 && <Empty>No alerts yet.</Empty>}
      {data && data.notifications.length > 0 && (
        <>
          <button type="button" className="btn-quiet" onClick={readAll} disabled={data.unreadCount === 0}>Mark all as read</button>
          <ul className="rows">
            {data.notifications.map((n) => (
              <li key={n.id} className="row">
                <button type="button" className="alert-item" onClick={() => open(n)}>
                  <span className="row-main"><span className={n.read ? '' : 'alert-unread'}>{n.title}</span><span className="sub">{when(n.createdAt)}</span></span>
                  <span className="sub">{n.body}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <PushToggle />
    </>
  );
}
