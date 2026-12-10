import * as Notifications from 'expo-notifications';
import { db } from '../pages/firebase';
import { FlowError, notifyUser } from './jobFlow';

/**
 * Salary for a hired full-time househelp (live-in / live-out), stored on the fulltimeRequest:
 *
 *   employment: { startDate, payDay, amount, helper, status:'active'|'ended' }
 *   salaryPayments: [{ receiptNo, period:'YYYY-MM', amount, status:'claimed'|'confirmed'|'disputed', ... }]
 *
 * Same two-sided rule as part-time jobs: the client says "I have paid", the househelp confirms.
 * A confirmed payment is the receipt.
 */

const requestRef = (id) => db.collection('fulltimeRequest').doc(id);

/** 'N50,000' -> 50000 */
export const parseSalary = (s) => Number(String(s || '').replace(/[^0-9.]/g, '')) || 0;

const pad = (n) => String(n).padStart(2, '0');
export const periodKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export const periodLabel = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
};
export const clampPayDay = (d) => Math.min(28, Math.max(1, Number(d) || 1));

/** The next `count` pay dates (9:00am), the first one strictly after `from`. */
export const upcomingPayDates = (payDay, from = new Date(), count = 6) => {
  const out = [];
  let y = from.getFullYear();
  let m = from.getMonth();
  while (out.length < count) {
    const d = new Date(y, m, clampPayDay(payDay), 9, 0, 0);
    if (d > from) out.push(d);
    m += 1;
    if (m > 11) { m = 0; y += 1; }
  }
  return out;
};

/** Next unpaid pay date for display. */
export const nextDue = (emp, payments = []) => {
  if (!emp || emp.status !== 'active') return null;
  const paid = new Set(payments.filter((p) => p.status !== 'disputed').map((p) => p.period));
  const start = new Date(emp.startDate);
  // Pay dates from the start date on; the first unpaid one is "due" (it may already be overdue).
  let y = start.getFullYear();
  let m = start.getMonth();
  for (let i = 0; i < 600; i += 1) {
    const d = new Date(y, m, clampPayDay(emp.payDay), 9, 0, 0);
    if (d > start && !paid.has(periodKey(d))) return d;
    m += 1;
    if (m > 11) { m = 0; y += 1; }
  }
  return null;
};

const nextReceiptNo = (requestId, period) => `HH-${requestId.slice(0, 5).toUpperCase()}-${period.replace('-', '')}`;

// ---------------------------------------------------------------- reminders (this device)

const idFor = (role, requestId, period, kind) => `salary-${role}-${requestId}-${period}-${kind}`;

export const cancelSalaryReminders = async (requestId) => {
  try {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      all
        .filter((n) => String(n.identifier).includes(`-${requestId}-`) && String(n.identifier).startsWith('salary-'))
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier))
    );
  } catch (e) {}
};

/**
 * Schedules a reminder the day before and on every upcoming pay day (next 6 months, skipping
 * months already paid). Safe to call often: it replaces this request's reminders each time,
 * so the window keeps rolling forward whenever the screen is opened.
 */
export const scheduleSalaryReminders = async (role, request) => {
  const emp = request?.employment;
  try {
    await cancelSalaryReminders(request.id);
    if (!emp || emp.status !== 'active') return;
    const perm = await Notifications.getPermissionsAsync();
    if (perm.status !== 'granted') return;
    const paid = new Set((request.salaryPayments || []).filter((p) => p.status !== 'disputed').map((p) => p.period));
    const amount = `₦${Number(emp.amount).toLocaleString()}`;
    const who = role === 'client' ? emp.helper?.firstname || 'your househelp' : request.clientData?.firstname || 'your employer';
    const type = Notifications.SchedulableTriggerInputTypes?.DATE;
    for (const due of upcomingPayDates(emp.payDay)) {
      const period = periodKey(due);
      if (paid.has(period)) continue;
      const eve = new Date(due.getTime() - 24 * 60 * 60 * 1000);
      const items = [
        { kind: 'eve', date: eve, title: 'Salary due tomorrow', body: role === 'client' ? `${amount} is due to ${who} tomorrow.` : `${amount} from ${who} is due tomorrow.` },
        { kind: 'day', date: due, title: 'Salary day', body: role === 'client' ? `Pay ${who} ${amount} today, then record it in the app for a receipt.` : `${who} should pay your ${amount} salary today. Confirm it in the app once received.` },
      ];
      for (const it of items) {
        if (it.date <= new Date()) continue;
        await Notifications.scheduleNotificationAsync({
          identifier: idFor(role, request.id, period, it.kind),
          content: { title: it.title, body: it.body, data: { screen: role === 'client' ? 'cmyfulltime' : 'hfulltime' } },
          trigger: type ? { type, date: it.date } : it.date,
        });
      }
    }
  } catch (e) {
    console.log('Salary reminders not scheduled:', e?.message);
  }
};

// ---------------------------------------------------------------- employment + payments

/** Client hires an applicant. Starts employment and notifies the househelp. */
export const hireApplicant = async (requestId, helper, payDay) => {
  const { request } = await db.runTransaction(async (tx) => {
    const snap = await tx.get(requestRef(requestId));
    if (!snap.exists) throw new FlowError('gone', 'This request no longer exists.');
    const r = snap.data();
    if (r.status === 'hired' || r.status === 'closed') throw new FlowError('state', 'This request is already closed.');
    if (r.requestFee?.status !== 'confirmed') throw new FlowError('fee', 'Hiring opens once the request fee is confirmed.');
    if (!(r.acceptedHelpers || []).some((h) => h?.id === helper.id)) throw new FlowError('gone', 'This househelp withdrew.');
    const { password, ...safeHelper } = helper;
    const employment = {
      startDate: Date.now(),
      payDay: clampPayDay(payDay),
      amount: parseSalary(r.salary),
      helper: safeHelper,
      status: 'active',
    };
    tx.update(requestRef(requestId), { status: 'hired', hiredHelper: safeHelper, hiredAt: Date.now(), employment, salaryPayments: [] });
    return { request: { id: requestId, ...r, status: 'hired', employment, salaryPayments: [] } };
  });
  notifyUser(
    helper,
    'You are hired!',
    `${request.clientData?.firstname || 'A client'} hired you. Salary is paid on day ${request.employment.payDay} of each month.`,
    requestId,
    'hfulltime'
  );
  await scheduleSalaryReminders('client', request);
  return request;
};

const mutate = (requestId, fn) =>
  db.runTransaction(async (tx) => {
    const snap = await tx.get(requestRef(requestId));
    if (!snap.exists) throw new FlowError('gone', 'This request no longer exists.');
    const r = { id: snap.id, ...snap.data() };
    if (!r.employment || r.employment.status !== 'active') throw new FlowError('state', 'This employment is not active.');
    const patch = fn(r);
    tx.update(requestRef(requestId), patch);
    return { ...r, ...patch };
  });

/** Client: "I have paid this month's salary". */
export const claimSalary = async (requestId, period, reference) => {
  const r = await mutate(requestId, (req) => {
    const list = req.salaryPayments || [];
    if (list.some((p) => p.period === period && p.status !== 'disputed')) {
      throw new FlowError('dup', 'Salary for this month is already recorded.');
    }
    const entry = {
      receiptNo: nextReceiptNo(requestId, period),
      period,
      amount: req.employment.amount,
      status: 'claimed',
      method: 'transfer',
      reference: reference || '',
      claimedAt: Date.now(),
      clientName: [req.clientData?.firstname, req.clientData?.lastname].filter(Boolean).join(' '),
      househelpName: [req.employment.helper?.firstname, req.employment.helper?.lastname].filter(Boolean).join(' '),
    };
    return { salaryPayments: [...list.filter((p) => p.period !== period), entry] };
  });
  notifyUser(
    r.employment.helper,
    'Salary payment sent',
    `${r.clientData?.firstname || 'Your employer'} says they paid ₦${Number(r.employment.amount).toLocaleString()} for ${periodLabel(period)}. Please confirm you received it.`,
    requestId,
    'hfulltime'
  );
  await scheduleSalaryReminders('client', r);
};

const decide = async (requestId, period, confirmed, note) => {
  const r = await mutate(requestId, (req) => {
    const list = req.salaryPayments || [];
    const p = list.find((x) => x.period === period);
    if (!p || p.status !== 'claimed') throw new FlowError('state', 'This payment is not waiting for confirmation.');
    const next = confirmed
      ? { ...p, status: 'confirmed', confirmedAt: Date.now() }
      : { ...p, status: 'disputed', disputeNote: note || 'Not received', disputedAt: Date.now() };
    return { salaryPayments: list.map((x) => (x.period === period ? next : x)) };
  });
  notifyUser(
    r.clientData,
    confirmed ? 'Salary receipt ready' : 'Salary not received',
    confirmed
      ? `${r.employment.helper?.firstname || 'Your househelp'} confirmed your ${periodLabel(period)} salary. Your receipt is in Salary history.`
      : `${r.employment.helper?.firstname || 'Your househelp'} says the ${periodLabel(period)} salary did not arrive. Please check and pay again.`,
    requestId,
    'csalaryhistory'
  );
  await scheduleSalaryReminders('househelp', r);
};

/** Househelp: confirm the money arrived (this makes the receipt official). */
export const confirmSalary = (requestId, period) => decide(requestId, period, true);
export const disputeSalary = (requestId, period, note) => decide(requestId, period, false, note);

/** Client ends the employment. History and receipts are kept. */
export const endEmployment = async (requestId) => {
  await mutate(requestId, (req) => ({ employment: { ...req.employment, status: 'ended', endedAt: Date.now() } }));
  await cancelSalaryReminders(requestId);
};
