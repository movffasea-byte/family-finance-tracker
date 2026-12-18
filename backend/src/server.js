import 'dotenv/config';
import { buildApp } from './app.js';
import { startBillAlerts } from './lib/billAlerts.js';

const app = buildApp();

try {
  await app.listen({ port: Number(process.env.PORT) || 3000, host: '0.0.0.0' });
  startBillAlerts(app.log);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
