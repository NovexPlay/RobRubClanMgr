// The clan plan. Money is in thousands of dollars ($k). The site and Discord both read everything from here.
export const MAX_PLAYERS = 50;
export const ROOM = 36; // plants in one full Grow Room
const by = (f) => Object.fromEntries(Array.from({ length: MAX_PLAYERS }, (_, i) => [i + 1, f(i + 1)]));
// A total split between everyone and rounded up. Small clans round to $5k, bigger ones to $1k.
const split = (total, n) => { const step = n > 12 ? 1 : 5; return Math.ceil(total / n / step) * step; };
// One T3 settlement holds 10 people, and not everyone will move, so one per 20 players.
export const towns = (n) => Math.ceil(n / 20);
export const maxPlots = (n) => 9 * towns(n);
export const defaultPlots = (n) => Math.min(3, n - 1); // how many plots the clan buys together with the settlement
const cash = (k) => (k >= 1000 ? `$${+(k / 1000).toFixed(3)}M` : `$${k}k`);

export const ROLES = {
  landlord: { name: "Landlord", job: "Collects all payments and marks who has paid. Does all of the clan's research, including the Van and the Tensa. Buys the farms, fuses, alarm and T3 settlement.",
    groups: [
      { key: "1", goal: 1, title: "Research for Goal 1", items: [["T1 Land Plot Title", 50], ["Electronic Fuse", 10], ["Grow Room", 150], ["Grow Table", 30],
        ["Chemical Laboratory", 160], ["Chemical Reactor", 20], ["Industrial Freezer", 15], ["Lab Table", 10], ["Longhorn Van", 50], ["Fukurou Tensa", 50]] },
      { key: "2", goal: 2, title: "Research for Goal 2", items: [["T2 Land Plot Title", 200], ["T1 Settlement Title (research only)", 100],
        ["T2 Settlement Title (research only)", 500], ["T3 Settlement Title", 2000], ["T3 Land Plot Title", 1000]] },
      { key: "up", goal: 0, title: "Research with weed money", items: [["Alarm System", 25], ["Clan Alarm System", 50], ["Epic Electronic Fuse", 150]] },
      { key: "late", goal: 0, title: "Research after the T3 move", items: [["Legendary Electronic Fuse", 500]] },
    ] },
  weed: { name: "Weed", job: "Collects the weed plants, runs the weed farm and sells the weed. Hands the money to the Landlord, who spends it on the weed farm's defences first. Also helps other members.", groups: [] },
  meth: { name: "Meth", job: "Collects the reagents, runs the meth lab and sells the meth. Hands the money to the Landlord for the T3 settlement. Also helps other members.", groups: [] },
};
for (const [key, role] of Object.entries(ROLES))
  for (const g of role.groups) g.items = g.items.map(([name, cost], i) => ({ id: `${key}-${g.key}-${i}`, name, cost }));
export const ITEM_ROLE = Object.fromEntries(Object.entries(ROLES).flatMap(([k, r]) => r.groups.flatMap((g) => g.items.map((i) => [i.id, { role: k, name: i.name }]))));

// What the Landlord buys. The first plots are paid for by the whole clan, so they are part of Goal 2.
const buysFor = (n, plots) => [
  ["Buy for Goal 1", ["First weed farm $520k: Grow Room $100k, 6 Grow Tables $240k, 9 green fuses $180k", "Meth lab $185k: Chemical Laboratory $110k, Chemical Reactor $40k, Industrial Freezer $20k, Lab Table $15k"]],
  ["Buy for Goal 2", ["First, a T2 plot for the Landlord $800k. T3 titles, purple fuses and the clan alarm all need them to live in T2", `${towns(n) > 1 ? `${towns(n)} T3 settlements` : "T3 settlement"} ${cash(6000 * towns(n))}`,
    ...(plots ? [`First ${plots === 1 ? "T3 plot" : `${plots} T3 plots`} ${cash(2000 * plots)}`] : [])]],
  ["Buy with weed money", ["Clan alarm for the first weed farm $200k", "9 purple fuses for the first weed farm $900k"]],
  ["Buy after the T3 move", ["More T3 plots, $2M each"]],
  ["Buy only for overflow", ["Second weed farm $520k, if the first one is full and its defences are finished"]],
];

// Goal 1: $545k research and $705k of farm gear. Goal 2: $3.8M research, the Landlord's T2 plot, the settlement and the first plots.
export const GOAL_KEYS = [1, 2, 3];
export function goalsFor(n, plots) {
  const settle = 4600 + 6000 * towns(n), full = settle + 2000 * plots;
  return {
    1: { title: "Set up the farms", fee: split(1250, n), pot: 1250, notes: [] },
    2: { title: plots ? `Buy the T3 settlement and ${plots === 1 ? "the first plot" : `the first ${plots} plots`}` : "Buy the T3 settlement", fee: split(full, n), pot: full, settle,
      notes: [`We move as soon as the clan has ${cash(full)}. ${plots ? `That moves ${plots + 1} people: the top ${plots === 1 ? "member" : plots} on the waiting list, plus the Landlord, who gets the settlement's free plot.` : "The Landlord moves in first, on the settlement's free plot."}`] },
    3: { title: "More T3 plots", fee: 2000, pot: 0, choice: true,
      notes: ["After the move, extra payments and money from the farms buy plots for the next members on the waiting list. You don't pay again when it's your turn.", "Want a plot sooner? Pay for your own by giving the Landlord $2M. The clan pays it back later, like other extra money."] },
  };
}
export const GOODS = {
  weed: { name: "Weed plants", one: "weed plant", role: "weed", quota: by((n) => Math.ceil(ROOM / n)), value: 50 },
  reagent: { name: "Reagents", one: "reagent", role: "meth", quota: by((n) => Math.min(2, Math.ceil(8 / n))), value: 25 },
};
// Two farms hold 72 plants. Everyone's own share always fits, and the rest is room for extras.
export const roomForExtras = (n) => Math.max(0, 2 * ROOM - GOODS.weed.quota[n] * n);

// Weed money pays for these: alarm research $75k, clan alarm $200k, purple fuse research $150k and 9 purple fuses $900k.
export const DEFENCE = 1325;

export const POINT = 250; // $k of extra help that earns one point
export const EARLY = [1, 0.5, 0.2]; // points for the first three to join the waiting list

// Members know the game, so these only explain how our clan does things. A line ending in ":" introduces the list under it.
export const rulesFor = (plots) => [
  ["Paying", ["Pay the Landlord as soon as you have the money.", "Pay each goal in full, in one payment.", "The Landlord marks you as paid, in Discord or on the site.", "Late joiners pay the same fees for Goals 1 and 2."]],
  ["Giving extra", ["After you've paid Goals 1 and 2, you can lend the clan extra money. It helps buy T3 plots for the rest of the clan.", "Weed plants above your share count as $50k each. Reagents above your share count as $25k each.", "The clan pays all of this back later in the wipe."]],
  ["T3 plot waiting list", ["You join the list when you've paid Goals 1 and 2 and brought your weed plants and reagents.", "The member with the most points gets the next plot.", `Every $${POINT}k of extra you give is 1 point.`,
    "The first member to join the list gets 1 bonus point, the second gets 0.5 and the third gets 0.2.", "If points are equal, whoever joined the list first goes first.",
    "The clan pays for the plots, so you don't pay again when it's your turn.", "You can also pay for your own plot to get it sooner. Give the Landlord $2M, and the clan pays it back later.", "The Landlord isn't on the list, because they get the settlement's free plot.",
    "We want every member on our settlement, because anyone can rent an empty plot.", "Not moving to T3? Say so on the Goals page or with /waitlist. You still pay Goals 1 and 2, and you can change your mind later."]],
  ["Buying the T3 settlement", [`We buy it as soon as the clan has enough for ${plots ? `the settlement and the first ${plots === 1 ? "plot" : `${plots} plots`}` : "it"}.`,
    ...(plots ? ["If good settlements are selling fast, the leaders can buy ours first and add the plots after."] : []), "On the last day of the wipe, the clan stops buying and pays back what it owes."]],
  ["Weed and meth money", ["We do two things at the same time. Members' payments go to the T3 settlement, and weed money goes to the weed farm's defences.",
    "Weed money buys a clan alarm first, then purple fuses. Both need the Landlord to live in T2.", "Meth money goes to the T3 settlement. Weed money does too, once the defences are finished.",
    "After the move, the clan fills the settlement first. Then it pays back members who gave extra.", "The second weed farm is only for overflow. We buy it if the first one is full and its defences are finished."]],
  ["Everyone", ["Only buy what you need until we own the T3 settlement.", "Team up and buy your own T1 plot. A T2 plot is optional. The clan won't buy a T1 or T2 settlement.", "The clan only pays for the research listed under Roles. Research anything else yourself.",
    "The leaders manage the conflict money.", "Don't sell items to each other for profit. Give them away, or sell them for half of what you paid."]],
];
export const AIM = "Our aim is to own a T3 settlement for our clan and get clan members living there ASAP, so people we don't know can't move in.";

export const WIPE_DAYS = 7;

// What the clan is saving for, what has come in, and which research is next. The site and the Discord board both show this.
export function trackerFor(n, plots, score, research) {
  const g = goalsFor(n, plots), steps = (...keys) => {
    const items = keys.flatMap(([role, key]) => ROLES[role].groups.find((x) => x.key === key).items), left = items.filter((i) => !research.includes(i.id));
    return { done: items.length - left.length, total: items.length, next: left[0]?.name || null };
  };
  return [
    { key: "goal1", title: "Weed farm, meth lab and vehicles", from: "Goal 1 payments", have: score.goal1, need: g[1].pot, research: steps(["landlord", "1"]) },
    { key: "defence", title: "Weed farm defences", from: "Weed money", have: score.defence, need: DEFENCE, research: steps(["landlord", "up"]) },
    { key: "goal2", title: plots ? `T3 settlement and the first ${plots === 1 ? "plot" : `${plots} plots`}` : "T3 settlement", from: "Goal 2 payments, extra money and meth money", have: Math.min(score.saved, g[2].pot), need: g[2].pot, research: steps(["landlord", "2"]) },
    ...(score.homes.more ? [{ key: "plots", title: `${score.homes.more} more T3 plot${score.homes.more === 1 ? "" : "s"}`, from: "Extra payments, weed and meth money", have: Math.min(score.homes.fund, score.homes.more * 2000), need: score.homes.more * 2000, research: null }] : []),
  ];
}

// The plan with only one clan size's numbers in it, for sending to the page.
export function planFor(n, plots = defaultPlots(n)) {
  const goods = Object.fromEntries(Object.entries(GOODS).map(([k, x]) => [k, { ...x, quota: x.quota[n] }]));
  const roles = Object.fromEntries(Object.entries(ROLES).map(([k, x]) => [k, { ...x, buys: k === "landlord" ? buysFor(n, plots) : [] }]));
  return { roles, goals: goalsFor(n, plots), goods, rules: rulesFor(plots), aim: AIM, defence: DEFENCE, max: MAX_PLAYERS, room: ROOM, extras: roomForExtras(n), maxPlots: maxPlots(n), point: POINT };
}
