/**
 * A job is ONE object with exactly three processes, in order:
 *
 *   1. match  : posted -> househelp accepted -> client confirmed a househelp
 *   2. work   : househelp arrived -> client started the job -> every chore done
 *   3. pay    : client paid -> househelp confirmed -> househelp paid our fee -> admin confirmed
 *
 * The job is COMPLETE only when all three are done. Nothing here is stored twice: the status
 * of each process is worked out from the job's own fields, so old jobs work too.
 *
 * process.status: 'done' | 'active' | 'locked' (waiting for the one before) | 'attention' | 'cancelled'
 */

export const PROCESS_KEYS = ['match', 'work', 'pay'];
export const PROCESS_LABEL = { match: 'Match', work: 'Work', pay: 'Pay' };

const ms = (v) => (v?.toDate ? v.toDate().getTime() : Number(v) || 0);
const has = (list, s) => list.includes(s);
const AFTER_CONFIRM = ['confirmed', 'in-progress', 'completed'];
const AFTER_START = ['in-progress', 'completed'];

export const jobProcesses = (job = {}) => {
  const status = job.status || 'pending';
  const cancelled = status === 'cancelled';
  const accepted = job.acceptedHelpers || [];
  const chores = job.chores || [];
  const choresDone = chores.length > 0 && chores.every((c) => c.completed);
  const pay = job.paymentStatus || '';
  const fee = job.commissionStatus || '';

  const matchSteps = [
    { label: 'Job posted', done: true, at: ms(job.createdAt) },
    { label: accepted.length ? `${accepted.length} househelp${accepted.length > 1 ? 's' : ''} accepted` : 'A househelp accepts', done: accepted.length > 0 || !!job.househelpId },
    { label: 'Client confirmed a househelp', done: !!job.househelpId && has(AFTER_CONFIRM, status), at: ms(job.confirmedAt) },
  ];
  const workSteps = [
    { label: 'Househelp arrived', done: !!job.househelpArrivedAt || has(AFTER_START, status), at: ms(job.househelpArrivedAt) },
    { label: 'Client started the job', done: has(AFTER_START, status), at: ms(job.startedAt) },
    { label: 'Every chore done', done: choresDone },
  ];
  const paySteps = [
    { label: 'Client paid the househelp', done: !!pay, at: ms(job.paymentClaimedAt) },
    { label: pay === 'disputed' ? 'Househelp DENIED receiving it' : 'Househelp confirmed receipt', done: pay === 'confirmed', bad: pay === 'disputed', at: ms(pay === 'disputed' ? job.paymentDisputedAt : job.paymentConfirmedAt) },
    { label: 'Househelp paid our fee', done: fee === 'claimed' || fee === 'confirmed', at: ms(job.commissionClaimedAt) },
    { label: 'Admin confirmed the fee', done: fee === 'confirmed', at: ms(job.commissionConfirmedAt) },
  ];

  const allDone = (steps) => steps.every((s) => s.done);
  const matchDone = allDone(matchSteps);
  const workDone = allDone(workSteps);
  const payDone = allDone(paySteps) && pay === 'confirmed';

  const match = { steps: matchSteps, status: matchDone ? 'done' : cancelled ? 'cancelled' : 'active' };
  const work = {
    steps: workSteps,
    status: workDone ? 'done' : cancelled ? 'cancelled' : !matchDone ? 'locked' : 'active',
  };
  const payProc = {
    steps: paySteps,
    status: payDone ? 'done' : pay === 'disputed' ? 'attention' : cancelled ? 'cancelled' : !workDone && !pay ? 'locked' : 'active',
  };
  // A restarted job went back to matching: say so.
  if (job.restartCount && !matchDone && !cancelled) match.status = 'attention';

  const processes = { match, work, pay: payProc };
  const complete = matchDone && workDone && payDone;
  const current = complete || cancelled ? null : PROCESS_KEYS.find((k) => processes[k].status !== 'done') || null;
  const needsAttention = PROCESS_KEYS.some((k) => processes[k].status === 'attention');
  return { processes, complete, cancelled, current, needsAttention };
};

/** One-line label for lists: where the job is right now. */
export const jobHeadline = (job) => {
  const p = jobProcesses(job);
  if (p.cancelled) return 'Cancelled';
  if (p.complete) return 'Complete';
  if (p.needsAttention) return 'Needs attention';
  return `${PROCESS_LABEL[p.current]} in progress`;
};
