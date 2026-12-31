import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Avatar } from '../components.jsx';

// Crops the picture to a centred square and shrinks it, so a big camera photo uploads as a few tens of KB.
async function toSquareJpeg(file, size = 256) {
  // Read as a data URL (the page's security policy allows data: images but not blob: ones).
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read that picture. Try a JPEG or PNG photo.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not read that picture. Try a JPEG or PNG photo.'));
    el.src = dataUrl;
  });
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', 0.82);
}

export default function Profile() {
  const { user, refresh, logout } = useAuth();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      await api('/auth/avatar', { method: 'PUT', body: { image: await toSquareJpeg(file) } });
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await api('/auth/avatar', { method: 'DELETE' });
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1>Profile</h1>
      <section className="profile">
        <Avatar person={user} size={112} className="avatar-xl" />
        <p className="profile-name">{user.name}</p>
        <p className="sub">{user.email}</p>
        <input ref={input} type="file" accept="image/*" hidden onChange={pick} />
        <div className="budget-form">
          <button type="button" className="btn-small" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? 'Saving…' : user.avatar ? 'Change photo' : 'Add a photo'}
          </button>
          {user.avatar && <button type="button" className="btn-quiet" disabled={busy} onClick={remove}>Remove</button>}
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
      </section>
      <ul className="rows">
        <li className="row"><Link to="/settings">Settings</Link></li>
        <li className="row"><Link to="/alerts">Alerts</Link></li>
      </ul>
      <button type="button" className="btn-quiet" onClick={logout}>Log out</button>
    </>
  );
}
