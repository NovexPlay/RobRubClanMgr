// Everything people can do from inside Discord: the live board, its buttons, and the commands.
import { ROLES, GOAL_KEYS, GOODS, MAX_PLAYERS, ROOM, DEFENCE, AIM, POINT, maxPlots, defaultPlots } from "./plan.js";
import { HttpError, allTime, setupInfo, bot, access, ownerId, UPSERT, latestWipe, state, run, leaderOnly, saveSetting } from "./index.js";

const money = (k) => (!k ? "$0" : k >= 1000 ? `$${+(k / 1000).toFixed(3)}M` : `$${k}k`);
const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
const at = (id) => `<@${id}>`;
const roleOpt = (name, description) => ({ type: 8, name, description }), channelOpt = (name, description) => ({ type: 7, name, description, channel_types: [0, 5] });

export const COMMANDS = [
  { name: "help", description: "How to do everything, in Discord or on the site" },
  { name: "owe", description: "See what you still owe, and what the clan owes you" },
  { name: "waitlist", description: "See the T3 plot waiting list, and your place on it" },
  { name: "leaderboard", description: "See who has helped the clan most" },
  { name: "plan", description: "See the goals, the roles and the rules" },
  { name: "uid", description: "Add or change your Rob Run UID" },
  { name: "payments", description: "Landlord: mark who has paid, and who has a T3 plot" },
  { name: "extra", description: "Landlord: add extra money, pay someone back, or add weed and meth money" },
  { name: "plants", description: "Weed and Meth: log weed plants and reagents" },
  { name: "research", description: "Landlord: mark finished research" },
  { name: "leaders", description: "Leaders: roles, wipe details, T3 plots, new wipe, players, UIDs and recent changes" },
  { name: "board", description: "Leaders: post a new copy of the clan board" },
  { name: "setup", description: "Server owner: change which roles and channels are used", options: [
    roleOpt("member", "Who can log in"), roleOpt("playing", "Who is playing this wipe"), roleOpt("add_leader", "A role that can change everything"), roleOpt("remove_leader", "Take leader rights from a role"),
    channelOpt("accepted", "Only accepted applications"), channelOpt("uid", "Where new UIDs are posted"), channelOpt("board", "Where the clan board lives"),
    channelOpt("goals", "The bot posts the goals and rules here"), channelOpt("roles", "The bot posts the roles here")] },
];
const VERSION = "16"; // raise this when COMMANDS or the messages the bot posts change

async function sendCommands(env) {
  const res = await bot(env, `/applications/${env.DISCORD_CLIENT_ID}/guilds/${env.GUILD_ID}/commands`, { method: "PUT", body: JSON.stringify(COMMANDS.map((c) => ({ ...c, type: 1 }))) });
  if (res.ok) await saveSetting(env, "commands", VERSION);
  return res.ok;
}
// After an update to this site, brings the commands and board in Discord up to date by itself.
export async function refreshCommands(env) {
  if (!env.VERIFY_KEY || env.COMMANDS_VERSION === VERSION) return;
  if (!(await sendCommands(env))) throw new Error("Updating the commands failed");
  await updateBoard(env);
}

// Points Discord at this site and adds the commands to our server.
export async function connect(env, origin) {
  const me = await bot(env, "/applications/@me");
  if (!me.ok) throw new HttpError(503, "Discord didn't answer. Try again in a minute.");
  await saveSetting(env, "verify_key", (await me.json()).verify_key); // needed before Discord tests the address
  if (!(await sendCommands(env))) throw new HttpError(503, "Saved, but Discord refused the commands. Add the bot to your server again using its invite link.");
  const link = await bot(env, "/applications/@me", { method: "PATCH", body: JSON.stringify({ interactions_endpoint_url: `${origin}/discord` }) });
  if (!link.ok) throw new HttpError(503, "Saved, but Discord couldn't connect its buttons to this site. Press Save again in a minute.");
}

/* ---------- the live board ---------- */

const button = (custom_id, label, style = 2) => ({ type: 2, style, custom_id, label });
const rowOf = (...components) => ({ type: 1, components });
const bar = (have, need) => { const n = Math.min(10, Math.floor((have / need) * 10)); return "🟩".repeat(n) + "⬛".repeat(10 - n); };

const pts = (x) => `${x} point${x === 1 ? "" : "s"}`;
const landlord = (s) => (s.assignments.landlord ? at(s.assignments.landlord) : "the Landlord (not chosen yet)");
const crowd = (list) => list.slice(0, 15).map((p) => at(p.id)).join(" ") + (list.length > 15 ? ` and ${list.length - 15} more` : "");
const lineRow = (s, id, i) => { const x = s.score.people[id]; return `${i + 1}. ${at(id)} ${pts(x.points)}`; };
// Where the T3 plots stand, in a few lines.
const plotText = (s) => { const x = s.score.homes; return [`**First ${x.first} plots:** ${x.firstGiven} of ${x.first} given, paid by Goal 2`, ...(x.more ? [`**Then ${x.more} more:** ${x.moreGiven} given. ${money(Math.min(x.fund, x.more * 2000))} of ${money(x.more * 2000)} saved from extra payments, weed and meth money`] : []),
  ...(x.own.length ? [`**Paid for their own:** ${crowd(x.own.map((id) => ({ id })))}`] : []),
  ...(x.noRoom ? [`**No room for:** ${x.noRoom}, because the settlement is full`] : []), ...(x.out ? [`**Not moving to T3:** ${x.out}`] : []),
  x.given || x.emptyLater ? `⚠️ ${x.given ? `${x.empty} of ${x.spots} spots are empty` : `${x.emptyLater} of ${x.spots} spots will be empty when everyone has moved`}. Anyone outside the clan can rent them.` : "",
  x.next.length ? `🏠 **${x.firstLeft ? "Goal 2 is full. Buy the plots and give them to" : "Next plot goes to"}:** ${crowd(x.next.map((id) => ({ id })))}` : x.firstLeft && x.short ? `${s.payments.filter((p) => p.goal === 2).length} of ${s.wipe.player_count} players have paid Goal 2. It needs ${money(x.short)} more before the first plots are given`
    : !x.firstLeft && x.moreGiven < x.more && s.score.line.length ? `Next plot: ${money(x.cash)} of $2M saved. It goes to ${at(s.score.line[0])}` : ""].filter(Boolean).join("\n"); };
const SHUT = { allowed_mentions: { parse: [] } };

const howTo = (site) => `**How to use this:** press a button below. Only you can see the answer.${site ? ` Or [open the site](${site}) and log in with Discord.` : ""}`;
export function boardMessage(s, site) {
  const buttons = [rowOf(button("owe", "What do I owe?", 1), button("line", "T3 waiting list"), button("rank", "Leaderboard"), button("plan", "See the plan"), button("help", "Help")),
    rowOf(button("pay", "Mark payments"), button("stock", "Log plants"), button("extra", "Extra money"), button("research", "Mark research"), button("leaders", "Leader tools")),
    rowOf(button("uid", "My UID"), ...(site ? [{ type: 2, style: 5, label: "Open the site", url: site }] : []))];
  if (!s.wipe) return { embeds: [{ title: "💰 The Goblin Den", color: 0x1c463c, description: `No wipe is running right now. A leader can start one with **Leader tools**.\n\n${howTo(site)}` }], components: buttons, ...SHUT };
  const c = s.wipe.player_count, t = s.score, players = s.players.filter((p) => p.playing);
  const owes = (k) => players.filter((p) => !s.payments.some((x) => x.id === p.id && x.goal === k));
  const track = Object.fromEntries(s.tracker.map((x) => [x.key, x])), next = (x) => (x.research.next ? `Research: ${x.research.done} of ${x.research.total} done. Next: ${x.research.next}` : "✅ All research is done");
  const goal = (k, got) => { const left = owes(k), g = s.plan.goals[k];
    return { name: `Goal ${k}: ${g.title}, ${money(g.fee)} each`, value: `${bar(got, g.pot)} ${money(got)} of ${money(g.pot)}\n${next(track[`goal${k}`])}\n${!players.length ? "No players yet" : left.length ? `Still to pay: ${crowd(left)}` : "✅ Everyone has paid"}` }; };
  const time = (ms, how) => `<t:${Math.floor(ms / 1000)}:${how}>`, starts = s.wipe.starts_at ? `**Start:** ${time(s.wipe.starts_at, "F")}\n**End:** ${time(s.wipe.ends_at, "F")} (${time(s.wipe.ends_at, "R")})\n` : "";
  return {
    embeds: [{ title: `💰 ${s.wipe.name}`.slice(0, 250), color: 0x1c463c,
      description: `${starts}**Players this wipe:** ${c} (${players.length} signed up so far)\n**Pay:** ${landlord(s)}${t.ready ? "\n\n🏠 **We have enough. Time to buy the T3 settlement!**" : t.almost ? `\n\n🏠 **We can afford the settlement.** We need ${money(s.plan.goals[2].pot - t.saved)} more for the first ${s.wipe.t3_plots === 1 ? "plot" : `${s.wipe.t3_plots} plots`}.` : ""}\n\n${howTo(site)}`,
      fields: [
        goal(1, t.goal1), goal(2, Math.min(t.saved, s.plan.goals[2].pot)),
        { name: "Goal 3: More T3 plots", value: plotText(s) },
        { name: "🌿 Weed farm", value: `${bar(t.farms[0], ROOM)} ${t.farms[0]} of ${ROOM} plants${t.farms[1] ? `\nSecond farm: ${bar(t.farms[1], ROOM)} ${t.farms[1]} of ${ROOM} plants` : ""}` },
        { name: "🔒 Weed farm defences, paid by weed money", value: `${bar(t.defence, DEFENCE)} ${money(t.defence)} of ${money(DEFENCE)}\n${next(track.defence)}${t.defence >= DEFENCE ? "\n✅ Fully paid for. Weed money now goes to the T3 settlement." : ""}` },
        { name: "🧪 Reagents", value: `${t.reagents} of ${GOODS.reagent.quota[c] * c}` },
        { name: "🏆 T3 plot waiting list", value: t.line.length ? t.line.slice(0, 5).map((id, i) => lineRow(s, id, i)).join("\n") : "Nobody yet. You join when you've paid Goals 1 and 2 and brought your weed plants and reagents." },
        ...(t.owed ? [{ name: "💵 The clan owes members", value: money(t.owed) }] : []),
      ], footer: { text: "Updates by itself when something changes here or on the site" } }],
    components: buttons, ...SHUT,
  };
}

/* ---------- the plan, kept up to date in #goals and #roles ---------- */

const who = (s, r) => (s.assignments?.[r] ? ` (${at(s.assignments[r])})` : "");
const feeNote = (s) => (s.wipe ? `**Players this wipe:** ${s.wipe.player_count}. The fees update by themselves if that changes.`
  : "**No wipe has started yet.** These fees are an example for 10 players. They update by themselves when a leader starts the wipe.");
function goalText(s, k) {
  const g = s.plan.goals[k];
  const goods = Object.values(s.plan.goods).map((x) => `${x.quota} ${x.quota === 1 ? x.one : x.name.toLowerCase()} to the ${ROLES[x.role].name} player${who(s, x.role)}`).join(", and ");
  return [`**Goal ${k}: ${g.title}**`, ...(g.choice ? [] : [`💵 **You pay:** ${money(g.fee)} to the Landlord${who(s, "landlord")}`]), ...(k === 1 ? [`🌿 **You bring:** ${goods}`] : []),
    ...g.notes.map((x) => `• ${x}`)].join("\n");
}
const rulesText = (s) => s.plan.rules.map(([title, lines]) => `**${title}**\n${lines.map((x) => (/^\d\.|:$/.test(x) ? x : `• ${x}`)).join("\n")}`).join("\n\n");
function roleText(s, r) {
  const x = s.plan.roles[r];
  const groups = x.groups.map((g) => `**${g.title} (${money(sum(g.items, (i) => i.cost))})**\n${g.items.map((i) => `${s.research?.includes(i.id) ? "✅" : "▫️"} ${i.name} ${money(i.cost)}`).join("\n")}`);
  const buys = x.buys.map(([title, list]) => `**${title}**\n${list.map((y) => `• ${y}`).join("\n")}`);
  return [`${s.assignments?.[r] ? at(s.assignments[r]) : "Not chosen yet"}\n${x.job}`, ...groups, ...buys].join("\n\n");
}
// Sits on top of both posts, so nobody has to ask how any of this works.
const intro = (env, what) => ({ title: "👋 How to use The Goblin Den", color: 0xc8963a, ...(env.SITE_URL ? { url: env.SITE_URL } : {}), description: `See what you owe, who has paid and who gets the next T3 plot. Use it in Discord or on the site. Both always match.

**In Discord**
${env.BOARD_CHANNEL_ID ? `• Go to <#${env.BOARD_CHANNEL_ID}> and press **What do I owe?**\n` : ""}• Or type \`/owe\` in any channel. Type \`/help\` to see everything you can do.
• Only you can see the answers.
• Haven't given us your Rob Run UID? Type \`/uid\`.

**On the site**
• ${env.SITE_URL ? `[Open The Goblin Den](${env.SITE_URL})` : "Open the site"} and press **Log in with Discord**. You need the Member role.

${what} The bot keeps this post up to date.` });
export const goalsMessage = (s, env) => ({ content: "", embeds: [
  intro(env, "Goals and rules are below. What gets researched and bought is listed under Roles."),
  { title: "💰 Our goals", color: 0x1c463c, description: `${AIM}\n\n${feeNote(s)}\n\n${[1, 2, 3].map((k) => goalText(s, k)).join("\n\n")}` },
  { title: "📜 Rules", color: 0xc8963a, description: rulesText(s) }], ...SHUT });
export const rolesMessage = (s, env) => ({ content: "", embeds: [intro(env, "Roles are below. ✅ means the research is done."), ...Object.entries(ROLES).map(([r, x]) => ({ title: `${{ landlord: "🏠", weed: "🌿", meth: "🧪" }[r]} ${x.name}`, color: 0x1c463c, description: roleText(s, r) }))], ...SHUT });

// Everyone's UID in one table. Members without one are named underneath if they're playing this wipe.
async function uidMessage(env) {
  const list = (await env.DB.prepare(`SELECT p.discord_id AS id, p.name, p.is_playing AS playing, u.uid, u.rob_name FROM people p LEFT JOIN uids u ON u.discord_id=p.discord_id AND u.status='posted'
    WHERE p.is_member=1 GROUP BY p.discord_id ORDER BY p.name COLLATE NOCASE`).all()).results;
  const have = list.filter((p) => p.uid), need = list.filter((p) => !p.uid && p.playing), cut = (t) => [...String(t || "").replace(/[`|\n]/g, "")].slice(0, 14).join("");
  const rows = [["UID", "Rob Run name", "Discord"], ...have.map((p) => [p.uid, cut(p.rob_name), cut(p.name)])];
  const wide = [0, 1].map((k) => Math.max(...rows.map((r) => r[k].length))), lines = rows.map((r) => `${r[0].padEnd(wide[0])} | ${r[1].padEnd(wide[1])} | ${r[2]}`);
  lines.splice(1, 0, "-".repeat(wide[0] + wide[1] + 13));
  let shown = lines.length;
  while (lines.slice(0, shown).join("\n").length > 3000) shown--;
  const text = have.length ? `\`\`\`\n${lines.slice(0, shown).join("\n")}\n\`\`\`${shown < lines.length ? `\nAnd ${lines.length - shown} more on the site, under Leaders.` : ""}` : "No UIDs yet.";
  return { content: "", embeds: [{ title: `🆔 Clan UIDs (${have.length})`, color: 0x1c463c, description: `${text}${need.length ? `\n**Playing this wipe, still need a UID:** ${crowd(need)}` : ""}\n\nAdd or change yours with \`/uid\`. This table updates by itself.` }], ...SHUT };
}

// Edits our earlier message, or posts a new one if it's gone. Returns the message id.
async function putMessage(env, key, channel, id, body) {
  const path = `/channels/${channel}/messages`;
  const edit = async (old) => {
    const res = await bot(env, `${path}/${old}`, { method: "PATCH", body });
    if (!res.ok && res.status !== 404) throw new Error(`Updating a message failed: ${res.status}`);
    return res.ok;
  };
  if (id && (await edit(id))) return id;
  // Two changes in the same second must not post two copies, so only one of them may post.
  const now = Date.now(), claim = await env.DB.prepare("INSERT INTO meta VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value=?2 WHERE CAST(value AS INTEGER) < ?3").bind(`posting_${key}`, String(now), now - 15000).run();
  if (!claim.meta.changes) {
    for (let n = 0; n < 8; n++) {
      await new Promise((done) => setTimeout(done, 500));
      const latest = (await env.DB.prepare("SELECT value FROM meta WHERE key=?").bind(key).first())?.value.split(":")[0];
      if (latest && latest !== id && (await edit(latest))) return latest;
    }
    throw new Error("Another update is still posting this message.");
  }
  try {
    // Someone else may have posted it a moment ago, so check before posting.
    const latest = (await env.DB.prepare("SELECT value FROM meta WHERE key=?").bind(key).first())?.value.split(":")[0];
    if (latest && latest !== id && (await edit(latest))) return latest;
    const res = await bot(env, path, { method: "POST", body });
    if (!res.ok) throw new Error("The bot can't post in one of its channels yet. Open Setup to see which permissions it needs.");
    const made = (await res.json()).id;
    await saveSetting(env, key, made);
    return made;
  } finally { await env.DB.prepare("DELETE FROM meta WHERE key=?").bind(`posting_${key}`).run(); }
}

const SEALED = { goals_message: "GOALS_MESSAGE", roles_message: "ROLES_MESSAGE", uid_message: "UID_MESSAGE" };
const messagesFor = async (s, env) => [["board_message", env.BOARD_CHANNEL_ID, JSON.stringify(boardMessage(s, env.SITE_URL))],
  ["goals_message", env.GOALS_CHANNEL_ID, JSON.stringify(goalsMessage(s, env))], ["roles_message", env.ROLES_CHANNEL_ID, JSON.stringify(rolesMessage(s, env))],
  ["uid_message", env.UID_CHANNEL_ID, env.UID_CHANNEL_ID && JSON.stringify(await uidMessage(env))]].filter((x) => x[1]);
export async function updateBoard(env) {
  if (!env.BOARD_CHANNEL_ID && !env.GOALS_CHANNEL_ID && !env.ROLES_CHANNEL_ID && !env.UID_CHANNEL_ID) return null;
  const nobody = { id: "0", name: "" }, sent = {};
  let failed;
  // Looks again afterwards, so an older update that arrives late can't be the last word.
  for (let n = 0, list = await messagesFor(await state(env, nobody), env); list.length && n < 3 && !failed; n++) {
    const done = await Promise.allSettled(list.map(async ([key, channel, body]) => {
      sent[key] = body;
      if (key === "board_message") {
        const id = await putMessage(env, key, channel, env.BOARD_MESSAGE_ID, body);
        if (id !== env.BOARD_MESSAGE_ID) await saveSetting(env, key, id);
        return;
      }
      // The plan only changes now and then, so leave Discord alone when it's the same.
      const seal = await mark([body]), [id, was] = (env[SEALED[key]] || "").split(":");
      if (was !== seal) await saveSetting(env, key, `${await putMessage(env, key, channel, id, body)}:${seal}`);
    }));
    failed = done.find((x) => x.status === "rejected");
    list = (await messagesFor(await state(env, nobody), env)).filter(([key, , body]) => sent[key] !== body);
  }
  if (failed) throw failed.reason;
  return null;
}

/* ---------- things to read ---------- */

const HELP = (site) => `# How to use The Goblin Den
Use Discord **or** ${site}. They always match.

**Everyone**
• What you owe, and what the clan owes you: **What do I owe?** or \`/owe\`
• T3 plot waiting list: **T3 waiting list** or \`/waitlist\`
• Who has helped most: **Leaderboard** or \`/leaderboard\`
• Goals, roles and rules: **See the plan** or \`/plan\`
• Add or change your Rob Run UID: **My UID** or \`/uid\`

**Landlord**
• Mark who has paid: **Mark payments** or \`/payments\`
• Add extra money, pay someone back, or add weed and meth money: **Extra money** or \`/extra\`
• Mark finished research: **Mark research** or \`/research\`

**Weed and Meth**
• Log what people bring: **Log plants** or \`/plants\`

**Leaders**
• Can do all of the above. Choose roles, change the server, players or T3 plots, start a new wipe, see UIDs and changes: **Leader tools** or \`/leaders\`
• Board got buried? \`/board\` posts a new one.

**Server owner**
• Change roles and channels: \`/setup\``;

function lineText(s, me) {
  const t = s.score, mine = t.line.indexOf(me);
  return `**T3 plot waiting list**\nThe member with the most points gets the next plot. Every $${POINT}k of extra you give is 1 point. The first three to join the list get 1, 0.5 and 0.2 bonus points.\n\n${t.line.length ? t.line.slice(0, 25).map((id, i) => lineRow(s, id, i)).join("\n") : "Nobody is on it yet."}${mine >= 25 ? `\n…\n${lineRow(s, me, mine)}` : ""}\n\n${plotText(s)}\n\n${s.score.people[me]?.paid3 ? "You have a T3 plot." : s.score.people[me]?.stay ? `You said you're not moving to T3. You still pay Goals 1 and 2${s.score.people[me].finished ? ", and you're still entitled to a plot" : ""} if you change your mind. An empty plot can be rented by anyone, so please move if you can.` : me === s.assignments.landlord ? "You're the Landlord, so you get the settlement's free plot." : mine >= 0 ? `You're number ${mine + 1} on the list.` : "You're not on the list yet. You join when you've paid Goals 1 and 2 and brought your weed plants and reagents."}`;
}
const movingButton = (s, me) => (me === s.assignments.landlord || s.score.people[me]?.paid3 ? [] : [rowOf(s.score.people[me]?.stay ? button("moving:yes", "I am moving to T3", 1) : button("moving:no", "I'm not moving to T3"))]);
function rankText(s) {
  const t = s.score;
  return `**Leaderboard: ${s.wipe.name}**\n${t.rank.length ? t.rank.slice(0, 20).map((id, i) => { const x = t.people[id]; return `${["🥇", "🥈", "🥉"][i] || `${i + 1}.`} ${at(id)} **${x.total}** (${x.goals} goal${x.goals === 1 ? "" : "s"}, ${x.weed} plants, ${x.reagent} reagents, ${money(x.extra)} extra)`; }).join("\n") : "No points yet. Pay a goal or bring plants to get started."}`;
}
const allText = (list) => `**Leaderboard: all wipes**\n${list.length ? list.slice(0, 20).map((x, i) => `${["🥇", "🥈", "🥉"][i] || `${i + 1}.`} ${at(x.id)} **${x.total}** (${x.wipes} wipe${x.wipes === 1 ? "" : "s"}, ${x.goals} goals, ${money(x.lent)} extra)`).join("\n") : "No wipes played yet."}`;

/* ---------- buttons, menus and commands ---------- */

const hex = (t) => (/^([0-9a-f]{2})+$/i.test(t || "") ? Uint8Array.from(t.match(/../g), (b) => parseInt(b, 16)) : new Uint8Array());
async function fromDiscord(req, env, body) {
  const time = req.headers.get("X-Signature-Timestamp") || "", sig = hex(req.headers.get("X-Signature-Ed25519"));
  if (!env.VERIFY_KEY || sig.length !== 64 || Math.abs(Date.now() / 1000 - Number(time)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", hex(env.VERIFY_KEY), { name: "Ed25519" }, false, ["verify"]);
  return crypto.subtle.verify("Ed25519", key, sig, new TextEncoder().encode(time + body));
}

const say = (content, components = [], update) => Response.json({ type: update ? 7 : 4, data: { content, components, flags: 64, allowed_mentions: { parse: [] } } });
const menu = (custom_id, placeholder, options, extra) => [rowOf({ type: 3, custom_id, placeholder, options: options.slice(0, 25), ...extra })];
// Discord lists hold 25 people, so bigger clans get a second list underneath.
const PAGE = 25;
const pages = (people) => Array.from({ length: Math.ceil(people.length / PAGE) }, (_, i) => people.slice(i * PAGE, (i + 1) * PAGE));
const spread = (people, i, total) => (total > 1 ? ` (${people[0].name.slice(0, 20)} to ${people.at(-1).name.slice(0, 20)})` : "");
// Slow jobs: tell Discord to wait, then fill in the answer.
function later(i, env, ctx, job) {
  ctx.waitUntil((async () => {
    let content;
    try { content = await job(); } catch (e) { if (!(e instanceof HttpError)) console.error(e); content = `⚠️ ${e instanceof HttpError ? e.message : "Something broke. Try again in a minute."}`; }
    await bot(env, `/webhooks/${env.DISCORD_CLIENT_ID}/${i.token}/messages/@original`, { method: "PATCH", body: JSON.stringify({ content, components: [], allowed_mentions: { parse: [] } }) });
  })());
  return Response.json(i.type === 3 && i.message?.flags & 64 ? { type: 6 } : { type: 5, data: { flags: 64 } });
}
const field = (custom_id, label, value, extra) => rowOf({ type: 4, custom_id, style: 1, label, value, required: true, ...extra });
// A short fingerprint of a tick list, so an old menu can't undo someone else's newer ticks.
async function mark(ids) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode([...ids].sort().join()));
  return [...new Uint8Array(b, 0, 6)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function interaction(req, env, ctx) {
  const body = await req.text();
  if (!(await fromDiscord(req, env, body))) return new Response("Bad signature", { status: 401 });
  const i = JSON.parse(body);
  if (i.type === 1) return Response.json({ type: 1 });
  if (i.guild_id !== env.GUILD_ID || !i.member) return say("This only works in The Loot Goblins server.");
  const updating = i.type === 3 && !!(i.message?.flags & 64); // replace our own private menu instead of adding another
  try {
    const p = access(env, i.member, await ownerId(env));
    if (!p.member) throw new HttpError(403, "You need the Member role to use this.");
    await env.DB.prepare(UPSERT).bind(p.id, p.name, p.member, p.leader, p.playing, Date.now()).run();
    return await handle(i, p, env, ctx, updating);
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    return say(`⚠️ ${e instanceof HttpError ? e.message : "Something broke. Try again in a minute."}`, [], updating);
  }
}

async function handle(i, me, env, ctx, updating) {
  const wipe = await latestWipe(env);
  const [name, ...args] = (i.type === 2 ? i.data.name : i.data.custom_id).split(":");
  const values = i.data.values || [], reply = (text, comps) => say(text, comps, updating);
  const change = (action, b) => run(env, me, action, b, wipe, null, " (in Discord)");
  const refresh = () => ctx.waitUntil(updateBoard(env).catch(console.error));

  if (name === "help") return say(HELP(env.SITE_URL || "the site"));
  if (name === "uid") {
    const had = await env.DB.prepare("SELECT uid, rob_name FROM uids WHERE discord_id=? AND status='posted'").bind(me.id).first();
    return Response.json({ type: 9, data: { custom_id: "uidset", title: "Your Rob Run UID", components: [
      field("uid", "UID, numbers only", had?.uid || "", { min_length: 4, max_length: 20 }), field("name", "Your name in Rob Run", had?.rob_name || "", { max_length: 32 })] } });
  }
  if (name === "uidset") {
    const got = Object.fromEntries((i.data.components || []).flatMap((x) => x.components).map((x) => [x.custom_id, x.value]));
    await change("uid", got);
    refresh();
    return say("✅ Your UID is saved.", [], updating);
  }
  if (name === "setup") return ownerSetup(i, me, env, ctx, change);
  if (name !== "leaderboard" && name.startsWith("lead")) return leaders(i, me, env, ctx, { wipe, name, args, values, reply, change, refresh, updating });
  if (!wipe) throw new HttpError(409, "No wipe has started yet. A leader can start one with /leaders.");
  if (name === "rank" && args[0] === "all") return reply(allText(await allTime(env)).slice(0, 1990), [rowOf(button("rank", "Show this wipe"))]);
  const c = wipe.player_count, s = await state(env, me);
  const mine = Object.keys(ROLES).filter((r) => me.leader || s.assignments[r] === me.id);
  const people = s.players;
  const has = (id, g) => s.payments.some((p) => p.id === id && p.goal === g);
  const needRole = (r, what) => { if (!mine.includes(r)) throw new HttpError(403, `Only the ${ROLES[r].name} or a leader can ${what}.`); };

  if (name === "plan" || name === "planpick") {
    const v = values[0], text = !v ? "What do you want to see?" : v === "rules" ? rulesText(s) : ROLES[v] ? `**${ROLES[v].name}** ${roleText(s, v)}` : `${AIM}\n\n${feeNote(s)}\n\n${[1, 2, 3].map((k) => goalText(s, k)).join("\n\n")}`;
    const pick = menu("planpick", "Choose what to see", [{ label: "Goals and fees", value: "goals" }, { label: "Rules", value: "rules" }, ...Object.entries(ROLES).map(([value, x]) => ({ value, label: `${x.name} role` }))]);
    // An embed holds twice as much as a plain message, and the rules need it.
    return Response.json({ type: i.message?.flags & 64 ? 7 : 4, data: { content: "", embeds: [{ color: 0x1c463c, description: text.slice(0, 4090) }], components: pick, flags: 64, ...SHUT } });
  }
  if (name === "moving") {
    await change("moving", { moving: args[0] === "yes" });
    refresh();
    const now = await state(env, me);
    return reply(lineText(now, me.id).slice(0, 1990), movingButton(now, me.id));
  }
  if (name === "line" || name === "waitlist") return reply(lineText(s, me.id).slice(0, 1990), movingButton(s, me.id));
  if (name === "rank" || name === "leaderboard") return reply(rankText(s).slice(0, 1990), [rowOf(button("rank:all", "Show all wipes"))]);

  if (name === "owe") {
    const x = s.score.people[me.id] || { weed: 0, reagent: 0, extra: 0, lent: 0, owed: 0, repaid: 0 }, boss = me.id === s.assignments.landlord, place = s.score.line.indexOf(me.id);
    const pay = (k) => `${has(me.id, k) ? "✅" : "▫️"} **Goal ${k}: ${s.plan.goals[k].title}** ${has(me.id, k) ? "paid" : boss ? `put in your ${money(s.plan.goals[k].fee)}` : `${money(s.plan.goals[k].fee)} to ${landlord(s)}`}`;
    const goods = Object.entries(GOODS).map(([kind, g]) => `${x[kind] >= g.quota[c] ? "✅" : "▫️"} ${g.name}: ${x[kind]} of ${g.quota[c]}`);
    return say([me.playing ? "" : "You're not signed up for this wipe yet. These are the fees if you join.\n", pay(1), ...goods, pay(2),
      boss ? "🏠 **T3 plot:** you get the settlement's free plot" : has(me.id, 3) ? "🏠 **T3 plot:** you have one" : x.stay ? "🏠 **T3 plot:** you said you're not moving" : "🏠 **T3 plot:** the clan pays for it when it's your turn on the waiting list", "",
      `**Extra you've given:** ${x.lent ? `${money(x.lent)} so far` : "none yet"}`, ...(x.lent ? [`**The clan owes you:** ${money(x.owed)}${x.repaid ? ` (${money(x.repaid)} already paid back)` : ""}`] : []),
      ...(place >= 0 ? [`**Your place on the T3 waiting list:** ${place + 1}`] : [])].filter((l, n) => n || l).join("\n"));
  }

  if (name === "pay" || name === "payments") {
    needRole("landlord", "mark payments");
    return reply("What are you marking?", menu("paypick", "Choose one", Object.entries(s.plan.goals).map(([k, g]) => { const n = s.payments.filter((p) => p.goal === +k).length; return { label: k === "3" ? "Who has a T3 plot" : `Goal ${k} payments, ${money(g.fee)} each`, value: k, description: k === "3" ? `${n} so far` : `${n} paid` }; })));
  }
  if (name === "giveplots") {
    needRole("landlord", "give plots");
    const next = s.score.homes.next;
    if (!next.length || args[0] !== (await mark(next))) return reply(`The waiting list changed, so nothing was saved. Here's the latest.\n${plotText(s)}`, next.length ? [rowOf(button(`giveplots:${await mark(next)}`, "Give plots", 1))] : []);
    await change("payments", { goal: 3, paid: next, unpaid: [] });
    refresh();
    return reply(`✅ T3 plots given to ${next.map(at).join(" ")}.`);
  }
  if (name === "paypick" || name === "payset") {
    needRole("landlord", "mark payments");
    const k = name === "paypick" ? values[0] : args[0];
    if (!people.length) throw new HttpError(409, "Nobody has signed up for this wipe yet.");
    if (!GOAL_KEYS.includes(+k)) throw new HttpError(400, "That goal isn't in the plan.");
    const all = pages(people), plot = k === "3", title = plot ? `${plotText(s)}\n\nTo do it by hand, select everyone who has a plot. Unselect someone to undo it.` : `**Goal ${k}, ${money(s.plan.goals[k].fee)} each.** Select everyone who has paid. Unselect someone to undo it.`;
    const ticked = all.map((list) => list.filter((p) => has(p.id, +k)).map((p) => p.id)), seals = await Promise.all(ticked.map(mark));
    const lists = all.map((list, n) => menu(`payset:${k}:${n}:${seals[n]}`, `${plot ? "Select everyone who has a plot" : "Select everyone who has paid"}${spread(list, n, all.length)}`,
      list.map((p) => ({ label: p.name.slice(0, 100), value: p.id, default: ticked[n].includes(p.id) })), { min_values: 0, max_values: list.length })[0]);
    if (name === "paypick") return reply(title, plot && s.score.homes.next.length ? [rowOf(button(`giveplots:${await mark(s.score.homes.next)}`, `Give ${s.score.homes.next.length === 1 ? "the plot" : `these ${s.score.homes.next.length} plots`}`, 1)), ...lists] : lists);
    const n = +args[1];
    if (args[2] !== seals[n]) return reply(`Someone else changed this list while you had it open, so nothing was saved. Here's the latest.\n${title}`, lists);
    const paid = all[n].filter((p) => values.includes(p.id) && !ticked[n].includes(p.id)).map((p) => p.id), unpaid = ticked[n].filter((id) => !values.includes(id));
    if (!paid.length && !unpaid.length) return reply("Nothing changed.");
    await change("payments", { goal: +k, paid, unpaid });
    refresh();
    return reply(`✅ Saved ${plot ? "T3 plots" : `for Goal ${k}`}.${paid.length ? `\n${plot ? "Has a plot" : "Paid"}: ${paid.map(at).join(" ")}` : ""}${unpaid.length ? `\n${plot ? "No plot" : "Not paid"}: ${unpaid.map(at).join(" ")}` : ""}`);
  }

  if (name === "extra") {
    needRole("landlord", "track extra money");
    return reply(`Weed money so far: ${money(s.score.weedcash)}. Meth money so far: ${money(s.score.methcash)}. The clan owes members ${money(s.score.owed)}.\nWhat are you adding?`, menu("extrapick", "Choose one", [
      { value: "extra", label: "Extra money from someone", description: "A loan to the clan, after they've paid Goals 1 and 2" }, { value: "repay", label: "Paying someone back", description: "Money the clan gave back" },
      { value: "own", label: "Someone paid for their own T3 plot", description: "$2M. The clan pays it back later, like extra money" },
      { value: "weed", label: "Weed money from the Weed player", description: "Clan money. Goes to the weed farm's defences first, then T3" },
      { value: "meth", label: "Meth money from the Meth player", description: "Clan money. Goes to the T3 settlement" }]));
  }
  if (name === "extrapick" || name === "extrawho") {
    needRole("landlord", "track extra money");
    const kind = name === "extrapick" ? values[0] : args[0];
    if (!["extra", "repay", "own", "weed", "meth"].includes(kind)) throw new HttpError(400, "Choose one from the list.");
    const x = (id) => s.score.people[id] || { extra: 0, owed: 0 };
    const clan = kind === "weed" || kind === "meth";
    if (clan && !s.assignments[kind]) throw new HttpError(409, `Choose the ${ROLES[kind].name} player first, with Leader tools.`);
    if (!clan && name === "extrapick") {
      const list = kind === "repay" ? people.filter((p) => x(p.id).owed > 0) : kind === "own" ? people.filter((p) => x(p.id).paid1 && x(p.id).paid2 && !x(p.id).paid3 && p.id !== s.assignments.landlord) : people;
      if (!list.length) return reply(kind === "repay" ? "The clan doesn't owe anyone right now." : kind === "own" ? "Nobody can do this yet. They need to pay Goals 1 and 2 first, and not have a plot." : "Nobody has signed up for this wipe yet.");
      const all = pages(list);
      return reply(kind === "repay" ? "Who did you pay back?" : kind === "own" ? "Who paid for their own plot?" : "Who gave extra money?", all.map((l, n) => menu(`extrawho:${kind}:${n}`, `Choose a player${spread(l, n, all.length)}`, l.map((p) => ({ value: p.id, label: p.name.slice(0, 100),
        description: kind === "repay" ? `Owed ${money(x(p.id).owed)}` : `${money(x(p.id).extra)} so far` })))[0]));
    }
    const who = clan ? { id: "clan", name: s.score.people[s.assignments[kind]] && people.find((p) => p.id === s.assignments[kind])?.name || "them" } : people.find((p) => p.id === values[0]);
    if (!who) throw new HttpError(400, "That player isn't on the list anymore.");
    if (kind === "own") {
      const text = await change("ownplot", { player: who.id });
      refresh();
      return reply(`✅ Saved: ${text}.`);
    }
    return Response.json({ type: 9, data: { custom_id: `extraset:${kind}:${who.id}`, title: ({ extra: `Extra from ${who.name}`, repay: `Pay back ${who.name}`, weed: `Weed money from ${who.name}`, meth: `Meth money from ${who.name}` }[kind]).slice(0, 45),
      components: [field("amount", "Amount to add, like 250k or 1.5m", "", { max_length: 12, placeholder: "Put a minus in front to fix a mistake" })] } });
  }
  if (name === "extraset") {
    const kind = args[0], raw = i.data.components?.[0]?.components?.[0]?.value;
    if (!["extra", "repay", "weed", "meth"].includes(kind)) throw new HttpError(400, "Choose one from the list.");
    const text = await (args[1] === "clan" ? change("farm", { crop: kind, amount: raw }) : change(kind, { player: args[1], amount: raw }));
    refresh();
    return say(`✅ Saved: ${text}.`, [], !!(i.message?.flags & 64));
  }

  if (name === "stock" || name === "plants" || name === "stockpick") {
    const kinds = Object.entries(GOODS).filter(([, x]) => mine.includes(x.role));
    if (!kinds.length) throw new HttpError(403, "Only the Weed player, the Meth player and leaders can log these.");
    const kind = name === "stockpick" ? values[0] : kinds.length === 1 ? kinds[0][0] : null;
    if (!kind) return reply("What are you logging?", menu("stockpick", "Choose one", kinds.map(([value, x]) => ({ value, label: x.name }))));
    if (!GOODS[kind] || !people.length) throw new HttpError(409, "Nobody has signed up for this wipe yet.");
    const all = pages(people);
    return reply(`**${GOODS[kind].name}.** Who brought some?`, all.map((list, n) => menu(`stockwho:${kind}:${n}`, `Choose a player${spread(list, n, all.length)}`, list.map((p) => ({ value: p.id, label: p.name.slice(0, 100),
      description: `${s.goods.find((y) => y.id === p.id && y.kind === kind)?.qty || 0} of ${GOODS[kind].quota[c]}` })))[0]));
  }
  if (name === "stockwho") {
    const who = people.find((p) => p.id === values[0]), x = GOODS[args[0]];
    if (!who || !x) throw new HttpError(400, "That player isn't on the list anymore.");
    return Response.json({ type: 9, data: { custom_id: `stockset:${args[0]}:${who.id}`, title: `${x.name}: ${who.name}`.slice(0, 45),
      components: [rowOf({ type: 4, custom_id: "total", style: 1, label: "Total they've brought so far", value: String(s.goods.find((y) => y.id === who.id && y.kind === args[0])?.qty || 0), max_length: 2, required: true })] } });
  }
  if (name === "stockset") {
    const raw = i.data.components?.[0]?.components?.[0]?.value?.trim() || "";
    if (!/^\d{1,2}$/.test(raw)) throw new HttpError(400, "Enter a number from 0 to 99.");
    await change("goods", { player: args[1], kind: args[0], qty: +raw });
    refresh();
    return say(`✅ Saved: ${at(args[1])} has brought ${raw} ${GOODS[args[0]].name.toLowerCase()}.`, [], !!(i.message?.flags & 64));
  }

  if (name === "research") {
    const lists = mine.flatMap((r) => ROLES[r].groups.map((g) => [r, g]));
    if (!lists.length) throw new HttpError(403, "Only the Landlord and leaders can mark research.");
    return reply("Which list?", menu("respick", "Choose a list", lists.map(([r, g]) => ({ value: `${r}:${g.key}`, label: `${ROLES[r].name}: ${g.title}`, description: `${g.items.filter((x) => s.research.includes(x.id)).length} of ${g.items.length} done` }))));
  }
  if (name === "respick" || name === "resset") {
    const [r, k] = (name === "respick" ? values[0] : `${args[0]}:${args[1]}`).split(":"), g = ROLES[r]?.groups.find((x) => x.key === k);
    if (!g) throw new HttpError(400, "That list isn't in the plan.");
    const done = g.items.filter((x) => s.research.includes(x.id)).map((x) => x.id), seal = await mark(done);
    const list = menu(`resset:${r}:${k}:${seal}`, "Select everything that's done", g.items.map((x) => ({ value: x.id, label: `${x.name}`.slice(0, 100), description: money(x.cost), default: done.includes(x.id) })), { min_values: 0, max_values: g.items.length });
    const title = `**${ROLES[r].name}, ${g.title}.** Select everything that's done.`;
    if (name === "respick") return reply(title, list);
    if (args[2] !== seal) return reply(`Someone else changed this list while you had it open, so nothing was saved. Here's the latest.\n${title}`, list);
    const diff = g.items.filter((x) => values.includes(x.id) !== done.includes(x.id));
    for (const x of diff) await change("research", { item: x.id, done: values.includes(x.id) });
    if (diff.length) refresh();
    return reply(diff.length ? `✅ Saved: ${diff.map((x) => `${x.name} ${values.includes(x.id) ? "done" : "not done"}`).join(", ")}` : "Nothing changed.");
  }

  if (name === "board") {
    leaderOnly(me);
    if (!env.BOARD_CHANNEL_ID) throw new HttpError(409, "The server owner needs to choose a board channel with /setup.");
    await saveSetting(env, "board_message", "");
    try { await updateBoard(env); } catch (e) { throw new HttpError(503, e.message); }
    return say(`✅ Posted in <#${env.BOARD_CHANNEL_ID}>.`);
  }
  throw new HttpError(404, "That button is out of date. Ask a leader to use /board.");
}

async function leaders(i, me, env, ctx, { wipe, name, args, values, reply, change, refresh }) {
  leaderOnly(me);
  const s = await state(env, me), playing = s.players.filter((p) => p.playing).length;
  if (name === "leaders") return reply(wipe ? `**${wipe.name}**\n${playing} playing, fees for ${wipe.player_count}. The clan buys ${wipe.t3_plots} T3 plot${wipe.t3_plots === 1 ? "" : "s"} with the settlement.` : "No wipe has started yet.",
    [rowOf(...(wipe ? [button("leadrole", "Choose roles", 1), button("leadwipe:edit", "Change wipe or T3 plots")] : []), button("leadwipe:new", "Start a new wipe", wipe ? 4 : 1)),
      rowOf(button("leadsync", "Refresh player list"), button("leaduids", "UIDs"), button("leadlog", "Recent changes"))]);
  if (name === "leadsync") return later(i, env, ctx, async () => `✅ ${await change("sync", {}).then((t) => t[0].toUpperCase() + t.slice(1))}.`);
  if (name === "leadlog") return reply(`**Recent changes**\n${s.activity.slice(0, 15).map((a) => `<t:${Math.floor(a.at / 1000)}:R> **${a.actor}** ${a.text}`).join("\n") || "Nothing yet."}`.slice(0, 1990));
  if (name === "leaduids") {
    const known = (await env.DB.prepare(`SELECT p.name, u.uid, u.rob_name FROM people p LEFT JOIN uids u ON u.discord_id=p.discord_id AND u.status='posted' WHERE p.is_member=1 AND p.is_playing=1 GROUP BY p.discord_id ORDER BY u.uid IS NOT NULL, p.name COLLATE NOCASE`).all()).results;
    return reply(`**UIDs of people playing this wipe**\n\`\`\`\n${known.map((u) => `${(u.uid || "needs UID").padEnd(12)}| ${(u.rob_name || u.name).replace(/`/g, "").slice(0, 20)}`).join("\n") || "Nobody has signed up yet."}`.slice(0, 1850) + "\n```\nNeeds a UID? Ask them to type `/uid`, or add it yourself on the site under Leaders.");
  }
  if (name === "leadwipe") {
    const fresh = args[0] === "new", hours = wipe?.starts_at && !fresh ? Math.max(0, Math.round((wipe.starts_at - Date.now()) / 36e5)) : "";
    return Response.json({ type: 9, data: { custom_id: `leadwipeset:${args[0]}`, title: fresh ? "Start a new wipe" : "Change wipe details", components: [
      field("name", "Server name", fresh ? "" : wipe.name, { max_length: 80 }),
      field("count", `How many players? (1 to ${MAX_PLAYERS})`, String(playing || wipe?.player_count || 10), { max_length: 2 }),
      field("hours", "Hours until it starts (empty = no start time)", String(hours), { max_length: 5, required: false }),
      field("plots", "T3 plots to buy with the settlement", fresh ? "" : String(wipe.t3_plots), { max_length: 2, required: false, placeholder: "Empty = 3. This changes the Goal 2 fee" }),
      ...(fresh && wipe ? [field("sure", "This clears payments and roles. Type NEW", "", { max_length: 3 })] : [])] } });
  }
  if (name === "leadwipeset") {
    const got = Object.fromEntries((i.data.components || []).flatMap((x) => x.components).map((x) => [x.custom_id, (x.value || "").trim()])), fresh = args[0] === "new";
    if (fresh && wipe && got.sure?.toUpperCase() !== "NEW") throw new HttpError(400, "Nothing changed. Type NEW in the last box to start a new wipe.");
    if (!/^\d{1,2}$/.test(got.count)) throw new HttpError(400, `Enter a number of players from 1 to ${MAX_PLAYERS}.`);
    if (got.hours && !/^\d{1,3}(\.\d)?$/.test(got.hours)) throw new HttpError(400, "Enter the hours as a number, like 5 or 48.");
    if (got.plots && !/^\d{1,2}$/.test(got.plots)) throw new HttpError(400, `Enter a number of T3 plots from 0 to ${maxPlots(+got.count)}.`);
    const plots = got.plots ? +got.plots : defaultPlots(+got.count);
    // Leaving the hours as they were keeps the exact start time.
    const same = !fresh && wipe?.starts_at && got.hours === String(Math.max(0, Math.round((wipe.starts_at - Date.now()) / 36e5)));
    const starts = same ? wipe.starts_at : got.hours ? Math.round((Date.now() + got.hours * 36e5) / 9e5) * 9e5 : null;
    const text = await change("wipe", { name: got.name, count: +got.count, starts, plots, fresh });
    refresh();
    return reply(`✅ ${fresh ? "New wipe started" : "Saved"}: **${got.name}**, fees for ${got.count}, ${plots} T3 plot${plots === 1 ? "" : "s"} with the settlement.${text.includes("already paid") ? `\n⚠️ ${text.slice(text.indexOf(". ") + 2)}.` : ""}${starts ? ` Starts <t:${Math.floor(starts / 1000)}:F>.` : ""}${fresh ? "\nNext, choose who has each role." : ""}`, fresh ? [rowOf(button("leadrole", "Choose roles", 1))] : []);
  }
  if (!wipe) throw new HttpError(409, "Start a wipe first.");
  if (name === "leadrole") return reply("Which role?", menu("leadrolepick", "Choose a role", Object.entries(ROLES).map(([value, r]) => ({ value, label: r.name, description: s.players.find((p) => p.id === s.assignments[value])?.name.slice(0, 100) || "Not chosen yet" }))));
  if (name === "leadrolepick") {
    if (!s.players.length) throw new HttpError(409, "Nobody has signed up for this wipe yet.");
    const role = values[0], all = pages(s.players);
    return reply(`Who is the **${ROLES[role]?.name}**?`, [...all.map((list, n) => menu(`leadroleset:${role}:${n}`, `Choose a player${spread(list, n, all.length)}`, list.map((p) => ({ value: p.id, label: p.name.slice(0, 100) })))[0]),
      rowOf(button(`leadroleset:${role}:none`, "Nobody yet"))]);
  }
  if (name === "leadroleset") {
    const text = await change("assign", { role: args[0], player: values[0] || null });
    refresh();
    return reply(`✅ You ${text}.`, [rowOf(button("leadrole", "Choose another role", 1), button("leaders", "Back to leader tools"))]);
  }
  throw new HttpError(404, "That button is out of date. Use /leaders.");
}

async function ownerSetup(i, me, env, ctx, change) {
  if (me.id !== (await ownerId(env))) throw new HttpError(403, "Only the server owner can change the setup.");
  const o = Object.fromEntries((i.data.options || []).map((x) => [x.name, x.value]));
  return later(i, env, ctx, async () => {
    const { now } = await setupInfo(env);
    const leader = new Set(now.leader_roles);
    if (o.add_leader) leader.add(o.add_leader);
    if (o.remove_leader) leader.delete(o.remove_leader);
    if (Object.keys(o).length) {
      await change("setup", { member_role: o.member || now.member_role, wipe_role: o.playing || now.wipe_role, leader_roles: [...leader],
        accepted_channel: o.accepted || now.accepted_channel, uid_channel: o.uid || now.uid_channel, board_channel: o.board || now.board_channel, goals_channel: o.goals || now.goals_channel, roles_channel: o.roles || now.roles_channel });
      await updateBoard(env).catch(() => {});
    }
    const info = await setupInfo(env), n = info.now;
    const line = (label, id, need) => { const lacks = info.channels.find((x) => x.id === id)?.[need] || []; return `**${label}:** ${id ? `<#${id}>` : "off"}${lacks.length ? ` ⚠️ give the bot: ${lacks.join(", ")}` : ""}`; };
    return `${Object.keys(o).length ? "✅ Saved.\n" : ""}**Can log in:** <@&${n.member_role}>\n**Playing this wipe:** <@&${n.wipe_role}>\n**Can change everything:** ${n.leader_roles.map((x) => `<@&${x}>`).join(" ") || "only you"}\n${line("Accepted applications", n.accepted_channel, "read")}\n${line("New UIDs", n.uid_channel, "write")}\n${line("Clan board", n.board_channel, "write")}\n${line("Goals and rules", n.goals_channel, "write")}\n${line("Roles", n.roles_channel, "write")}\n\nTo change one, use \`/setup\` and fill in only that part.`;
  });
}
