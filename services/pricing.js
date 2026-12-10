/**
 * Chore pricing: base price x region multiplier x home-size multiplier.
 * Edit the tables below; nothing else needs to change. Region and size names are matched
 * ignoring case and spaces, so 'Akwa Ibom' and 'AkwaIbom' are the same.
 */

// Region multipliers. LGA entries win over state entries. Anywhere not listed is 1.0.
// Example (fill in your real list):  Lagos: 1.6,  FCT: 1.5,  Rivers: 1.5
export const STATE_MULTIPLIERS = {
  // Lagos: 1.6,
  // FCT: 1.5,
  // Rivers: 1.5,
};
export const LGA_MULTIPLIERS = {
  // 'Eti-Osa': 1.7,
};

// Home size multipliers by number of bedrooms. Duplexes add DUPLEX_EXTRA.
export const BEDROOM_MULTIPLIERS = { 1: 1.0, 2: 1.2, 3: 1.4, 4: 1.7, 5: 2.0 };
export const DUPLEX_EXTRA = 0.1;

const key = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const lookup = (table, name) => {
  const k = key(name);
  if (!k) return undefined;
  const hit = Object.keys(table).find((t) => key(t) === k);
  return hit === undefined ? undefined : table[hit];
};

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

export const regionMultiplier = (state, lga) =>
  lookup(LGA_MULTIPLIERS, lga) ?? lookup(STATE_MULTIPLIERS, state) ?? 1;

export const sizeMultiplier = (apartment) => {
  const text = String(apartment || '').toLowerCase();
  const m = text.match(/\d+/);
  const beds = m ? parseInt(m[0], 10) : WORDS[Object.keys(WORDS).find((w) => text.includes(w))];
  if (!beds) return 1;
  const capped = Math.min(Math.max(beds, 1), 5);
  return (BEDROOM_MULTIPLIERS[capped] ?? 1) + (text.includes('duplex') ? DUPLEX_EXTRA : 0);
};

/** Total multiplier for a client's location and home. */
export const priceMultiplier = ({ state, lga, apartment } = {}) =>
  regionMultiplier(state, lga) * sizeMultiplier(apartment);

const roundTo50 = (n) => Math.round(n / 50) * 50; // tidy naira amounts

/** Price of one chore for this client. */
export const priceFor = (basePrice, ctx) => roundTo50(Number(basePrice) * priceMultiplier(ctx));

/** Copy chores with the adjusted price, keeping the original as basePrice. Custom chores keep their own price. */
export const adjustChores = (chores, ctx) =>
  chores.map((c) =>
    c.custom || c.flat ? c : { ...c, basePrice: c.basePrice ?? c.price, price: priceFor(c.basePrice ?? c.price, ctx) }
  );

// ---------- how many househelps a job needs ----------
// 3+ bedroom homes need a team, unless the client picked only a few chores.
export const MIN_BEDROOMS_FOR_TEAM = 3;
export const MIN_CHORES_FOR_TEAM = 3; // fewer chores than this -> one househelp is enough
export const TEAM_SIZE = { 3: 2, 4: 2, 5: 3 }; // bedrooms -> househelps (5+ uses 3)

export const bedroomCount = (apartment) => {
  const text = String(apartment || '').toLowerCase();
  const m = text.match(/\d+/);
  const beds = m ? parseInt(m[0], 10) : WORDS[Object.keys(WORDS).find((w) => text.includes(w))];
  return beds || 1;
};

export const helpersNeeded = (apartment, choreCount) => {
  const beds = bedroomCount(apartment);
  if (beds < MIN_BEDROOMS_FOR_TEAM || choreCount < MIN_CHORES_FOR_TEAM) return 1;
  const team = TEAM_SIZE[Math.min(beds, 5)] || 2;
  return Math.min(team, choreCount); // never more househelps than chores
};

/** Splits chores into n groups with similar total pay (most expensive chores first). */
export const splitChores = (chores, n) => {
  const groups = Array.from({ length: n }, () => ({ items: [], total: 0 }));
  [...chores]
    .sort((a, b) => Number(b.price) - Number(a.price))
    .forEach((c) => {
      const g = groups.reduce((min, x) => (x.total < min.total ? x : min), groups[0]);
      g.items.push(c);
      g.total += Number(c.price) || 0;
    });
  return groups.map((g) => g.items);
};
