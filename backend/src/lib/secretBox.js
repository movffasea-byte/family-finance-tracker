import crypto from 'node:crypto';

// AES-256-GCM for bank tokens. The key is BANK_TOKEN_KEY: 64 hex characters (32 bytes), set only on the server.
function key() {
  const hex = process.env.BANK_TOKEN_KEY ?? '';
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('BANK_TOKEN_KEY must be 64 hex characters');
  return Buffer.from(hex, 'hex');
}

export const secretBoxReady = () => /^[0-9a-f]{64}$/i.test(process.env.BANK_TOKEN_KEY ?? '');

export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}

export function decrypt(blob) {
  const [iv, tag, data] = blob.split('.').map((s) => Buffer.from(s, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}
