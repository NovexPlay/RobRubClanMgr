import { icon } from "./icons.js";
const app = document.getElementById("app");
let S = null, busy = false, setup = null;
let tab = location.hash.slice(1) || "goals", board = "wipe", career = null;

// Builds elements from text only, so names from Discord can never run as code.
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "checked" || k === "value" || k === "disabled") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return el;
}
const money = (k) => (!k ? "$0" : k >= 1000 ? `$${+(k / 1000).toFixed(3)}M` : `$${k}k`);
const when = (ms) => new Date(ms).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const n = () => S.wipe.player_count;
const nameOf = (id) => S.players.find((p) => p.id === id)?.name;
const holder = (role) => nameOf(S.assignments[role]);
const paid = (id, g) => S.payments.some((p) => p.id === id && p.goal === g);
const NOBODY = { weed: 0, reagent: 0, extra: 0, repaid: 0, lent: 0, owed: 0, points: 0, help: 0, early: 0, total: 0, goals: 0 };
const score = (id) => S.score?.people[id] || NOBODY;
const boss = (id) => S.assignments.landlord === id;
const points = (x) => `${x} point${x === 1 ? "" : "s"}`;
const canRun = (role) => S.me.leader || S.assignments[role] === S.me.id;
const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);

let toastTimer;
function toast(text) {
  document.getElementById("toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (document.getElementById("toast").textContent = ""), 5000);
}

async function send(action, body) {
  if (busy) return false;
  busy = true;
  document.body.classList.add("busy");
  try {
    const res = await fetch(`/api/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json();
    if (res.status === 401) return door("login");
    if (!res.ok) { toast(data.error); return false; }
    S = data;
    career = null;
    if (data.setup) setup = data.setup;
    return data;
  } catch { toast("No connection. Your change wasn't saved."); return false; }
  finally { busy = false; document.body.classList.remove("busy"); if (S) draw(); }
}

const DOOR = {
  setup: "This site isn't connected to Discord yet.",
  login: "That login didn't go through. Try again.",
  discord: "Discord didn't answer, so we couldn't check your access. Try again in a minute.",
  unfinished: "The server owner is still setting this site up. Try again soon.",
  server: "You're not in The Loot Goblins server. Join it first, then log in.",
  member: "You need the Member role. Send your application in #apply-to-join and wait to be approved.",
};
function door(error) {
  S = null;
  app.replaceChildren(h("div", { class: "door" }, h("img", { src: "/goblin.svg", alt: "", width: 180, height: 120 }),
    h("h1", null, "The Goblin Den"),
    h("p", null, "What you owe, who gets a T3 plot first, and how close we are to moving in."),
    DOOR[error] && h("p", { class: "bad", role: "alert" }, DOOR[error]),
    error !== "setup" && h("a", { href: "/auth/login" }, "Log in with Discord")));
}

function meter(have, need) {
  return h("div", { class: "meter", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": need, "aria-valuenow": have, "aria-label": "Collected" },
    (() => { const d = h("div"); d.style.width = `${Math.min(100, (have / need) * 100)}%`; return d; })());
}

// A small pop-up that asks for an amount. Gives back what was typed, or nothing if closed.
function askAmount(title, help) {
  return new Promise((done) => {
    const input = h("input", { placeholder: "250k", required: true, autocomplete: "off", maxlength: 12 });
    const box = h("dialog", { onclose: () => { done(box.returnValue === "save" ? input.value : null); box.remove(); } }, h("form", { method: "dialog" }, h("h3", null, title),
      h("label", null, help, h("small", null, "Like 250k or 1.5m. Put a minus in front to fix a mistake."), input),
      h("div", { class: "row" }, h("button", { class: "btn main", value: "save" }, "Save"), h("button", { type: "button", class: "btn", onclick: () => box.close("") }, "Cancel"))));
    document.body.append(box);
    box.showModal();
  });
}
async function addFarm(crop, player) {
  const amount = await askAmount(`${crop === "weed" ? "Weed" : "Meth"} money from ${nameOf(player)}`, "How much did they hand to the Landlord?");
  if (amount && await send("farm", { crop, player, amount })) toast("Saved.");
}
// The form for a UID and Rob Run name. Members use it for themselves, leaders for anyone.
function uidForm(had, player, done) {
  const uid = h("input", { value: had?.uid || "", required: true, inputmode: "numeric", autocomplete: "off", maxlength: 20 });
  const name = h("input", { value: had?.name || "", required: true, autocomplete: "off", maxlength: 32 });
  return h("form", { onsubmit: async (e) => { e.preventDefault(); if (await send("uid", { player, uid: uid.value, name: name.value })) { toast("UID saved."); done?.(); } } },
    h("label", null, "UID", h("small", null, "Numbers only."), uid), h("label", null, "Rob Run name", name),
    h("div", { class: "row" }, h("button", { class: "btn main" }, "Save"), done && h("button", { type: "button", class: "btn", onclick: done }, "Cancel")));
}
function editUid(u) {
  const box = h("dialog", { onclose: () => box.remove() }, h("h3", null, `UID for ${u.name}`), uidForm({ uid: u.uid, name: u.rob_name }, u.id, () => box.close()));
  document.body.append(box);
  box.showModal();
}
const uidView = () => h("section", null, h("header", null, h("h2", null, "My UID"), h("div", { class: "sum" }, S.me.uid ? "Saved" : "Not saved yet")),
  h("p", null, "Leaders use this to find you in Rob Run. It also goes in the UID table on Discord."), uidForm(S.me.uid));

async function addMoney(action, player, title, help) {
  const amount = await askAmount(title, help);
  if (amount && await send(action, { player, amount })) toast("Saved.");
}

const about = (g) => g.notes.map((x) => h("p", null, x));
// Everything the clan is saving for: how much is in, where it comes from, and which research is next.
const track = (title, from, have, need, show, extra) => h("div", { class: "track" }, h("div", null, h("strong", null, title), h("span", null, `${show(have)} of ${show(need)}${show === String ? " plants" : ""}`)), meter(have, need), h("span", { class: "soft" }, from), extra && h("span", { class: "soft" }, extra));
const nextUp = (x) => (x.next ? `Research: ${x.done} of ${x.total} done. Next: ${x.next}.` : "All research is done.");
function goalsView() {
  const { goals, goods, roles } = S.plan, me = S.me.id, my = score(me), t = S.score, w = S.wipe, place = t.line.indexOf(me);
  const lord = holder("landlord"), short = Object.entries(goods).filter(([k, g]) => my[k] < g.quota);
  const steps = [
    !paid(me, 1) && [icon("landlord"), `Next: pay the Landlord ${money(goals[1].fee)}`, lord ? `Find ${lord} in game. They'll mark you as paid.` : "A leader hasn't chosen the Landlord yet."],
    ...short.map(([k, g]) => [icon(g.name), `Next: bring ${g.quota - my[k]} more ${g.quota - my[k] === 1 ? g.one : g.name.toLowerCase()}`, holder(g.role) ? `Give them to ${holder(g.role)}.` : `A leader hasn't chosen the ${roles[g.role].name} player yet.`]),
    !paid(me, 2) && [icon("landlord"), `Next: pay the Landlord ${money(goals[2].fee)}`, S.wipe.t3_plots ? `This pays for the T3 settlement and the first ${S.wipe.t3_plots === 1 ? "plot" : `${S.wipe.t3_plots} plots`}.` : "This pays for the T3 settlement."],
    boss(me) ? [icon("landlord"), "You're done paying", "You get the settlement's free plot."]
      : paid(me, 3) ? [icon("plot title"), "You have a T3 plot", "Nothing left to pay."]
      : my.stay ? [icon("plot title"), "You're done paying", "You said you're not moving to T3. You're still entitled to a plot if you change your mind."]
      : [icon("plot title"), `You're number ${place + 1} on the waiting list for a T3 plot`, place < t.homes.firstLeft ? `If you're still in the top ${t.homes.firstLeft} when Goal 2 is full, you get one of the first ${t.homes.first} plots.` : "Giving the clan extra can move you up the list."],
  ].filter(Boolean);
  const slip = (big, ic, a, b, stamp) => h("div", { class: stamp ? "slip paid" : "slip" }, icon(ic, "mark"), h("b", null, big), h("span", null, a), h("span", { class: "soft" }, b), stamp && h("i", null, stamp));
  const toLord = lord || "Not chosen yet";
  return [
    h("p", null, S.plan.aim),
    S.me.playing ? h("div", { class: "next" }, steps[0][0], h("div", null, h("strong", null, steps[0][1]), h("span", null, steps[0][2])))
      : h("p", { class: "panel" }, "You're not on this wipe's player list. Press the button in #playing-the-wipe on Discord to join. It can take up to 5 minutes to show here."),
    t.ready ? h("p", { class: "panel ready" }, h("strong", null, "We have enough. It's time to buy the T3 settlement."))
      : t.almost && h("p", { class: "panel ready" }, h("strong", null, `We can afford the T3 settlement. We need ${money(goals[2].pot - t.saved)} more for the first ${w.t3_plots === 1 ? "plot" : `${w.t3_plots} plots`}.`)),
    h("section", null, h("header", null, h("h2", null, `Goal 1: ${goals[1].title}`), h("div", { class: "sum" }, my.goal1 ? "Done" : paid(me, 1) ? "Bring your plants" : `Pay ${money(goals[1].fee)}`)), about(goals[1]),
      h("div", { class: "notes" }, slip(money(goals[1].fee), "landlord", "Pay the Landlord:", toLord, paid(me, 1) && "PAID"),
        Object.entries(goods).map(([k, g]) => slip(`${my[k]} of ${g.quota}`, g.name, `${g.name} delivered to:`, holder(g.role) || "Not chosen yet", my[k] >= g.quota && "DONE")))),
    h("section", null, h("header", null, h("h2", null, `Goal 2: ${goals[2].title}`), h("div", { class: "sum" }, paid(me, 2) ? "Done" : `Pay ${money(goals[2].fee)}`)), about(goals[2]),
      h("div", { class: "notes" }, slip(money(goals[2].fee), "landlord", "Pay the Landlord:", toLord, paid(me, 2) && "PAID"))),
    h("section", null, h("header", null, h("h2", null, `Goal 3: ${goals[3].title}`), h("div", { class: "sum" }, boss(me) ? "You get the free plot" : paid(me, 3) ? "You have a plot" : my.stay ? "You're not moving" : place >= 0 ? `You're number ${place + 1} on the list` : "Finish Goals 1 and 2 first")), about(goals[3]),
      h("p", null, `${t.homes.given} plot${t.homes.given === 1 ? "" : "s"} given so far. ${t.homes.more ? `After the first ${t.homes.first}, the clan needs ${t.homes.more} more, which is ${money(t.homes.more * 2000)}.` : ""}`),
      !boss(me) && !paid(me, 3) && [h("p", null, h("strong", null, "Are you moving to T3?")), h("div", { class: "pick" }, [[true, "Yes, I want a plot"], [false, "No, I'm not moving"]].map(([yes, label]) => h("button", { "aria-pressed": String(yes === !my.stay), onclick: () => yes === !my.stay || send("moving", { moving: yes }) }, label))),
        h("p", { class: "soft" }, "Everyone pays Goals 1 and 2, moving or not. Anyone can rent an empty plot in our settlement, so please move if you can.")]),
    h("section", null, h("header", null, h("h2", null, "Clan progress")), h("p", null, "What we're saving for, and how close we are."),
      h("div", { class: "tracks" }, S.tracker.map((x) => track(x.title, `Paid by: ${x.from}`, x.have, x.need, money, x.research && nextUp(x.research))),
        track("Weed plants in the farm", "Brought by everyone", t.farms[0], S.plan.room, String, null),
        t.farms[1] > 0 && track("Weed plants in the second farm", "Brought as extra", t.farms[1], S.plan.room, String, null))),
    h("section", null, h("header", null, h("h2", null, "Extra you've given"), h("div", { class: "sum" }, my.lent ? `The clan owes you ${money(my.owed)}` : "Nothing yet")),
      h("p", null, my.lent ? [my.extra && `${money(my.extra)} of extra money`, my.over.weed && `${my.over.weed} extra weed plant${my.over.weed > 1 ? "s" : ""}`, my.own && "a T3 plot you paid for yourself", my.over.reagent && `${my.over.reagent} extra reagent${my.over.reagent > 1 ? "s" : ""}`].filter(Boolean).join(", ") + `. That's ${money(my.lent)} in total${my.repaid ? `, and ${money(my.repaid)} has been paid back` : ""}.`
        : "Bring more weed plants or reagents than your share, or lend the clan money after you've paid Goals 1 and 2. The clan pays you back later in the wipe, and it moves you up the T3 plot waiting list.")),
  ];
}

function boardView() {
  const t = S.score, me = S.me.id, mine = t.line.indexOf(me), early = (x) => (x.early ? { 1: "First", 0.5: "Second", 0.2: "Third" }[x.early] : "");
  const table = (heads, rows) => h("div", { class: "scroll", tabindex: 0, role: "region" }, h("table", null, h("thead", null, h("tr", null, heads.map((x) => h("th", { scope: "col" }, x)))), h("tbody", null, rows)));
  const row = (id, i, cells) => h("tr", { class: id === me ? "you" : null }, h("td", null, `${i + 1}. ${cells[0]}`), cells.slice(1).map((c) => h("td", null, c)));
  if (board === "all" && !career) fetch("/api/alltime").then(async (r) => { const d = await r.json(); if (r.ok) { career = d; if (tab === "board") draw(); } else toast(d.error); }).catch(() => toast("No connection."));
  return [
    h("section", null, h("header", null, h("h2", null, "T3 plot waiting list"), h("div", { class: "sum" }, boss(me) ? "You get the free plot" : mine >= 0 ? `You're number ${mine + 1}` : "You're not on the list yet")),
      h("p", null, `You join when you've paid Goals 1 and 2 and brought your weed plants and reagents. The member with the most points gets the next plot. Every ${money(S.plan.point)} of extra you give is 1 point, and the first three to join the list get 1, 0.5 and 0.2 bonus points.`),
      t.line.length ? table(["Player", "Points", "Extra given", "Joined the list", "Plot"], t.line.map((id, i) => { const x = score(id); return row(id, i, [nameOf(id) || "Unknown", h("strong", null, String(x.points)), money(x.lent), early(x), i < t.homes.firstLeft ? `One of the first ${t.homes.first}` : "Later"]); }))
        : h("p", { class: "panel" }, "Nobody is on the list yet."),
      t.homes.held.length > 0 && h("p", { class: "soft" }, `Already have a plot: ${t.homes.held.map((id) => nameOf(id) || "Unknown").join(", ")}.`)),
    h("section", null, h("header", null, h("h2", null, "Leaderboard")),
      h("p", null, "Waiting list points, plus 1 each for finishing Goal 1 and Goal 2, and 1 for having a role. You keep your points when the clan pays you back."),
      h("div", { class: "pick" }, [["wipe", "This wipe"], ["all", "All wipes"]].map(([k, label]) => h("button", { "aria-pressed": String(k === board), onclick: () => { board = k; draw(); } }, label))),
      board === "wipe" ? (t.rank.length ? table(["Player", "Points", "Goals", "Plants", "Reagents", "Extra money"], t.rank.map((id, i) => { const x = score(id); return row(id, i, [nameOf(id) || "Unknown", h("strong", null, String(x.total)), String(x.goals), String(x.weed), String(x.reagent), money(x.extra)]); }))
        : h("p", { class: "panel" }, "No points yet. Pay a goal or bring plants to get on the board."))
        : !career ? h("p", { class: "panel" }, "Adding up every wipe.") : career.length ? table(["Player", "Points", "Wipes played", "Goals", "Plants", "Reagents", "Extra given"], career.map((x, i) => row(x.id, i, [x.name, h("strong", null, String(x.total)), String(x.wipes), String(x.goals), String(x.plants), String(x.reagents), money(x.lent)])))
        : h("p", { class: "panel" }, "No wipes played yet.")),
  ];
}

function rolesView() {
  return [h("p", null, `Everyone can see this list. ${S.me.leader ? "You can mark research because you're a leader." : canRun("landlord") ? "You can mark research because you're the Landlord." : "Only the Landlord and leaders can mark research."}`), h("div", { class: "roles" }, Object.entries(S.plan.roles).map(([key, r]) => h("article", { class: "panel role" },
    h("header", null, h("h2", null, icon(r.name), r.name), h("strong", null, holder(key) || "Not chosen yet")), h("p", null, r.job),
    r.groups.map((g) => h("div", { class: `g-${g.key}` },
      h("h3", null, h("span", null, g.title), h("span", null, money(sum(g.items, (i) => i.cost)))),
      g.items.map((i) => h("label", { class: "tick" },
        h("input", { type: "checkbox", checked: S.research.includes(i.id), disabled: !canRun(key), onchange: (e) => send("research", { item: i.id, done: e.target.checked }) }),
        icon(i.name, "tile"), h("span", null, i.name), h("em", null, money(i.cost)))))),
    r.buys.map(([title, list]) => [h("h3", null, title), h("ul", { class: "buys" }, list.map((x) => h("li", null, x)))]))))];
}

// Who gets a T3 plot, who pays for it, and the one button that gives the next plots out.
function plotsSection(lord) {
  const T = S.score.homes, names = (ids) => ids.map((id) => nameOf(id) || "Unknown").join(", "), give = (ids) => send("payments", { goal: 3, paid: ids, unpaid: [] }).then((ok) => ok && toast("Plots given."));
  const first = `the first ${T.first === 1 ? "plot" : `${T.first} plots`}`, line = S.score.line.slice(0, T.firstLeft);
  const now = T.next.length ? (T.firstLeft ? `Goal 2 is full. Buy ${first} in game, then press the button to give them to ${names(T.next)}.` : `There's enough for ${T.next.length === 1 ? "the next plot" : `the next ${T.next.length} plots`}. Buy ${T.next.length === 1 ? "it" : "them"} in game, then press the button to give ${T.next.length === 1 ? "it" : "them"} to ${names(T.next)}.`)
    : T.firstLeft && T.short ? `${S.payments.filter((p) => p.goal === 2).length} of ${S.wipe.player_count} players have paid Goal 2, and it needs ${money(T.short)} more. When it's full, a button shows up here to give out ${first}.${line.length ? ` Right now they would go to ${names(line)}.` : ""}`
    : !T.firstLeft && T.moreGiven < T.more && S.score.line.length ? `The clan has ${money(T.cash)} of $2M for the next plot, which goes to ${names(S.score.line.slice(0, 1))}. Extra payments, weed money and meth money all add to this.`
    : T.firstLeft || T.moreGiven < T.more ? "Nobody else is on the waiting list yet. Members join it when they've paid Goals 1 and 2 and brought their weed plants and reagents." : "Everyone who is moving has a plot.";
  const rows = [["1", `${holder("landlord") || "The Landlord"}, as Landlord`, "Free with the settlement", ""],
    [`First ${T.first}`, `Top ${T.first} on the waiting list`, "Goal 2", `${T.firstGiven} of ${T.first} given`],
    [`${T.more} more`, "Everyone else who is moving", `Extra payments, weed and meth money, ${money(T.more * 2000)}`, `${T.moreGiven} of ${T.more} given`],
    [String(T.own.length), names(T.own), "Themselves, the clan pays it back later", "All given"]].filter((x, i) => (i !== 1 || T.first) && (i !== 2 || T.more) && (i !== 3 || T.own.length));
  return h("section", null, h("header", null, h("h2", null, "T3 plots"), h("div", { class: "sum" }, `For ${S.wipe.player_count} players`)),
    h("div", { class: "scroll", tabindex: 0, role: "region", "aria-label": "T3 plots" }, h("table", null, h("thead", null, h("tr", null, ["Plots", "Who gets them", "Paid by", "Status"].map((x) => h("th", { scope: "col" }, x)))), h("tbody", null, rows.map((x) => h("tr", null, x.map((c) => h("td", null, c))))))),
    (T.out > 0 || T.noRoom > 0) && h("p", { class: "soft" }, [T.out && `${T.out} member${T.out === 1 ? " isn't" : "s aren't"} moving to T3, so the clan isn't buying ${T.out === 1 ? "that plot" : "those plots"}.`, T.noRoom && `There's no room for ${T.noRoom} member${T.noRoom === 1 ? "" : "s"}, because the settlement is full.`].filter(Boolean).join(" ")),
    h("p", null, T.given && T.empty ? `${T.empty} of our ${T.spots} spots are empty right now. Anyone outside the clan can rent them, so fill them quickly.`
      : T.emptyLater ? `Our settlement has ${T.spots} spots. When everyone has moved, ${T.emptyLater} will still be empty, and anyone outside the clan can rent ${T.emptyLater === 1 ? "it" : "them"}.` : T.given ? "The clan has filled every spot." : `Our settlement has ${T.spots} spots, and the clan will fill them all.`),
    h("div", { class: "panel ready" }, h("p", null, now), lord && T.next.length > 0 && h("button", { class: "btn main", onclick: () => give(T.next) }, T.next.length === 1 ? `Give the plot to ${names(T.next)}` : `Give these ${T.next.length} plots`)),
    lord && (() => {
      const can = S.players.filter((p) => !boss(p.id) && !paid(p.id, 3) && paid(p.id, 1) && paid(p.id, 2)), pick = h("select", { "aria-label": "Who paid for their own plot" }, can.map((p) => h("option", { value: p.id }, p.name)));
      return h("div", { class: "own" }, h("h3", null, "Someone paid for their own plot"), h("p", null, "They give the Landlord $2M for it. It counts as extra money, so they get points and the clan pays it back later."),
        can.length ? h("div", { class: "row" }, pick, h("button", { class: "btn", onclick: () => confirm(`Did ${nameOf(pick.value)} pay $2M for their own T3 plot?`) && send("ownplot", { player: pick.value }).then((ok) => ok && toast("Saved.")) }, "Record $2M")) : h("p", { class: "soft" }, "Members show up here once they've paid Goals 1 and 2."));
    })(),
    lord && h("details", null, h("summary", null, "Give a plot out of turn"), (() => {
      const pick = h("select", null, S.players.filter((p) => !boss(p.id) && !paid(p.id, 3)).map((p) => h("option", { value: p.id }, p.name)));
      return h("div", { class: "row" }, pick, h("button", { class: "btn", onclick: () => pick.value && confirm(`Give ${nameOf(pick.value)} a T3 plot, even if it isn't their turn?`) && give([pick.value]) }, "Give plot"));
    })()));
}

function paymentsView() {
  const { goals, goods, roles } = S.plan, lord = canRun("landlord"), t = S.score;
  if (!S.players.length) return h("p", { class: "panel" }, "No players yet. People appear here after they press the button in #playing-the-wipe.");
  const kinds = Object.entries(goods), can = [lord && "mark payments and add extra money", kinds.some(([, g]) => canRun(g.role)) && "log plants or reagents"].filter(Boolean);
  const T = t.homes, small = (label, id, run) => h("button", { class: "link dark tiny", "aria-label": `${label}: ${nameOf(id)}`, onclick: run }, label);
  const spot = (id) => { const at = t.line.indexOf(id); return paid(id, 3) ? (score(id).own ? "Own plot" : "Has a plot") : boss(id) ? "Free plot" : score(id).stay ? (score(id).finished ? "Entitled, not moving" : "Not moving") : at < 0 ? "Not on list" : at < T.firstLeft ? `#${at + 1}, clan pays` : `#${at + 1}, waiting`; };
  const plot = (p) => h("td", null, h("span", { class: `spot ${paid(p.id, 3) ? "yes" : "no"}` }, spot(p.id)),
    lord && !boss(p.id) && (paid(p.id, 3) ? small("Undo", p.id, () => send("payment", { player: p.id, goal: 3, paid: false })) : small(score(p.id).stay ? "Set as moving" : "Set as not moving", p.id, () => send("moving", { player: p.id, moving: !!score(p.id).stay }))));
  const tick = (p, k) => h("td", null, lord ? h("input", { type: "checkbox", checked: paid(p.id, k), "aria-label": `${p.name} paid Goal ${k}`, onchange: (e) => send("payment", { player: p.id, goal: k, paid: e.target.checked }) })
    : h("span", { class: paid(p.id, k) ? "yes" : "no" }, paid(p.id, k) ? "Paid" : "Owes"));
  const cash = (p, action, amount, title, help) => h("td", null, h("div", { class: "step" }, h("span", null, money(amount)), lord && h("button", { "aria-label": `${title} ${p.name}`, onclick: () => addMoney(action, p.id, `${title} ${p.name}`, help) }, "+")));
  const count = (k) => String(S.payments.filter((p) => p.goal === k).length);
  return [
    h("p", null, can.length ? `You can ${can.join(", and ")}.` : "After you pay the Landlord, they mark you as paid here."),
    h("div", { class: "scroll", tabindex: 0, role: "region", "aria-label": "Payments" }, h("table", null,
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "Player"), h("th", { scope: "col" }, "Goal 1", h("small", null, money(goals[1].fee))),
        kinds.map(([, g]) => h("th", { scope: "col" }, g.name, h("small", null, `${g.quota} each, to ${roles[g.role].name}`))),
        [2, 3].map((k) => h("th", { scope: "col" }, k === 3 ? "T3 plot" : "Goal 2", h("small", null, k === 3 ? `${T.given} given` : money(goals[k].fee)))),
        ["Extra money", "Paid back", "Still owed"].map((x) => h("th", { scope: "col" }, x)))),
      h("tbody", null, S.players.map((p) => { const x = score(p.id); return h("tr", { class: p.id === S.me.id ? "you" : null },
        h("td", null, p.name, !p.playing && h("small", { class: "soft" }, " (not playing)")), tick(p, 1),
        kinds.map(([kind, g]) => { const set = (q) => send("goods", { player: p.id, kind, qty: q });
          return h("td", null, h("div", { class: x[kind] >= g.quota ? "step full" : "step" },
            canRun(g.role) && h("button", { "aria-label": `Remove one from ${p.name}, ${g.name}`, disabled: !x[kind], onclick: () => set(x[kind] - 1) }, "−"), h("span", null, String(x[kind])),
            canRun(g.role) && h("button", { "aria-label": `Add one for ${p.name}, ${g.name}`, onclick: () => set(x[kind] + 1) }, "+"))); }),
        tick(p, 2), plot(p), cash(p, "extra", x.extra, "Extra money from", "How much extra did they give?"), cash(p, "repay", x.repaid, "Pay back", "How much did the clan pay back?"), h("td", null, money(x.owed))); }),
        h("tr", null, [h("strong", null, "Total"), count(1), ...kinds.map(([k]) => String(sum(S.players, (p) => score(p.id)[k]))), count(2), count(3), money(sum(S.players, (p) => score(p.id).extra)), money(sum(S.players, (p) => score(p.id).repaid)), money(t.owed)].map((x) => h("td", null, h("strong", null, x))))))),
    plotsSection(lord),
    h("section", null, h("header", null, h("h2", null, "Money from the farms")),
      h("p", null, "What the Weed and Meth players have handed to the Landlord from selling weed and meth. It belongs to the clan, so it isn't paid back. Extra money, in the table above, is a member's own money and is paid back."),
      h("div", { class: "scroll", tabindex: 0, role: "region", "aria-label": "Money from the farms" }, h("table", null, h("thead", null, h("tr", null, ["Player", "Handed in", "What it pays for"].map((x) => h("th", { scope: "col" }, x)))),
        h("tbody", null, ["weed", "meth"].flatMap((crop) => { const ids = [...new Set([S.assignments[crop], ...Object.values(t.people).filter((x) => x[`${crop}cash`] > 0).map((x) => x.id)])].filter((id, i, all) => id || all.length === 1);
          return ids.map((id) => h("tr", null, h("td", null, id ? nameOf(id) || "Unknown" : "Not chosen yet", h("small", { class: "soft" }, ` ${roles[crop].name}`)),
            h("td", null, h("div", { class: "step" }, h("span", null, money(id ? score(id)[`${crop}cash`] || 0 : 0)), lord && id && h("button", { "aria-label": `Add ${crop} money from ${nameOf(id)}`, onclick: () => addFarm(crop, id) }, "+"))),
            h("td", null, crop === "meth" ? "T3 settlement, then more T3 plots" : t.defence >= S.plan.defence ? "T3 settlement, because the defences are fully paid for" : `Weed farm defences, ${money(t.defence)} of ${money(S.plan.defence)}. Then T3`))); }))))),
  ];
}

function leadersView() {
  const w = S.wipe;
  const local = w?.starts_at ? new Date(w.starts_at - new Date(w.starts_at).getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : "";
  const name = h("input", { value: w?.name || "", maxlength: 80, required: true });
  const start = h("input", { type: "datetime-local", value: local });
  const signed = S.players.filter((p) => p.playing).length, need = S.uids.filter((u) => u.status === "missing").length;
  const count = h("input", { type: "number", min: 1, max: S.plan.max, step: 1, required: true, inputmode: "numeric", value: String(w?.player_count || signed || 10) });
  const most = (c) => 9 * Math.ceil(c / 20), usual = (c) => Math.min(3, c - 1);
  const plots = h("input", { type: "number", min: 0, max: most(S.plan.max), step: 1, required: true, inputmode: "numeric", value: String(w ? w.t3_plots : usual(+count.value)) });
  const save = async (fresh) => {
    if (!name.value.trim()) return toast("Enter the server name.");
    if (!count.checkValidity()) return toast(`Enter a number of players from 1 to ${S.plan.max}.`);
    if (!plots.checkValidity()) return toast("Enter how many T3 plots to buy with the settlement.");
    if (fresh && w && !confirm("Start a new wipe? Payments, plants, research and roles all start again from zero. This wipe stays on the all-time leaderboard.")) return;
    if (!fresh && (+count.value !== w.player_count || +plots.value !== w.t3_plots) && S.payments.some((p) => p.goal < 3) && !confirm("People have already paid at the old fees. Those payments stay as they are, and new ones use the new fees. Change it?")) return;
    if (await send("wipe", { name: name.value, starts: start.value ? +new Date(start.value) : null, count: +count.value, plots: +plots.value, fresh })) toast(fresh ? "New wipe started." : "Details saved.");
  };
  return [
    h("section", null, h("header", null, h("h2", null, "This wipe")), h("form", { onsubmit: (e) => { e.preventDefault(); save(!w); } },
      h("label", null, "Server name", name), h("label", null, "Start time (your time zone)", start), h("label", null, "How many players?", h("small", null, `The fees are split between this many people, from 1 to ${S.plan.max}. ${signed} signed up so far.`), count),
      signed > 0 && signed !== w?.player_count && h("button", { type: "button", class: "btn", onclick: () => { count.value = String(signed); } }, `Use ${signed}`),
      h("label", null, "T3 plots to buy with the settlement", h("small", null, "The clan moves when it can afford the settlement and this many plots. Each plot adds $2M to Goal 2, so set this before people pay."), plots),
      h("div", { class: "row" }, h("button", { class: "btn main" }, w ? "Save details" : "Start wipe"), w && h("button", { type: "button", class: "btn warn", onclick: () => save(true) }, "Start a new wipe")))),
    w && h("section", null, h("header", null, h("h2", null, "Who does what")),
      h("p", null, `${S.players.filter((p) => p.playing).length} people have the Current Wipe role. The list updates every 5 minutes.`),
      h("div", { class: "assign" }, Object.entries(S.plan.roles).map(([key, r]) => {
        const s = h("select", { onchange: (e) => send("assign", { role: key, player: e.target.value || null }) },
          h("option", { value: "" }, "Not chosen yet"), S.players.map((p) => h("option", { value: p.id }, p.name)));
        s.value = S.assignments[key] || "";
        return h("label", null, r.name, s);
      })), h("p"), h("button", { class: "btn", onclick: async () => { if (await send("sync", {})) toast("Player list refreshed."); } }, "Refresh player list")),
    h("section", null, h("header", null, h("h2", null, "UIDs")),
      h("p", null, need ? `${need} of ${signed} players this wipe still ${need === 1 ? "needs" : "need"} to add a UID. They can add it under My UID here, or type /uid in Discord. You can also add it for them.`
        : signed ? `All ${signed} players this wipe are ready.` : "Nobody has signed up for this wipe yet."),
      !S.uidPosting && h("p", null, "UIDs from new applications aren't being read. That needs the accepted applications channel and the UID channel in Setup."),
      h("div", { class: "scroll" }, h("table", null, h("thead", null, h("tr", null, ["Discord", "UID", "Rob Run name", "Status", ""].map((t) => h("th", { scope: "col" }, t)))),
        h("tbody", null, S.uids.map((u) => h("tr", null, h("td", null, u.name || "Unknown"), h("td", null, u.uid || ""), h("td", null, u.rob_name || ""),
          h("td", null, h("span", { class: { missing: "warn", ready: "yes" }[u.status] || "no" }, { missing: "Needs UID", ready: "Ready", out: "Not playing", posted: "Not a member yet", duplicate: "UID already used", unreadable: "Couldn't read the application" }[u.status] || u.status)),
          h("td", null, u.id && h("button", { class: "link dark", "aria-label": `${u.uid ? "Change" : "Add"} UID for ${u.name}`, onclick: () => editUid(u) }, u.uid ? "Change" : "Add")))))))),
    h("section", null, h("header", null, h("h2", null, "Recent changes")),
      S.activity.length ? h("ul", { class: "log" }, S.activity.map((a) => h("li", null, h("strong", null, a.actor), ` ${a.text}`, h("time", null, when(a.at))))) : h("p", { class: "soft" }, "Changes show up here with the name of whoever made them.")),
  ];
}

const USES = {
  accepted_channel: ["Accepted applications", "read", "A private channel holding only applications you've accepted.", /accepted/],
  uid_channel: ["UIDs", "write", "Where the UID table and \"has joined\" messages go. The bot keeps the table up to date.", /uid/],
  board_channel: ["Clan board", "write", "A live board with buttons for everything.", /payment|board/],
  goals_channel: ["Goals and rules", "write", "The bot posts the goals and rules here, and keeps them up to date.", /goals/],
  roles_channel: ["Roles", "write", "The bot posts the roles here, and keeps them up to date.", /roles/],
};
function setupView() {
  if (!setup) { fetch("/api/setup").then(async (r) => { const d = await r.json(); if (r.ok) { setup = d; if (tab === "setup") draw(); } else toast(d.error); }).catch(() => toast("No connection.")); return h("p", { class: "panel" }, "Asking Discord for your roles and channels."); }
  const find = (list, re) => list.find((x) => re.test(x.name.toLowerCase()))?.id || "";
  const choose = (list, value, prefix) => { const s = h("select", null, h("option", { value: "" }, "Not chosen yet"), list.map((x) => h("option", { value: x.id }, prefix + x.name))); s.value = value || ""; return s; };
  const now = setup.now, first = !S.ready;
  const member = choose(setup.roles, now.member_role || find(setup.roles, /^\W*member\W*$/), "@"), wipe = choose(setup.roles, now.wipe_role || find(setup.roles, /current wipe/), "@");
  const leaders = setup.roles.map((x) => h("label", { class: "tick" }, h("input", { type: "checkbox", value: x.id, checked: first ? /admin|moderator|owner/.test(x.name.toLowerCase()) : now.leader_roles.includes(x.id) }), h("span", null, `@${x.name}`)));
  const channels = Object.entries(USES).map(([key, [label, need, help, re]]) => {
    const s = choose(setup.channels, now[key] || find(setup.channels, re), "#"), note = h("p", { role: "status" });
    const check = () => { const c = setup.channels.find((x) => x.id === s.value), lacks = c?.[need] || [];
      note.className = !c ? "soft" : lacks.length ? "fix" : "good";
      note.textContent = !c ? "Leave this empty to turn it off." : lacks.length ? `Give the Goblin Den bot these in #${c.name}: ${lacks.join(", ")}.` : `The bot can use #${c.name}.`; };
    s.addEventListener("change", check); check();
    return { key, s, el: h("div", null, h("label", null, label, h("small", null, help), s), note) };
  });
  const save = async (e) => {
    e.preventDefault();
    const d = await send("setup", { member_role: member.value, wipe_role: wipe.value, leader_roles: leaders.map((l) => l.querySelector("input")).filter((x) => x.checked).map((x) => x.value), ...Object.fromEntries(channels.map((c) => [c.key, c.s.value])) });
    if (d) toast(d.problem || "Saved. Discord is connected.");
  };
  return h("section", null, h("header", null, h("h2", null, "Connect Discord")),
    h("p", null, "Check these guesses, then save. Saving also adds the commands and buttons to your server."),
    h("form", { class: "wide", onsubmit: save },
      h("label", null, "Who can log in", member), h("label", null, "Who is playing this wipe", wipe),
      h("fieldset", null, h("legend", null, "Who can change everything"), leaders),
      channels.map((c) => c.el),
      h("div", { class: "row" }, h("button", { class: "btn main" }, "Save"), h("button", { type: "button", class: "btn", onclick: () => { setup = null; draw(); } }, "Check permissions again"))));
}

const GUIDE = [
  ["Everyone", [
    ["See what you owe, and what the clan owes you", "Press What do I owe?, or type /owe", "Goals"],
    ["See the T3 plot waiting list", "Press T3 waiting list, or type /waitlist", "Leaderboard"],
    ["See who has helped most", "Press Leaderboard, or type /leaderboard", "Leaderboard"],
    ["See the goals, roles and rules", "Press See the plan, or type /plan", "Goals, Roles and Rules"],
    ["Add or change your Rob Run UID", "Press My UID, or type /uid", "My UID"],
    ["Join or leave this wipe", "Press the button in #playing-the-wipe", "Only in Discord"]]],
  ["Landlord", [
    ["Mark who has paid, and who has a T3 plot", "Press Mark payments, or type /payments", "Payments"],
    ["Add extra money, or pay someone back", "Press Extra money, or type /extra", "Payments, the + buttons"],
    ["Add money from the Weed or Meth player", "Press Extra money, then Weed money or Meth money", "Payments, at the bottom"],
    ["Mark finished research", "Press Mark research, or type /research", "Roles"]]],
  ["Weed and Meth", [["Log weed plants and reagents", "Press Log plants, or type /plants", "Payments"]]],
  ["Leaders", [
    ["Choose who has each role", "Press Leader tools, then Choose roles", "Leaders"],
    ["Change the server, players or T3 plots needed", "Press Leader tools, then Change wipe or T3 plots", "Leaders"],
    ["Start a new wipe", "Press Leader tools, then Start a new wipe", "Leaders"],
    ["Refresh the player list", "Press Leader tools, then Refresh player list", "Leaders"],
    ["See who still needs to add a UID, and recent changes", "Press Leader tools, then UIDs or Recent changes", "Leaders"],
    ["Post the board again", "Type /board", "Only in Discord"]]],
  ["Server owner", [["Change which roles and channels are used", "Type /setup", "Setup"]]],
];
function helpView() {
  return [h("p", null, "Use Discord or this site, whichever you like. Both show the same thing, and a change in one shows up in the other."),
    GUIDE.map(([who, rows]) => h("section", null, h("header", null, h("h2", null, who)), h("div", { class: "scroll guide", tabindex: 0, role: "region", "aria-label": who }, h("table", null,
      h("thead", null, h("tr", null, ["What you want to do", "In Discord", "On this site"].map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", null, rows.map((x) => h("tr", null, x.map((t) => h("td", null, t)))))))))];
}

const rulesView = () => S.plan.rules.map(([title, lines]) => h("section", null, h("header", null, h("h2", null, title)), h("ul", { class: "rules" }, lines.map((x) => h("li", { class: /^\d\.|:$/.test(x) ? "num" : null }, x)))));

const TABS = { goals: ["Goals", goalsView], board: ["Leaderboard", boardView], roles: ["Roles", rolesView], payments: ["Payments", paymentsView], rules: ["Rules", rulesView], uid: ["My UID", uidView], leaders: ["Leaders", leadersView], setup: ["Setup", setupView], help: ["Help", helpView] };
const allowed = (k) => (k === "setup" ? S.me.owner : k !== "leaders" || S.me.leader);
function draw() {
  if (!TABS[tab] || !allowed(tab)) tab = "goals";
  if (S.me.owner && !S.ready && tab !== "help") tab = "setup";
  const plain = ["leaders", "setup", "help", "rules", "uid"].includes(tab);
  const w = S.wipe, scroll = document.querySelector(".scroll")?.scrollLeft;
  const body = !w && !plain ? h("p", { class: "panel" }, S.me.leader ? "No wipe yet. Open Leaders to start one." : "No wipe has started yet. A leader will set it up.") : TABS[tab][1]();
  app.replaceChildren(
    h("div", { class: "top" }, h("div", { class: "in" },
      h("div", { class: "bar" }, h("img", { src: "/goblin.svg", alt: "", width: 48, height: 32 }), h("h1", null, "The Goblin Den"), h("span", null, S.me.name),
        h("button", { class: "link", onclick: async () => { await fetch("/auth/logout", { method: "POST" }); door(); } }, "Log out")),
      h("nav", null, Object.entries(TABS).filter(([k]) => allowed(k)).map(([k, [t]]) =>
        h("button", { "aria-current": k === tab ? "page" : null, onclick: () => { tab = k; history.replaceState(null, "", `#${k}`); draw(); scrollTo(0, 0); } }, t))))),
    h("main", null, !S.me.uid && tab !== "uid" && tab !== "setup" && h("p", { class: "panel ready" }, "We don't have your Rob Run UID yet. ", h("button", { class: "link dark", onclick: () => { tab = "uid"; history.replaceState(null, "", "#uid"); draw(); scrollTo(0, 0); } }, "Add it now")), w && !plain && h("div", { class: "server" }, h("h2", null, w.name), w.starts_at && h("span", null, `${w.starts_at > Date.now() ? "Starts" : "Started"} ${when(w.starts_at)}`), w.ends_at && h("span", null, `${w.ends_at > Date.now() ? "Ends" : "Ended"} ${when(w.ends_at)}`), h("span", null, `Players this wipe: ${w.player_count}`)), ...[body].flat(9).filter(Boolean)));
  const box = document.querySelector(".scroll");
  if (box && scroll) box.scrollLeft = scroll;
}

async function load(first) {
  try {
    const res = await fetch("/api/state");
    const data = await res.json();
    if (res.ok) { S = data; career = null; draw(); }
    else if (res.status === 401) door(first);
    else if (res.status === 403) door("member");
    else if (data.error === "setup") door("setup");
    else if (S) toast(data.error); else door("discord");
  } catch { S ? toast("No connection.") : door("discord"); }
}
const error = new URLSearchParams(location.search).get("error");
if (error) history.replaceState(null, "", "/");
await load(error);
// Pick up other people's changes when you come back to the page.
document.addEventListener("visibilitychange", () => { if (!document.hidden && S && !busy && !document.querySelector("dialog") && !["leaders", "setup", "uid"].includes(tab)) load(); });
