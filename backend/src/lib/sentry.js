import * as Sentry from '@sentry/node';

// Error tracking, only when SENTRY_DSN is set. No tracing, no request bodies, no cookies, no user details.
let on = false;
export function initSentry() {
  if (!process.env.SENTRY_DSN || on) return;
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request) {
        delete event.request.cookies;
        delete event.request.data;
        delete event.request.headers;
      }
      return event;
    },
  });
  on = true;
}

export const reportError = (err) => {
  if (on) Sentry.captureException(err);
};
