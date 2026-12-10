/**
 * The services a client can order. One list drives the Home order screen and the client
 * dashboard, so adding a service is a one-line change here.
 *  status: 'live' = works now, 'soon' = shown but not available yet.
 */
export const SERVICES = [
  {
    id: 'quick',
    icon: 'flash-outline',
    title: 'Quick tasks & errands',
    text: 'Wash plates, run an errand, small jobs from ₦500. Add your own task and price.',
    status: 'live',
    route: 'selectchores',
    params: { mode: 'quick' },
  },
  {
    id: 'weekly',
    icon: 'calendar-outline',
    title: 'Weekly clean-up',
    text: 'Same househelp once, twice or three times a week. Paid weekly.',
    status: 'soon',
  },
  {
    id: 'livein',
    icon: 'bed-outline',
    title: 'Full-time live-in',
    text: 'A househelp who lives with you. Monthly salary, feeding and accommodation included.',
    status: 'live',
    route: 'cfulltimelivein',
    fulltime: true,
  },
  {
    id: 'liveout',
    icon: 'sunny-outline',
    title: 'Full-time live-out',
    text: 'Works for you from morning till evening (about 8:00am to 6:00pm), then goes home.',
    status: 'live',
    route: 'cfulltimeliveout',
    fulltime: true,
  },
  {
    id: 'oneoff',
    icon: 'home-outline',
    title: 'One-time home cleaning',
    text: 'Pick chores by the size of your home. Bigger homes get a team.',
    status: 'live',
    route: 'partime',
  },
];

// Quick tasks: flat prices (no region or home-size markup).
export const QUICK_TASKS = [
  { id: 101, chore: 'Wash plates', price: 500, flat: true },
  { id: 102, chore: 'Run an errand', price: 500, flat: true },
  { id: 103, chore: 'Sweep compound', price: 700, flat: true },
  { id: 104, chore: 'Fetch water', price: 500, flat: true },
  { id: 105, chore: 'Iron clothes (small load)', price: 800, flat: true },
];

export const MIN_CUSTOM_PRICE = 500;

export const WHEN_OPTIONS = ['Now', 'Later today', 'Tomorrow', 'Pick a time'];
