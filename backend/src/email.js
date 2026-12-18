// Sends mail through Resend's HTTP API (no extra package needed).
async function send({ to, subject, text, html, link, label }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV === 'production') throw new Error('RESEND_API_KEY is not set');
    console.log(`[dev] ${label} link for ${to}: ${link}`);
    return;
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || 'Family Finance <onboarding@resend.dev>',
      to: [to],
      subject,
      text,
      html,
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Resend responded with status ${res.status}: ${detail.slice(0, 300)}`);
  }
}

export const sendResetEmail = (to, link) =>
  send({
    to,
    link,
    label: 'password reset',
    subject: 'Reset your Family Finance password',
    text: `Use this link to choose a new password. It works once and expires in 30 minutes:\n\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
    html: `<p>Use this link to choose a new password. It works once and expires in 30 minutes.</p><p><a href="${link}">Choose a new password</a></p><p>If you didn't ask for this, you can ignore this email.</p>`,
  });

export const sendVerificationEmail = (to, link) =>
  send({
    to,
    link,
    label: 'email verification',
    subject: 'Confirm your Family Finance email',
    text: `Use this link to confirm your email and start using Family Finance. It expires in 24 hours:\n\n${link}\n\nIf you didn't sign up, you can ignore this email.`,
    html: `<p>Use this link to confirm your email and start using Family Finance. It expires in 24 hours.</p><p><a href="${link}">Confirm my email</a></p><p>If you didn't sign up, you can ignore this email.</p>`,
  });
