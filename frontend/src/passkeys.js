import { api } from './api.js';

// Fingerprint or face unlock through the phone (WebAuthn). The password always still works.
const FLAG = 'fft-passkey';

export const passkeysSupported = () =>
  typeof window !== 'undefined' && Boolean(window.PublicKeyCredential) && Boolean(navigator.credentials);

export const hasPasskeyHere = () => {
  try { return localStorage.getItem(FLAG) === '1'; } catch { return false; }
};
const setPasskeyHere = (on) => {
  try { on ? localStorage.setItem(FLAG, '1') : localStorage.removeItem(FLAG); } catch { /* ignore */ }
};
export const forgetPasskeyHere = () => setPasskeyHere(false);

const toBuf = (s) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, (c) => c.charCodeAt(0)).buffer;
};
const toB64 = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const friendly = (err) => {
  if (err?.name === 'NotAllowedError') return new Error('Cancelled. Nothing was changed.');
  if (err?.name === 'InvalidStateError') return new Error('This phone is already saved.');
  return err;
};

// Turns on fingerprint or face unlock for this phone. Returns when saved.
export async function registerPasskey(name) {
  try {
    const o = await api('/auth/passkeys/register/options', { method: 'POST' });
    const cred = await navigator.credentials.create({
      publicKey: {
        ...o,
        challenge: toBuf(o.challenge),
        user: { ...o.user, id: toBuf(o.user.id) },
        excludeCredentials: (o.excludeCredentials ?? []).map((c) => ({ ...c, id: toBuf(c.id) })),
      },
    });
    const r = cred.response;
    await api('/auth/passkeys/register/verify', {
      method: 'POST',
      body: {
        name,
        response: {
          id: cred.id,
          rawId: toB64(cred.rawId),
          type: cred.type,
          clientExtensionResults: cred.getClientExtensionResults(),
          authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
          response: {
            clientDataJSON: toB64(r.clientDataJSON),
            attestationObject: toB64(r.attestationObject),
            transports: r.getTransports?.() ?? [],
          },
        },
      },
    });
    setPasskeyHere(true);
  } catch (err) {
    throw friendly(err);
  }
}

// Asks the phone for a fingerprint or face check and signs in. The caller reloads the session afterwards.
export async function loginWithPasskey() {
  try {
    const o = await api('/auth/passkeys/login/options', { method: 'POST' });
    const cred = await navigator.credentials.get({
      publicKey: { ...o, challenge: toBuf(o.challenge), allowCredentials: [] },
    });
    const r = cred.response;
    await api('/auth/passkeys/login/verify', {
      method: 'POST',
      body: {
        response: {
          id: cred.id,
          rawId: toB64(cred.rawId),
          type: cred.type,
          clientExtensionResults: cred.getClientExtensionResults(),
          authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
          response: {
            clientDataJSON: toB64(r.clientDataJSON),
            authenticatorData: toB64(r.authenticatorData),
            signature: toB64(r.signature),
            userHandle: r.userHandle ? toB64(r.userHandle) : undefined,
          },
        },
      },
    });
  } catch (err) {
    throw friendly(err);
  }
}
