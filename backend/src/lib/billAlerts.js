import { query } from '../db.js';
import { nextDueDate, daysBetween, lagosToday, isoDate } from './bills.js';
import { notifyHousehold } from './notify.js';

const ALERT_DAYS = 3;

// Alerts every member of a household about active bills due within ALERT_DAYS. Safe to run often:
// the dedupe key (bill + due date) means each person is told once per due date.
export async function runBillAlerts(log, now = new Date()) {
  const today = lagosToday(now);
  const { rows } = await query(
    `select b.id, b.household_id as "householdId", b.name, b.amount::float8 as amount, b.frequency,
            b.due_day as "dueDay", b.due_month as "dueMonth", h.currency
       from public.bills b join public.households h on h.id = b.household_id where b.active`,
  );
  for (const b of rows) {
    const due = nextDueDate(b, today);
    const days = daysBetween(today, due);
    if (days > ALERT_DAYS) continue;
    const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
    await notifyHousehold(
      b.householdId,
      {
        type: 'bill_due',
        title: `${b.name} is due ${when}`,
        body: `${b.currency} ${b.amount.toLocaleString('en-US', { maximumFractionDigits: 2 })} due ${isoDate(due)}.`,
        url: '/pockets',
        key: `bill:${b.id}:${isoDate(due)}`,
      },
      { log },
    );
  }
}

export function startBillAlerts(log) {
  const run = () => runBillAlerts(log).catch((err) => log.error(err, 'bill alerts failed'));
  run();
  return setInterval(run, 60 * 60 * 1000);
}
