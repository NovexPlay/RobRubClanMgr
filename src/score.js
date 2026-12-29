// Works out points, the waiting list, what the clan owes, and the leaderboard. One place, so the site and Discord always agree.
import { ROLES, GOODS, POINT, EARLY, ROOM, DEFENCE, goalsFor, maxPlots, towns } from "./plan.js";
const round = (x) => Math.round(x * 100) / 100;
const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);

export function tally(wipe, { payments, goods, assignments }) {
  const n = wipe.player_count, people = new Map(), landlord = assignments.landlord, holders = new Set(Object.entries(assignments).filter(([role]) => ROLES[role]).map(([, id]) => id));
  const of = (id) => people.get(id) || people.set(id, { id, paid: {}, weed: 0, reagent: 0, extra: 0, repaid: 0, weedcash: 0, methcash: 0, stay: 0, when: {} }).get(id);
  for (const p of payments) { of(p.id).paid[p.goal] = p.paid_at; if (p.goal === 3 && p.role === "own") of(p.id).own = true; }
  for (const g of goods) {
    const x = of(g.id);
    x[g.kind] = g.qty;
    x.when[g.kind] = g.quota_at ?? g.updated_at;
  }
  for (const id of holders) of(id);
  for (const x of people.values()) {
    const over = Object.entries(GOODS).map(([k, g]) => [k, Math.max(0, x[k] - g.quota[n]), g.value]);
    x.over = Object.fromEntries(over.map(([k, q]) => [k, q]));
    x.lent = x.extra + sum(over, ([, q, v]) => q * v) + (x.own ? 2000 : 0); // a plot someone paid for themselves is a loan too
    x.owed = Math.max(0, x.lent - x.repaid);
    x.goal1 = !!x.paid[1] && Object.entries(GOODS).every(([k, g]) => x[k] >= g.quota[n]);
    x.finished = x.goal1 && x.paid[2] ? Math.max(x.paid[1], x.paid[2], ...Object.keys(GOODS).map((k) => x.when[k] || 0)) : null;
    x.active = Object.keys(x.paid).length > 0 || x.weed + x.reagent + x.extra + x.weedcash + x.methcash > 0;
    x.role = holders.has(x.id);
    x.early = 0;
  }
  const racers = [...people.values()].filter((x) => x.finished && x.id !== landlord).sort((a, b) => a.finished - b.finished);
  racers.forEach((x, i) => { x.early = EARLY[i] || 0; });
  for (const x of people.values()) {
    x.help = round(x.lent / POINT);
    x.points = round(x.help + x.early);
    // The leaderboard also rewards finishing goals and doing a job for the clan.
    x.goals = +x.goal1 + +!!x.paid[2]; // having a plot (goal 3) is a reward, so it earns nothing
    x.total = round(x.points + x.goals + +x.role);
  }
  // The waiting list only holds people who still need a plot. Having one, or not moving to T3, takes you off it.
  for (const x of people.values()) x.stay = !!x.stay && !x.paid[3] && x.id !== landlord;
  const line = racers.filter((x) => !x.stay && !x.paid[3]).sort((a, b) => b.points - a.points || a.finished - b.finished);
  const all = [...people.values()], plants = sum(all, (x) => x.weed), got = (k) => sum(payments.filter((p) => p.goal === k), (p) => p.amount);
  // Weed money pays for the defences first. Whatever is left over, and all meth money, goes to the T3 settlement.
  const weedcash = sum(all, (x) => x.weedcash), methcash = sum(all, (x) => x.methcash), defence = Math.min(DEFENCE, weedcash), farm = weedcash - defence + methcash;
  const saved = got(2) + sum(all, (x) => x.extra) + farm;
  const homes = homesFor(n, wipe.t3_plots, all, landlord, line, saved), plots = homes.given;
  const goal2 = goalsFor(n, wipe.t3_plots)[2];
  return { people, line, farm, defence, weedcash, methcash, owed: sum(all, (x) => x.owed), farms: [Math.min(ROOM, plants), Math.min(ROOM, Math.max(0, plants - ROOM))],
    reagents: sum(all, (x) => x.reagent), goal1: got(1), saved, plots, homes, ready: saved >= goal2.pot, almost: saved >= goal2.settle && saved < goal2.pot };
}

// Who gets a T3 plot. The Landlord has the settlement's free plot, Goal 2 pays for the first ones, and farm money pays for the rest.
function homesFor(n, first, all, landlord, line, saved) {
  const has = all.filter((x) => x.paid[3] && x.id !== landlord), held = has.map((x) => x.id), given = held.length, own = has.filter((x) => x.own).map((x) => x.id), byClan = given - own.length;
  const out = all.filter((x) => x.stay).length, movers = Math.max(0, n - 1 - out), wanted = Math.min(movers, maxPlots(n)), need = Math.max(0, wanted - own.length);
  const pot = goalsFor(n, first)[2].pot, short = Math.max(0, pot - saved), firstLeft = Math.max(0, Math.min(first, need) - byClan);
  // Money left after Goal 2, less what was paid back, buys the other plots.
  const more = Math.max(0, need - first), moreGiven = Math.min(more, Math.max(0, byClan - first)), fund = Math.max(0, saved - pot - sum(all, (x) => x.repaid));
  // Before the first plots are given, Goal 2 has to be full. After that, each plot goes out as soon as there's $2M for it.
  const next = (firstLeft ? (short ? [] : line.slice(0, firstLeft)) : line.slice(0, Math.max(0, Math.min(more, Math.floor(fund / 2000)) - moreGiven))).map((x) => x.id);
  // Anyone can rent an empty plot, so count the spots the clan hasn't filled: now, and once everyone who wants to has moved.
  const spots = 10 * towns(n), empty = Math.max(0, spots - 1 - given), emptyLater = Math.max(0, spots - 1 - Math.max(wanted, given));
  return { spots, empty, emptyLater, held, own, given, first, firstGiven: Math.min(byClan, first), firstLeft, short, more, moreGiven, fund, cash: Math.max(0, fund - moreGiven * 2000), out, noRoom: movers - wanted, next };
}

export const ranking = (people) => [...people].filter((x) => x.total > 0).sort((a, b) => b.total - a.total || b.lent - a.lent);

// Adds every saved wipe together. A wipe counts as played once someone paid or brought something.
export function career(wipes, rows) {
  const out = new Map();
  for (const w of wipes) {
    const mine = (list) => list.filter((x) => x.wipe_id === w.id);
    const t = tally(w, { payments: mine(rows.payments), goods: mine(rows.goods), assignments: Object.fromEntries(mine(rows.assignments).map((a) => [a.role, a.id])) });
    for (const x of t.people.values()) {
      if (!x.active) continue;
      const o = out.get(x.id) || out.set(x.id, { id: x.id, wipes: 0, goals: 0, lent: 0, plants: 0, reagents: 0, total: 0 }).get(x.id);
      o.wipes++; o.goals += x.goals; o.lent += x.lent; o.plants += x.weed; o.reagents += x.reagent; o.total = round(o.total + x.total);
    }
  }
  return ranking(out.values());
}
