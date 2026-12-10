/**
 * Company fees. Change them here only.
 *
 * - COMMISSION_RATE applies to EVERY job type. It is taken from the househelp's earnings:
 *   the client pays the job price shown, the househelp receives price minus commission.
 * - FULLTIME_REQUEST_FEE is paid by the client up front for any live-in or live-out request.
 */
export const COMMISSION_RATE = 0.1;
export const FULLTIME_REQUEST_FEE = 10000;

const round = (n) => Math.round(Number(n) * 100) / 100;

/** { commission, earnings } for a job price. Earnings = what the househelp keeps. */
export const splitJobPay = (amount) => {
  const total = Number(amount) || 0;
  const commission = round(total * COMMISSION_RATE);
  return { total, commission, earnings: round(total - commission), rate: COMMISSION_RATE };
};

export const percentLabel = `${Math.round(COMMISSION_RATE * 100)}%`;

/**
 * Where clients pay the full-time request fee (bank transfer). 
 * While accountNumber is empty the app tells the client the details are not set up and
 * does not accept full-time requests (so nobody is asked to pay to nowhere).
 */
export const COMPANY_ACCOUNT = {
  bankName: 'Moniepoint',
  accountNumber: '5102352386',
  accountName: 'ZEXTRAS HOUSEHELP SERVICES',
};
