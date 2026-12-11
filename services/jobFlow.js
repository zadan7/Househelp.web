import { firestore } from '../pages/firebase';
import { db } from '../pages/firebase';
import { authFetch } from './authFetch';

/**
 * The job lifecycle, enforced in ONE place so the client and the househelp can never
 * move a job to a state the other side has not reached.
 *
 *   pending ──accept──> accepted ──client confirms──> confirmed ──client starts──> in-progress ──pay──> completed
 *      └────────────── cancel (client) ───────────────┘            └─ restart (either side) -> back to accepted/pending
 *
 * Every change runs in a Firestore transaction that re-checks the live status first, so two
 * people acting at the same moment cannot both win, and old screens cannot overwrite newer state.
 */

const NOTIFY_URL = 'https://househelp-app-h28t.vercel.app/sendNotificationToUser';
const MIN = 60 * 1000;

// When one side has gone quiet, the other side is allowed to restart the job.
export const LIMITS = {
  PENDING_NO_RESPONSE: 30 * MIN, // nobody accepted: offer to re-alert / widen the search
  AWAIT_CONFIRM: 20 * MIN, // househelp accepted, client has not chosen: offer to withdraw
  NO_SHOW: 45 * MIN, // client confirmed a househelp who has not shown up: offer to pick another
};

export class FlowError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const ref = (id) => db.collection('partimeRequest').doc(id);
const norm = (j) => ({ ...j, status: j.status || 'pending' });

const run = (jobId, fn) =>
  db.runTransaction(async (tx) => {
    const snap = await tx.get(ref(jobId));
    if (!snap.exists) throw new FlowError('gone', 'This request no longer exists.');
    const job = norm({ id: snap.id, ...snap.data() });
    const { patch, result } = fn(job);
    tx.update(ref(jobId), patch);
    return { job, result };
  });

// Permanent, append-only record of every payment step (shown on the admin page).
const logEntry = (job, event, by, extra = {}) => ({
  paymentLog: [...(job.paymentLog || []), { event, by, at: Date.now(), ...extra }],
});

const stateMessage = (job) => {
  switch (job.status) {
    case 'cancelled': return 'The client cancelled this request.';
    case 'completed': return 'This job has already been completed.';
    case 'in-progress': return 'This job has already started.';
    default: return 'This job is no longer available.';
  }
};

export const notifyUser = (recipient, title, body, jobId, screen) => {
  const targets = typeof recipient === 'string'
    ? [{ token: recipient, platform: 'native' }]
    : [
      { token: recipient?.webPushToken, platform: 'web' },
      { token: recipient?.fcmtoken, platform: 'native' },
      { token: /^Expo(nent)?PushToken\[.+\]$/.test(String(recipient?.expotoken || '')) ? recipient.expotoken : null, platform: 'expo' },
    ].filter((target) => target.token);
  if (!targets.length) return Promise.resolve();
  return Promise.all(targets.map(({ token, platform }) =>
    authFetch(NOTIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, platform, title, body, jobId, screen }),
    }).catch(() => null)
  ));
};

/** Househelp applies for a job. Only while it is still open and unassigned. */
export const acceptJob = async (jobId, helper) => {
  const { job } = await run(jobId, (job) => {
    if (!['pending', 'accepted'].includes(job.status) || job.househelpId) {
      throw new FlowError('taken', stateMessage(job));
    }
    const list = job.acceptedHelpers || [];
    if (list.some((h) => h.househelpId === helper.househelpId)) {
      return { patch: { status: 'accepted' }, result: 'already' };
    }
    return {
      patch: {
        status: 'accepted',
        acceptedHelpers: [...list, { ...helper, acceptedAt: Date.now() }],
      },
    };
  });
  // Tell the client someone applied (they may be on the map or on another screen).
  notifyUser(job.clientData, 'A househelp accepted your job', 'Open the map to choose your househelp.', jobId, 'requestconfirmation');
};

/** Househelp changes their mind before being chosen. */
export const withdrawAcceptance = (jobId, househelpId) =>
  run(jobId, (job) => {
    if (job.househelpId || !['pending', 'accepted'].includes(job.status)) return { patch: {} };
    const rest = (job.acceptedHelpers || []).filter((h) => h.househelpId !== househelpId);
    return { patch: { acceptedHelpers: rest, status: rest.length ? 'accepted' : 'pending' } };
  });

/** Client picks one of the househelps who accepted. */
export const confirmHousehelp = async (jobId, chosen) => {
  const { job } = await run(jobId, (job) => {
    if (!['pending', 'accepted'].includes(job.status) || job.househelpId) {
      throw new FlowError('taken', job.househelpId ? 'You already chose a househelp for this job.' : stateMessage(job));
    }
    if (!(job.acceptedHelpers || []).some((h) => h.househelpId === chosen.househelpId)) {
      throw new FlowError('not-accepted', 'That househelp has not accepted this job (or has withdrawn). Please choose someone who has accepted.');
    }
    return {
      patch: {
        status: 'confirmed',
        househelpName: chosen.househelpName,
        househelpId: chosen.househelpId,
        househelpdata: chosen.househelpdata,
        confirmedAt: Date.now(),
      },
    };
  });
  notifyUser(chosen.househelpdata, 'You were chosen!', `${job.clientName || 'A client'} confirmed you. Open the app to see the job.`, jobId, 'hcurrentjob');
};

/** Househelp tells the client they are at the door. */
export const markArrived = (jobId, househelpId) =>
  run(jobId, (job) => {
    if (job.status !== 'confirmed' || job.househelpId !== househelpId) {
      throw new FlowError('state', 'This job is no longer assigned to you.');
    }
    return { patch: { househelpArrivedAt: Date.now() } };
  }).then(({ job }) =>
    notifyUser(job.clientData, 'Your househelp has arrived', 'Please confirm arrival in the app to start the job.', jobId, 'arriving')
  );

/** Client confirms the househelp is there and the work begins. */
export const startJob = (jobId) =>
  run(jobId, (job) => {
    if (job.status !== 'confirmed') throw new FlowError('state', stateMessage(job));
    return { patch: { status: 'in-progress', startedAt: new Date() } };
  });

/**
 * Restart: the job goes back to the open state because one side did not follow through.
 * Only possible before the work has started (status 'confirmed').
 *   by = 'client'   -> the househelp did not show up / the client wants someone else
 *   by = 'househelp'-> the househelp cannot make it
 */
export const restartJob = async (jobId, by, reason) => {
  const { job } = await run(jobId, (job) => {
    if (job.status !== 'confirmed') throw new FlowError('state', stateMessage(job));
    const dropped = job.househelpId;
    const rest = (job.acceptedHelpers || []).filter((h) => h.househelpId !== dropped);
    return {
      patch: {
        status: rest.length ? 'accepted' : 'pending',
        acceptedHelpers: rest,
        househelpId: firestore.FieldValue.delete(),
        househelpName: firestore.FieldValue.delete(),
        househelpdata: firestore.FieldValue.delete(),
        confirmedAt: firestore.FieldValue.delete(),
        househelpArrivedAt: firestore.FieldValue.delete(),
        restartCount: (job.restartCount || 0) + 1,
        lastRestart: { by, reason: reason || '', at: Date.now(), droppedHelperId: dropped || null },
      },
    };
  });
  if (by === 'client') {
    notifyUser(job.househelpdata, 'Job reassigned', `${job.clientName || 'The client'} chose another househelp for this job.`, jobId, 'hpartime');
  } else {
    notifyUser(job.clientData, 'Your househelp cannot make it', 'Please choose another househelp on the map.', jobId, 'requestconfirmation');
  }
};

/** Client cancels. Allowed until the work has started. */
export const cancelJob = async (jobId) => {
  const { job } = await run(jobId, (job) => {
    if (!['pending', 'accepted', 'confirmed'].includes(job.status)) throw new FlowError('state', stateMessage(job));
    return { patch: { status: 'cancelled', isjobcompleted: false, cancelledAt: Date.now(), cancelledBy: 'client' } };
  });
  // Everyone who applied hears about it, not just the chosen househelp.
  const people = job.househelpdata ? [job.househelpdata] : (job.acceptedHelpers || []).map((h) => h.househelpdata);
  people.forEach((p) =>
    notifyUser(p, 'Job cancelled', `${job.clientName || 'The client'} cancelled the job at ${job.address || 'their address'}.`, jobId, 'hpartime')
  );
};

export const ageMs = (ts) => {
  const ms = ts?.toDate ? ts.toDate().getTime() : Number(ts || 0);
  return ms ? Date.now() - ms : 0;
};

// ---------- payment by bank transfer to the househelp ----------
// The client transfers to the househelp's own account, then says they paid. The job only
// completes when the HOUSEHELP confirms the money arrived, so neither side can close it alone.
//   in-progress --client "I have paid"--> paymentStatus 'claimed'
//   claimed --househelp confirms--> completed        claimed --househelp "not received"--> 'disputed'
//   disputed --client pays again/claims again--> 'claimed'

export const claimPayment = async (jobId, { rating, comment, reference }) => {
  const { job } = await run(jobId, (job) => {
    if (job.status !== 'in-progress') throw new FlowError('state', stateMessage(job));
    const chores = job.chores || [];
    if (!chores.length || !chores.every((c) => c.completed)) {
      throw new FlowError('chores', 'Mark every chore as done before paying.');
    }
    if (job.paymentStatus === 'claimed') throw new FlowError('claimed', 'You already told us you paid. Waiting for the househelp to confirm.');
    return {
      patch: {
        paymentStatus: 'claimed',
        paymentMethod: 'transfer',
        paymentClaimedAt: Date.now(),
        paymentReference: reference || '',
        amountClaimed: Number(job.totalCost) || 0,
        rating: Number(rating) || 0,
        comment: comment || '',
        ...logEntry(job, 'client_paid', 'client', { amount: Number(job.totalCost) || 0, reference: reference || '' }),
      },
    };
  });
  notifyUser(
    job.househelpdata,
    'Payment sent',
    `${job.clientName || 'The client'} says they paid ₦${Number(job.totalCost || 0).toLocaleString()}. Please confirm you received it.`,
    jobId,
    'hcurrentjob'
  );
};

/** Househelp confirms the money arrived. This is what completes the job. */
export const confirmPayment = async (jobId, househelpId, rate = 0.1) => {
  const { job } = await run(jobId, (job) => {
    if (job.househelpId !== househelpId) throw new FlowError('state', 'This job is not assigned to you.');
    if (job.paymentStatus !== 'claimed') throw new FlowError('state', 'The client has not said they paid yet.');
    const total = Number(job.amountClaimed || job.totalCost) || 0;
    const commission = Math.round(total * rate * 100) / 100;
    return {
      patch: {
        status: 'completed',
        isjobcompleted: true,
        paymentStatus: 'confirmed',
        paymentConfirmedAt: Date.now(),
        completedAt: new Date().toISOString(),
        amountPaid: total,
        commissionRate: rate,
        commission, // owed to the company by the househelp (the money went straight to them)
        househelpEarnings: Math.round((total - commission) * 100) / 100,
        commissionStatus: 'owed',
        paymentLog: [
          ...(job.paymentLog || []),
          { event: 'househelp_confirmed', by: 'househelp', at: Date.now(), amount: total },
          { event: 'commission_due', by: 'system', at: Date.now(), amount: commission },
        ],
      },
    };
  });
  notifyUser(job.clientData, 'Payment confirmed', `${job.househelpName || 'Your househelp'} confirmed your payment. Thank you!`, jobId, 'requestconfirmation');
};

/** Househelp says the money has not arrived. */
export const disputePayment = async (jobId, househelpId, note) => {
  const { job } = await run(jobId, (job) => {
    if (job.househelpId !== househelpId) throw new FlowError('state', 'This job is not assigned to you.');
    if (job.paymentStatus !== 'claimed') throw new FlowError('state', 'There is no payment waiting to be confirmed.');
    return { patch: { paymentStatus: 'disputed', paymentDisputedAt: Date.now(), paymentDisputeNote: note || '', ...logEntry(job, 'househelp_denied', 'househelp', { amount: Number(job.amountClaimed || job.totalCost) || 0, note: note || '' }) } };
  });
  notifyUser(job.clientData, 'Payment not received', 'Your househelp has not received the transfer. Please check and try again.', jobId, 'requestconfirmation');
};

// ---------- 10% commission: househelp -> company, confirmed by the admin ----------
//   completed + commissionStatus 'owed' --househelp "I have paid"--> 'claimed'
//   'claimed' --admin confirms--> 'confirmed'      'claimed' --admin rejects--> 'owed' (with a note)

export const claimCommission = (jobId, househelpId, reference) =>
  run(jobId, (job) => {
    if (job.househelpId !== househelpId) throw new FlowError('state', 'This job is not assigned to you.');
    if (job.status !== 'completed') throw new FlowError('state', 'The job is not completed yet.');
    if (job.commissionStatus === 'claimed') throw new FlowError('claimed', 'You already told us you paid. Waiting for the admin to confirm.');
    if (job.commissionStatus === 'confirmed') throw new FlowError('state', 'This fee is already settled.');
    return {
      patch: {
        commissionStatus: 'claimed',
        commissionClaimedAt: Date.now(),
        commissionReference: reference || '',
        commissionRejectNote: firestore.FieldValue.delete(),
        ...logEntry(job, 'commission_paid', 'househelp', { amount: Number(job.commission) || 0, reference: reference || '' }),
      },
    };
  });

export const setCommissionDecision = async (jobId, confirmed, note) => {
  const { job } = await run(jobId, (job) => {
    if (job.commissionStatus !== 'claimed') throw new FlowError('state', 'This payment is not waiting for a decision.');
    return {
      patch: confirmed
        ? { commissionStatus: 'confirmed', commissionConfirmedAt: Date.now(), ...logEntry(job, 'admin_confirmed', 'admin', { amount: Number(job.commission) || 0 }) }
        : { commissionStatus: 'owed', commissionRejectNote: note || 'Not received', commissionRejectedAt: Date.now(), ...logEntry(job, 'admin_denied', 'admin', { amount: Number(job.commission) || 0, note: note || 'Not received' }) },
    };
  });
  notifyUser(
    job.househelpdata,
    confirmed ? 'Platform fee confirmed' : 'Platform fee not received',
    confirmed
      ? `Thank you. We received your ₦${Number(job.commission || 0).toLocaleString()} platform fee.`
      : `We did not receive your ₦${Number(job.commission || 0).toLocaleString()} platform fee. Please check and pay again.`,
    jobId,
    'hpartime'
  );
};

/** Admin decision on a client's full-time request fee (collection: fulltimeRequest). */
export const setRequestFeeDecision = (requestId, confirmed, note) => {
  const r = db.collection('fulltimeRequest').doc(requestId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(r);
    if (!snap.exists) throw new FlowError('gone', 'This request no longer exists.');
    if (snap.data().requestFee?.status !== 'claimed') throw new FlowError('state', 'This fee is not waiting for a decision.');
    tx.update(r, confirmed
      ? { 'requestFee.status': 'confirmed', 'requestFee.confirmedAt': Date.now() }
      : { 'requestFee.status': 'rejected', 'requestFee.rejectNote': note || 'Not received', 'requestFee.rejectedAt': Date.now() });
  });
};
