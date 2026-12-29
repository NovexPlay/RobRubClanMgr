import { ROLES, GOAL_KEYS, goalsFor, GOODS, MAX_PLAYERS, ITEM_ROLE, planFor, trackerFor, WIPE_DAYS, maxPlots, defaultPlots, roomForExtras } from "./plan.js";
import { tally, ranking, career } from "./score.js";
import { interaction, updateBoard, connect, refreshCommands } from "./discord.js";

const SESSION_DAYS = 7;
const APP_SESSION_DAYS = 30;
// The only places an app login may return to. Sidekick is someone else's website, so its logins can read but never change anything.
const SIDEKICK = "https://rob-run-sidekick.apps.grok.bot";
const RETURN_TO = { app: "goblinden://login", sidekick: `${SIDEKICK}/goblin/callback` };
// What Sidekick's pages may call from a browser.
const SIDEKICK_CALLS = { token: "POST", logout: "POST", state: "GET", alltime: "GET" };
const RECHECK_MS = 2 * 60 * 1000; // how long a Discord access check is trusted
const REQUIRED = ["GUILD_ID", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "DISCORD_BOT_TOKEN"];

// Chosen by the server owner on the Setup page and kept in the database.
const SETTINGS = { member_role: "MEMBER_ROLE_ID", wipe_role: "WIPE_ROLE_ID", leader_roles: "LEADER_ROLE_IDS", accepted_channel: "ACCEPTED_CHANNEL_ID",
  uid_channel: "UID_CHANNEL_ID", board_channel: "BOARD_CHANNEL_ID", board_message: "BOARD_MESSAGE_ID",
  goals_channel: "GOALS_CHANNEL_ID", goals_message: "GOALS_MESSAGE", roles_channel: "ROLES_CHANNEL_ID", roles_message: "ROLES_MESSAGE", uid_message: "UID_MESSAGE", verify_key: "VERIFY_KEY", commands: "COMMANDS_VERSION", owner_id: "OWNER_ID" };
async function configure(env) {
  const c = Object.create(env);
  for (const { key, value } of (await env.DB.prepare("SELECT key, value FROM meta").all()).results) if (SETTINGS[key]) c[SETTINGS[key]] = value;
  return c;
}
export async function saveSetting(env, key, value) {
  await env.DB.prepare("INSERT OR REPLACE INTO meta VALUES (?, ?)").bind(key, value || "").run();
  env[SETTINGS[key]] = value || "";
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const missing = (env) => REQUIRED.filter((k) => !env[k]);
const api = (env) => env.DISCORD_API || "https://discord.com/api/v10";
const isId = (v) => typeof v === "string" && /^\d{1,20}$/.test(v);

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const randomToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
function cookie(req, name) {
  for (const part of (req.headers.get("Cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}
const setCookie = (name, value, age) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;

export function bot(env, path, init = {}) {
  return fetch(api(env) + path, { ...init, signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, "Content-Type": "application/json" } });
}

/* ---------- who is allowed in ---------- */

export async function ownerId(env, fresh) {
  if (env.OWNER_ID && !fresh) return env.OWNER_ID;
  const res = await bot(env, `/guilds/${env.GUILD_ID}`);
  if (!res.ok) throw new HttpError(503, "Discord didn't answer. Try again in a minute.");
  const id = (await res.json()).owner_id;
  if (id !== env.OWNER_ID) await saveSetting(env, "owner_id", id);
  return id;
}

export function access(env, member, owner) {
  const has = (id) => !!id && member.roles.includes(id);
  const leader = member.user.id === owner || (env.LEADER_ROLE_IDS || "").split(",").map((s) => s.trim()).filter(Boolean).some(has);
  const isMember = leader || has(env.MEMBER_ROLE_ID);
  return {
    id: member.user.id,
    name: (member.nick || member.user.global_name || member.user.username).slice(0, 60),
    member: +isMember, leader: +leader, playing: +(isMember && has(env.WIPE_ROLE_ID)),
  };
}

export const UPSERT = `INSERT INTO people (discord_id, name, is_member, is_leader, is_playing, checked_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
  ON CONFLICT (discord_id) DO UPDATE SET name=?2, is_member=?3, is_leader=?4, is_playing=?5, checked_at=MAX(checked_at, ?6)`;

// Asks Discord, right now, whether this person is in our server and which roles they hold.
async function checkPerson(env, id) {
  const res = await bot(env, `/guilds/${env.GUILD_ID}/members/${id}`);
  if (res.status === 404) {
    await env.DB.prepare("UPDATE people SET is_member=0, is_leader=0, is_playing=0, checked_at=? WHERE discord_id=?").bind(Date.now(), id).run();
    return null;
  }
  // Any other failure means we don't know, so nobody gets in on it.
  if (!res.ok) throw new HttpError(503, "Discord didn't answer, so we can't check your access. Try again in a minute.");
  const p = access(env, await res.json(), await ownerId(env));
  await env.DB.prepare(UPSERT).bind(p.id, p.name, p.member, p.leader, p.playing, Date.now()).run();
  return p;
}

// The website logs in with a cookie, the mobile app with a token in the Authorization header. They never mix.
const bearer = (req) => (req.headers.get("Authorization") || "").match(/^Bearer ([0-9a-f]{64})$/i)?.[1] || null;
// Read-only logins are stored under another name, so anything that doesn't look for them turns them away.
const readOnlyKey = (hash) => `read:${hash}`;
async function startSession(env, id, days, readOnly) {
  const token = randomToken(), expires = Date.now() + days * 864e5;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(Date.now()),
    env.DB.prepare("INSERT INTO sessions VALUES (?, ?, ?)").bind(readOnly ? readOnlyKey(await sha256(token)) : await sha256(token), id, expires),
  ]);
  return { token, expires };
}

// Only the API passes an appLogin. Without one this is the website, where read-only logins don't exist.
async function currentUser(req, env, appLogin) {
  const token = appLogin || cookie(req, "__Host-session");
  if (!token) throw new HttpError(401, "Log in with Discord first.");
  const hash = await sha256(token);
  const row = await env.DB.prepare(`SELECT s.token_hash, s.discord_id AS id, p.name, p.is_member AS member, p.is_leader AS leader, p.is_playing AS playing, p.checked_at
    FROM sessions s LEFT JOIN people p USING (discord_id) WHERE s.token_hash IN (?, ?) AND s.expires_at>?`).bind(hash, appLogin ? readOnlyKey(hash) : hash, Date.now()).first();
  if (!row) throw new HttpError(401, "Log in with Discord first.");
  const user = !row.checked_at || Date.now() - row.checked_at > RECHECK_MS ? await checkPerson(env, row.id) : row;
  if (!user || !user.member) throw new HttpError(403, "You need the Member role in The Loot Goblins to see this.");
  return { ...user, readOnly: row.token_hash !== hash };
}

async function login(req, env) {
  const { pathname, searchParams: q } = new URL(req.url), app = pathname === "/auth/app";
  // The app proves later that it started this login, with the secret behind this challenge (PKCE, S256).
  if (app && !(/^[\w-]{43}$/.test(q.get("code_challenge") || "") && /^[\w-]{8,128}$/.test(q.get("state") || ""))) throw new HttpError(400, "code_challenge and state are needed.");
  const client = Object.keys(RETURN_TO).find((k) => RETURN_TO[k] === (q.get("redirect_uri") ?? RETURN_TO.app));
  if (app && !client) throw new HttpError(400, "That redirect_uri isn't on the list.");
  if (missing(env).length) return app ? Response.redirect(`${RETURN_TO[client]}?error=setup&state=${q.get("state")}`, 302) : Response.redirect(new URL("/?error=setup", req.url), 302);
  const state = randomToken();
  const url = new URL("https://discord.com/oauth2/authorize");
  url.search = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, response_type: "code", scope: "identify",
    redirect_uri: new URL("/auth/callback", req.url).href, state });
  const res = new Response(null, { status: 302, headers: { Location: url.href, "Set-Cookie": setCookie("__Host-state", state, 600) } });
  res.headers.append("Set-Cookie", app ? setCookie("__Host-app", `${q.get("code_challenge")}.${q.get("state")}.${client}`, 600) : setCookie("__Host-app", "", 0));
  return res;
}

async function callback(req, env) {
  const url = new URL(req.url);
  const [challenge, appState, client] = (cookie(req, "__Host-app") || "").split(".");
  const back = (error, code) => {
    const to = challenge ? `${client === "sidekick" ? RETURN_TO.sidekick : RETURN_TO.app}?${new URLSearchParams({ ...(error ? { error } : { code }), state: appState })}` : error ? `/?error=${error}` : "/";
    const res = new Response(null, { status: 302, headers: { Location: to, "Set-Cookie": setCookie("__Host-state", "", 0) } });
    if (challenge) res.headers.append("Set-Cookie", setCookie("__Host-app", "", 0));
    return res;
  };
  const state = cookie(req, "__Host-state");
  if (missing(env).length) return back("setup");
  if (!state || state !== url.searchParams.get("state") || !url.searchParams.get("code")) return back("login");
  const tokenRes = await fetch(api(env) + "/oauth2/token", { method: "POST", signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET,
      grant_type: "authorization_code", code: url.searchParams.get("code"), redirect_uri: new URL("/auth/callback", req.url).href }) });
  if (!tokenRes.ok) return back(tokenRes.status >= 500 ? "discord" : "login");
  const { access_token } = await tokenRes.json();
  const meRes = await fetch(api(env) + "/users/@me", { headers: { Authorization: `Bearer ${access_token}` }, signal: AbortSignal.timeout(8000) });
  if (!meRes.ok) return back("login");
  const me = await meRes.json();
  let person;
  try { person = await checkPerson(env, me.id); } catch { return back("discord"); }
  if (!person) return back("server");
  if (!person.member) return back(env.MEMBER_ROLE_ID ? "member" : "unfinished");
  if (challenge) {
    const code = randomToken();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM app_codes WHERE expires_at < ?").bind(Date.now()),
      env.DB.prepare("INSERT INTO app_codes VALUES (?, ?, ?, ?)").bind(await sha256(code), client === "sidekick" ? `${challenge}.sidekick` : challenge, person.id, Date.now() + 120000),
    ]);
    return back(null, code);
  }
  const { token } = await startSession(env, person.id, SESSION_DAYS), res = back();
  res.headers.append("Set-Cookie", setCookie("__Host-session", token, SESSION_DAYS * 86400));
  return res;
}

/* ---------- the API for the mobile app, described in API.md ---------- */

async function appToken(req, env) {
  const b = await req.json().catch(() => null), code = String(b?.code || ""), verifier = String(b?.code_verifier || "");
  // Deleting the code while reading it means it only ever works once.
  const row = await env.DB.prepare("DELETE FROM app_codes WHERE code_hash=? RETURNING challenge, discord_id AS id, expires_at").bind(await sha256(code)).first();
  const proof = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const [challenge, client] = (row?.challenge || "").split(".");
  if (!row || row.expires_at < Date.now() || challenge !== proof) throw new HttpError(400, "This login has expired. Log in again.");
  const { token, expires } = await startSession(env, row.id, APP_SESSION_DAYS, client === "sidekick");
  return json({ token, expires_at: expires });
}

async function v1(req, env, path, ctx) {
  const get = req.method === "GET", post = req.method === "POST";
  if (get && path === "") return json({ name: "The Goblin Den", version: 1 });
  if (missing(env).length) throw new HttpError(503, "The site isn't set up yet.");
  if (post && path === "token") return appToken(req, env);
  const token = bearer(req);
  if (!token) throw new HttpError(401, "Log in with Discord first.");
  if (post && path === "logout") {
    const hash = await sha256(token);
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash IN (?, ?)").bind(hash, readOnlyKey(hash)).run();
    return new Response(null, { status: 204 });
  }
  const user = await currentUser(req, env, token);
  if (get && path === "state") return json(await state(env, user));
  if (get && path === "alltime") return json(await allTime(env));
  if (post && user.readOnly) throw new HttpError(403, "This app can read the clan's data but not change it.");
  // Discord setup stays on the website.
  if (post && path !== "setup") {
    const given = req.headers.get("Idempotency-Key");
    if (!given) return change(req, env, path, ctx, user);
    if (!/^[\w-]{8,100}$/.test(given)) throw new HttpError(400, "Idempotency-Key must be 8 to 100 letters, numbers, dashes or underscores.");
    const key = `${user.id}:${given}`;
    await env.DB.prepare("DELETE FROM app_requests WHERE at < ?").bind(Date.now() - 864e5).run();
    const { meta } = await env.DB.prepare("INSERT OR IGNORE INTO app_requests VALUES (?, ?)").bind(key, Date.now()).run();
    if (!meta.changes) return json(await state(env, user)); // already done, so just show the result
    try { return await change(req, env, path, ctx, user); }
    catch (e) { await env.DB.prepare("DELETE FROM app_requests WHERE key=?").bind(key).run(); throw e; }
  }
  throw new HttpError(404, "Not found.");
}

/* ---------- reading the plan ---------- */

export const latestWipe = (env) => env.DB.prepare("SELECT * FROM wipes ORDER BY id DESC LIMIT 1").first();

export async function state(env, user) {
  const wipe = await latestWipe(env);
  const out = { me: { id: user.id, name: user.name, leader: !!user.leader, playing: !!user.playing, owner: user.id === (await ownerId(env)) }, plan: planFor(wipe?.player_count ?? 10, wipe?.t3_plots), wipe,
    ready: !!(env.MEMBER_ROLE_ID && env.WIPE_ROLE_ID), board: !!env.BOARD_CHANNEL_ID };
  const id = wipe?.id ?? 0;
  const [players, assignments, payments, goods, research] = (await env.DB.batch([
    env.DB.prepare(`SELECT discord_id AS id, name, (is_member AND is_playing) AS playing FROM people
      WHERE (is_member=1 AND is_playing=1) OR discord_id IN (SELECT discord_id FROM payments WHERE wipe_id=?1)
        OR discord_id IN (SELECT discord_id FROM goods WHERE wipe_id=?1 AND qty>0) OR discord_id IN (SELECT discord_id FROM assignments WHERE wipe_id=?1)
      ORDER BY name COLLATE NOCASE`).bind(id),
    env.DB.prepare("SELECT role, discord_id AS id FROM assignments WHERE wipe_id=?").bind(id),
    env.DB.prepare("SELECT discord_id AS id, goal, role, amount, paid_at FROM payments WHERE wipe_id=? ORDER BY paid_at, rowid").bind(id),
    env.DB.prepare("SELECT discord_id AS id, kind, qty, updated_at, quota_at FROM goods WHERE wipe_id=?").bind(id),
    env.DB.prepare("SELECT item FROM research WHERE wipe_id=?").bind(id),
  ])).map((r) => r.results);
  Object.assign(out, { players, assignments: Object.fromEntries(assignments.filter((a) => ROLES[a.role]).map((a) => [a.role, a.id])), payments, goods, research: research.map((r) => r.item) });
  if (wipe) {
    wipe.ends_at = wipe.starts_at ? wipe.starts_at + WIPE_DAYS * 864e5 : null;
    const t = tally(wipe, out), clean = ({ paid, when, ...x }) => ({ ...x, paid1: !!paid[1], paid2: !!paid[2], paid3: !!paid[3] });
    out.score = { ...t, people: Object.fromEntries([...t.people].map(([k, x]) => [k, clean(x)])), line: t.line.map((x) => x.id), rank: ranking(t.people.values()).map((x) => x.id) };
    out.tracker = trackerFor(wipe.player_count, wipe.t3_plots, t, out.research);
  }
  if (user.id !== "0") out.me.uid = await env.DB.prepare("SELECT uid, rob_name AS name FROM uids WHERE discord_id=? AND status='posted' ORDER BY at DESC").bind(user.id).first();
  if (user.leader) {
    // Every member with their UID. Players who still need one come first, then ready players, then everyone else, then applications that still need a look.
    const [activity, members, others] = (await env.DB.batch([
      env.DB.prepare("SELECT actor, text, at FROM activity ORDER BY id DESC LIMIT 40"),
      env.DB.prepare(`SELECT p.discord_id AS id, p.name, u.uid, u.rob_name, CASE WHEN p.is_playing=0 THEN 'out' WHEN u.uid IS NULL THEN 'missing' ELSE 'ready' END AS status FROM people p LEFT JOIN uids u ON u.discord_id=p.discord_id AND u.status='posted'
        WHERE p.is_member=1 GROUP BY p.discord_id ORDER BY p.is_playing DESC, u.uid IS NOT NULL, p.name COLLATE NOCASE`),
      env.DB.prepare("SELECT u.uid, u.rob_name, u.status, p.name FROM uids u LEFT JOIN people p USING (discord_id) WHERE u.status<>'posted' OR COALESCE(p.is_member, 0)=0 ORDER BY u.at DESC LIMIT 60"),
    ])).map((r) => r.results);
    Object.assign(out, { activity, uids: [...members, ...others], uidPosting: !!(env.ACCEPTED_CHANNEL_ID && env.UID_CHANNEL_ID) });
  }
  return out;
}

export async function allTime(env) {
  const [wipes, payments, goods, assignments, people] = (await env.DB.batch(["SELECT * FROM wipes", "SELECT wipe_id, discord_id AS id, goal, role, amount, paid_at FROM payments",
    "SELECT wipe_id, discord_id AS id, kind, qty, updated_at, quota_at FROM goods", "SELECT wipe_id, role, discord_id AS id FROM assignments", "SELECT discord_id AS id, name FROM people"]
    .map((q) => env.DB.prepare(q)))).map((r) => r.results);
  const names = new Map(people.map((p) => [p.id, p.name]));
  return career(wipes, { payments, goods, assignments }).map((x) => ({ ...x, name: names.get(x.id) || "Unknown" }));
}

/* ---------- changing things ---------- */

const money = (k) => (k >= 1000 ? `$${+(k / 1000).toFixed(3)}M` : `$${k}k`);
// Understands 250, 250k, 1.5m and $250,000. A plain number under 10,000 means thousands. A minus takes money off again.
export function readMoney(text) {
  const m = String(text ?? "").replace(/[$,\s]/g, "").toLowerCase().match(/^(-?)(\d{1,9}(?:\.\d{1,3})?)(k|m)?$/);
  if (!m) throw new HttpError(400, "Enter an amount like 250k or 1.5m.");
  const v = +m[2], k = Math.round(m[3] === "m" ? v * 1000 : m[3] === "k" || v < 10000 ? v : v / 1000);
  if (!k || k > 100000) throw new HttpError(400, "Enter an amount between $1k and $100M.");
  return m[1] ? -k : k;
}
// Adds to a running total in the goods table, and refuses to go below zero.
async function addTo(env, wipe, id, kind, k) {
  const done = await env.DB.prepare(`INSERT INTO goods (wipe_id, discord_id, kind, qty, updated_at) SELECT ?1, ?2, ?3, ?4, ?5 WHERE ?4 >= 0 OR EXISTS (SELECT 1 FROM goods WHERE wipe_id=?1 AND discord_id=?2 AND kind=?3)
    ON CONFLICT (wipe_id, discord_id, kind) DO UPDATE SET qty=qty+?4, updated_at=?5 WHERE qty+?4 >= 0`).bind(wipe.id, id, kind, k, Date.now()).run();
  if (!done.meta.changes) throw new HttpError(400, "That would take the total below zero.");
}

const isGoal = (k) => GOAL_KEYS.includes(k);
const ACTIONS = {
  async payment(env, user, b, wipe) {
    return ACTIONS.payments(env, user, { goal: b.goal, paid: b.paid ? [b.player] : [], unpaid: b.paid ? [] : [b.player] }, wipe);
  },
  // One or many people for one goal. Everyone pays the Landlord.
  async payments(env, user, b, wipe) {
    if (!isGoal(b.goal) || !Array.isArray(b.paid) || !Array.isArray(b.unpaid)) throw new HttpError(400, "That goal isn't in the plan.");
    await mustRun(env, user, "landlord", wipe);
    const fee = goalsFor(wipe.player_count, wipe.t3_plots)[b.goal].fee;
    const names = async (ids) => (await env.DB.prepare("SELECT name FROM people WHERE discord_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all()).results.map((x) => x.name).join(", ");
    const yes = await names(b.paid), no = await names(b.unpaid);
    if (!yes && !no) throw new HttpError(400, "That player isn't on the list. Refresh the player list first.");
    if (b.goal === 3) for (const { id, name } of (await env.DB.prepare("SELECT p.discord_id AS id, p.name FROM payments x JOIN people p USING (discord_id) WHERE x.wipe_id=? AND x.goal=3 AND x.role='own' AND x.discord_id IN (SELECT value FROM json_each(?))").bind(wipe.id, JSON.stringify(b.unpaid)).all()).results) await owedCheck(env, wipe, { id, name }, -2000);
    await env.DB.batch([
      env.DB.prepare(`INSERT OR IGNORE INTO payments SELECT ?1, value, ?2, 'landlord', ?3, ?4, ?5 FROM json_each(?6) WHERE value IN (SELECT discord_id FROM people) AND value NOT IN (SELECT discord_id FROM payments WHERE wipe_id=?1 AND goal=?2)`)
        .bind(wipe.id, b.goal, fee, user.id, Date.now(), JSON.stringify(b.paid)),
      env.DB.prepare("DELETE FROM payments WHERE wipe_id=?1 AND goal=?2 AND discord_id IN (SELECT value FROM json_each(?3))").bind(wipe.id, b.goal, JSON.stringify(b.unpaid)),
    ]);
    if (b.goal === 3) return [yes && `marked as having a T3 plot: ${yes}`, no && `marked as not having a T3 plot: ${no}`].filter(Boolean).join("; ");
    return [yes && `marked as paid: ${yes}`, no && `unmarked as paid: ${no}`].filter(Boolean).join("; ") + ` (goal ${b.goal}, ${money(fee)})`;
  },
  // Someone paid for their own T3 plot. It fills a spot for the clan, so it counts as $2M of extra money.
  async ownplot(env, user, b, wipe) {
    await mustRun(env, user, "landlord", wipe);
    const who = await player(env, b.player), paid = (await env.DB.prepare("SELECT goal FROM payments WHERE wipe_id=? AND discord_id=?").bind(wipe.id, who.id).all()).results.map((x) => x.goal);
    if (await env.DB.prepare("SELECT 1 FROM assignments WHERE wipe_id=? AND role='landlord' AND discord_id=?").bind(wipe.id, who.id).first()) throw new HttpError(409, "The Landlord already gets the settlement's free plot.");
    if (paid.includes(3)) throw new HttpError(409, `${who.name} already has a T3 plot.`);
    const left = [1, 2].filter((g) => !paid.includes(g));
    if (left.length) throw new HttpError(400, `${who.name} still owes Goal ${left.join(" and Goal ")}. Put the money towards that first.`);
    await env.DB.prepare("INSERT INTO payments VALUES (?, ?, 3, 'own', 2000, ?, ?)").bind(wipe.id, who.id, user.id, Date.now()).run();
    return `${who.name} paid for their own T3 plot, $2M`;
  },
  async goods(env, user, b, wipe) {
    if (!Object.hasOwn(GOODS, b.kind)) throw new HttpError(400, "Unknown item.");
    if (!Number.isInteger(b.qty) || b.qty < 0 || b.qty > 99) throw new HttpError(400, "Enter a number from 0 to 99.");
    await mustRun(env, user, GOODS[b.kind].role, wipe);
    const who = await player(env, b.player), quota = GOODS[b.kind].quota[wipe.player_count];
    if (b.kind === "weed" && b.qty > quota) {
      const rows = (await env.DB.prepare("SELECT discord_id AS id, qty FROM goods WHERE wipe_id=? AND kind='weed'").bind(wipe.id).all()).results;
      const extra = rows.filter((x) => x.id !== who.id).reduce((t, x) => t + Math.max(0, x.qty - quota), 0), room = roomForExtras(wipe.player_count), had = rows.find((x) => x.id === who.id)?.qty || 0;
      if (b.qty > had && extra + b.qty - quota > room) throw new HttpError(400, `Both farms are full with this. There's room for ${Math.max(0, room - extra)} extra plants from ${who.name}.`);
    }
    await env.DB.prepare(`INSERT INTO goods (wipe_id, discord_id, kind, qty, updated_at, quota_at) VALUES (?1, ?2, ?3, ?4, ?5, CASE WHEN ?4 >= ?6 THEN ?5 END)
      ON CONFLICT (wipe_id, discord_id, kind) DO UPDATE SET qty=?4, updated_at=?5, quota_at=CASE WHEN ?4 >= ?6 THEN COALESCE(quota_at, ?5) END`).bind(wipe.id, who.id, b.kind, b.qty, Date.now(), quota).run();
    return `set ${who.name}'s ${GOODS[b.kind].name.toLowerCase()} to ${b.qty}`;
  },
  // Extra money lent to the clan.
  async extra(env, user, b, wipe) {
    await mustRun(env, user, "landlord", wipe);
    const who = await player(env, b.player), k = readMoney(b.amount);
    if (k > 0) {
      const paid = (await env.DB.prepare("SELECT goal FROM payments WHERE wipe_id=? AND discord_id=? AND goal IN (1, 2)").bind(wipe.id, who.id).all()).results.map((x) => x.goal);
      const left = [1, 2].filter((g) => !paid.includes(g));
      if (left.length) throw new HttpError(400, `${who.name} still owes Goal ${left.join(" and Goal ")}. Put the money towards that first.`);
    } else await owedCheck(env, wipe, who, k);
    await addTo(env, wipe, who.id, "extra", k);
    return k > 0 ? `added ${money(k)} extra from ${who.name}` : `took ${money(-k)} off ${who.name}'s extra money`;
  },
  async repay(env, user, b, wipe) {
    await mustRun(env, user, "landlord", wipe);
    const who = await player(env, b.player), k = readMoney(b.amount);
    if (k > 0) await owedCheck(env, wipe, who, -k);
    await addTo(env, wipe, who.id, "repaid", k);
    return k > 0 ? `paid back ${money(k)} to ${who.name}` : `took ${money(-k)} off what ${who.name} was paid back`;
  },
  // Money from selling weed or meth, handed to the Landlord. It belongs to the clan, so it isn't a loan.
  async farm(env, user, b, wipe) {
    await mustRun(env, user, "landlord", wipe);
    if (!["weed", "meth"].includes(b.crop)) throw new HttpError(400, "Choose weed or meth.");
    const kind = `${b.crop}cash`, job = ROLES[b.crop].name, k = readMoney(b.amount);
    const holder = (await env.DB.prepare("SELECT discord_id AS id FROM assignments WHERE wipe_id=? AND role=?").bind(wipe.id, b.crop).first())?.id, id = b.player || holder;
    if (!id) throw new HttpError(409, `Choose the ${job} player first, under Leaders.`);
    // Someone who had the job earlier in the wipe can still be corrected.
    if (id !== holder && !(await env.DB.prepare("SELECT 1 FROM goods WHERE wipe_id=? AND discord_id=? AND kind=?").bind(wipe.id, String(id), kind).first())) throw new HttpError(400, `That member isn't the ${job} player.`);
    await addTo(env, wipe, id, kind, k);
    const name = (await env.DB.prepare("SELECT name FROM people WHERE discord_id=?").bind(id).first())?.name || "Unknown";
    return k > 0 ? `added ${money(k)} of ${b.crop} money from ${name}` : `took ${money(-k)} off the ${b.crop} money from ${name}`;
  },
  // Not everyone wants to move to T3. Members say so themselves, and the Landlord or a leader can do it for them.
  async moving(env, user, b, wipe) {
    const id = b.player || user.id;
    if (id !== user.id) await mustRun(env, user, "landlord", wipe);
    if (typeof b.moving !== "boolean") throw new HttpError(400, "Choose moving or not moving.");
    const who = await env.DB.prepare("SELECT name FROM people WHERE discord_id=? AND is_member=1").bind(String(id)).first();
    if (!who) throw new HttpError(400, "That player isn't on the list anymore.");
    if (await env.DB.prepare("SELECT 1 FROM assignments WHERE wipe_id=? AND role='landlord' AND discord_id=?").bind(wipe.id, id).first()) throw new HttpError(409, "The Landlord has to live in the settlement.");
    if (!b.moving && (await env.DB.prepare("SELECT 1 FROM payments WHERE wipe_id=? AND goal=3 AND discord_id=?").bind(wipe.id, id).first())) throw new HttpError(409, `${who.name} already has a T3 plot.`);
    await (b.moving ? env.DB.prepare("DELETE FROM goods WHERE wipe_id=? AND discord_id=? AND kind='stay'").bind(wipe.id, id)
      : env.DB.prepare("INSERT OR REPLACE INTO goods (wipe_id, discord_id, kind, qty, updated_at) VALUES (?, ?, 'stay', 1, ?)").bind(wipe.id, id, Date.now())).run();
    return `${who.name} is ${b.moving ? "moving" : "not moving"} to T3`;
  },
  async research(env, user, b, wipe) {
    const item = Object.hasOwn(ITEM_ROLE, b.item) && ITEM_ROLE[b.item];
    if (!item) throw new HttpError(400, "That item isn't in the plan.");
    await mustRun(env, user, item.role, wipe);
    if (b.done) await env.DB.prepare("INSERT OR IGNORE INTO research VALUES (?, ?, ?, ?)").bind(wipe.id, b.item, user.id, Date.now()).run();
    else await env.DB.prepare("DELETE FROM research WHERE wipe_id=? AND item=?").bind(wipe.id, b.item).run();
    return `${b.done ? "marked as researched" : "marked as not researched"}: ${item.name}`;
  },
  async assign(env, user, b, wipe) {
    leaderOnly(user);
    if (!Object.hasOwn(ROLES, b.role)) throw new HttpError(400, "Unknown role.");
    if (!b.player) {
      await env.DB.prepare("DELETE FROM assignments WHERE wipe_id=? AND role=?").bind(wipe.id, b.role).run();
      return `cleared the ${ROLES[b.role].name} role`;
    }
    const who = await player(env, b.player);
    await env.DB.prepare("INSERT OR REPLACE INTO assignments VALUES (?, ?, ?)").bind(wipe.id, b.role, who.id).run();
    return `gave ${who.name} the ${ROLES[b.role].name} role`;
  },
  async wipe(env, user, b, wipe) {
    leaderOnly(user);
    const name = typeof b.name === "string" ? b.name.trim().slice(0, 80) : "";
    if (!name) throw new HttpError(400, "Enter the server name.");
    if (!Number.isInteger(b.count) || b.count < 1 || b.count > MAX_PLAYERS) throw new HttpError(400, `Enter a number of players from 1 to ${MAX_PLAYERS}.`);
    const starts = Number.isInteger(b.starts) ? b.starts : null, most = maxPlots(b.count);
    const plots = b.plots ?? defaultPlots(b.count);
    if (!Number.isInteger(plots) || plots < 0 || plots > most) throw new HttpError(400, `Enter a number of T3 plots from 0 to ${most}.`);
    if (b.fresh || !wipe) {
      await env.DB.prepare("INSERT INTO wipes (name, starts_at, player_count, t3_plots, created_at) VALUES (?, ?, ?, ?, ?)").bind(name, starts, b.count, plots, Date.now()).run();
      if (wipe) await saveSetting(env, "board_message", ""); // a new wipe gets a new board
      return `started a new wipe: ${name}, ${b.count} players, ${plots} T3 plots with the settlement`;
    }
    await env.DB.prepare("UPDATE wipes SET name=?, starts_at=?, player_count=?, t3_plots=? WHERE id=?").bind(name, starts, b.count, plots, wipe.id).run();
    const before = goalsFor(wipe.player_count, wipe.t3_plots), after = goalsFor(b.count, plots);
    const old = (await env.DB.prepare("SELECT goal, COUNT(*) n FROM payments WHERE wipe_id=? AND goal < 3 GROUP BY goal").bind(wipe.id).all()).results.filter((x) => before[x.goal].fee !== after[x.goal].fee);
    return `changed the wipe details: ${name}, ${b.count} players, ${plots} T3 plots with the settlement${old.length ? `. ${old.map((x) => `${x.n} already paid the old Goal ${x.goal} fee of ${money(before[x.goal].fee)}, the new fee is ${money(after[x.goal].fee)}`).join(". ")}` : ""}`;
  },
  async setup(env, user, b, wipe, origin) {
    if (user.id !== (await ownerId(env))) throw new HttpError(403, "Only the server owner can change the setup.");
    const { roles, channels } = await setupInfo(env);
    const pick = (list, id, label) => {
      if (!id) return "";
      if (!list.some((x) => x.id === id)) throw new HttpError(400, `Choose the ${label} again.`);
      return id;
    };
    if (!b.member_role || !b.wipe_role) throw new HttpError(400, "Choose the Member and Current Wipe roles.");
    const leaders = Array.isArray(b.leader_roles) ? b.leader_roles.map((id) => pick(roles, id, "leader roles")) : [];
    // Giving leader rights to everyone would undo every other rule.
    if (leaders.includes(b.member_role) || leaders.includes(b.wipe_role)) throw new HttpError(400, "Member and Current Wipe can't be leader roles.");
    if (b.accepted_channel && b.accepted_channel === b.uid_channel) throw new HttpError(400, "Accepted applications and UIDs need different channels.");
    const next = { member_role: pick(roles, b.member_role, "Member role"), wipe_role: pick(roles, b.wipe_role, "Current Wipe role"), leader_roles: leaders.join(","),
      accepted_channel: pick(channels, b.accepted_channel, "accepted applications channel"), uid_channel: pick(channels, b.uid_channel, "UID channel"), board_channel: pick(channels, b.board_channel, "board channel"),
      goals_channel: pick(channels, b.goals_channel, "goals channel"), roles_channel: pick(channels, b.roles_channel, "roles channel") };
    if (next.board_channel !== env.BOARD_CHANNEL_ID) next.board_message = "";
    // Keeping only the message id makes the bot check these posts again, and post them again if someone deleted them.
    next.goals_message = next.goals_channel === env.GOALS_CHANNEL_ID ? (env.GOALS_MESSAGE || "").split(":")[0] : "";
    next.roles_message = next.roles_channel === env.ROLES_CHANNEL_ID ? (env.ROLES_MESSAGE || "").split(":")[0] : "";
    next.uid_message = next.uid_channel === env.UID_CHANNEL_ID ? (env.UID_MESSAGE || "").split(":")[0] : "";
    for (const [k, v] of Object.entries(next)) await saveSetting(env, k, v);
    if (origin) await connect(env, origin); // from Discord it is already connected
    await syncPeople(env);
    return "saved the Discord setup";
  },
  // Members add their own UID. Leaders can also add one for someone else.
  async uid(env, user, b) {
    const own = !b.player || b.player === user.id;
    if (!own) leaderOnly(user);
    const who = own ? user : await env.DB.prepare("SELECT discord_id AS id, name FROM people WHERE discord_id=? AND is_member=1").bind(String(b.player)).first();
    if (!who) throw new HttpError(400, "That member isn't on the list. Refresh the player list first.");
    const uid = String(b.uid ?? "").replace(/\s/g, ""), name = cleanName(b.name);
    if (!UID.test(uid)) throw new HttpError(400, "A UID is only numbers, from 4 to 15 of them.");
    if (!name) throw new HttpError(400, "Enter the Rob Run name.");
    const had = await env.DB.prepare("SELECT at FROM uids WHERE discord_id=? AND status='posted'").bind(who.id).first();
    if (had && !user.leader && Date.now() - had.at < 60000) throw new HttpError(429, "You just saved your UID. Wait a minute before you change it.");
    if ((await saveUid(env, `own:${who.id}`, who.id, uid, name, false)) === "duplicate") throw new HttpError(409, "Someone else already has that UID. Check the number, or ask a leader.");
    return own ? "saved their UID" : `saved ${who.name}'s UID`;
  },
  async sync(env, user) {
    leaderOnly(user);
    return `refreshed the player list: ${await syncPeople(env)} playing`;
  },
};

export function leaderOnly(user) { if (!user.leader) throw new HttpError(403, "Only Admins and Moderators can do that."); }
export async function mustRun(env, user, role, wipe) {
  if (user.leader) return;
  const row = await env.DB.prepare("SELECT 1 FROM assignments WHERE wipe_id=? AND role=? AND discord_id=?").bind(wipe.id, role, user.id).first();
  if (!row) throw new HttpError(403, `Only the ${ROLES[role].name} or a leader can change that.`);
}
async function owedCheck(env, wipe, who, k) {
  const rows = (await env.DB.prepare("SELECT discord_id AS id, kind, qty, updated_at, quota_at FROM goods WHERE wipe_id=? AND discord_id=?").bind(wipe.id, who.id).all()).results;
  const mine = (await env.DB.prepare("SELECT discord_id AS id, goal, role, amount, paid_at FROM payments WHERE wipe_id=? AND discord_id=? AND goal=3").bind(wipe.id, who.id).all()).results;
  const owed = tally(wipe, { payments: mine, goods: rows, assignments: {} }).people.get(who.id)?.owed || 0;
  if (owed + k < 0) throw new HttpError(400, `The clan only owes ${who.name} ${owed ? money(owed) : "nothing"}.`);
}
async function player(env, id) {
  const row = isId(id) && (await env.DB.prepare("SELECT discord_id AS id, name FROM people WHERE discord_id=?").bind(id).first());
  if (!row) throw new HttpError(400, "That player isn't on the list. Refresh the player list first.");
  return row;
}

export async function run(env, user, name, body, wipe, origin, from = "") {
  const text = await ACTIONS[name](env, user, body, wipe, origin);
  await env.DB.prepare("INSERT INTO activity (wipe_id, actor, text, at) VALUES (?, ?, ?, ?)").bind(wipe?.id ?? null, user.name, text + from, Date.now()).run();
  return text;
}

async function act(req, env, name, ctx) {
  // Only our own pages may send changes with a cookie.
  if (req.headers.get("Origin") !== new URL(req.url).origin) throw new HttpError(403, "Request blocked.");
  return change(req, env, name, ctx, null);
}
async function change(req, env, name, ctx, user) {
  if (!Object.hasOwn(ACTIONS, name)) throw new HttpError(404, "Not found.");
  user ||= await currentUser(req, env);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") throw new HttpError(400, "Bad request.");
  const wipe = await latestWipe(env);
  if (!wipe && !["wipe", "sync", "setup", "uid"].includes(name)) throw new HttpError(409, "A leader needs to start a wipe first.");
  await run(env, user, name, body, wipe, new URL(req.url).origin);
  if (name === "setup") {
    const problem = await updateBoard(env).catch((e) => e.message);
    return json({ ...(await state(env, user)), setup: await setupInfo(env), problem });
  }
  ctx.waitUntil(updateBoard(env).catch(console.error));
  return json(await state(env, user));
}

/* ---------- setup ---------- */

const VIEW = 1024n, SEND = 2048n, EMBED = 16384n, HISTORY = 65536n, ADMIN = 8n;
// Works out what the bot can do in a channel, the same way Discord does.
export function permissions(channel, roles, me, guildId) {
  const mine = roles.filter((x) => x.id === guildId || me.roles.includes(x.id));
  let p = mine.reduce((t, x) => t | BigInt(x.permissions), 0n);
  if (p & ADMIN) return VIEW | SEND | EMBED | HISTORY;
  const over = channel.permission_overwrites || [], put = (list) => {
    p = (p & ~list.reduce((t, o) => t | BigInt(o.deny), 0n)) | list.reduce((t, o) => t | BigInt(o.allow), 0n);
  };
  put(over.filter((o) => o.id === guildId));
  put(over.filter((o) => o.id !== guildId && me.roles.includes(o.id)));
  put(over.filter((o) => o.id === me.user.id));
  return p & VIEW ? p : 0n;
}
export async function setupInfo(env) {
  const get = async (path) => {
    const res = await bot(env, path);
    if (!res.ok) throw new HttpError(503, res.status === 401 ? "Discord says the Bot Token is wrong. Paste it again in Cloudflare." : "The bot can't see your server. Check that Goblin Den was added to it.");
    return res.json();
  };
  const [roles, channels, me] = await Promise.all([get(`/guilds/${env.GUILD_ID}/roles`), get(`/guilds/${env.GUILD_ID}/channels`),
    get("/users/@me").then((u) => get(`/guilds/${env.GUILD_ID}/members/${u.id}`))]);
  const lacks = (c, needs) => { const p = permissions(c, roles, me, env.GUILD_ID); return needs.filter(([, bit]) => !(p & bit)).map(([name]) => name); };
  const read = [["View Channel", VIEW], ["Read Message History", HISTORY]], write = [["View Channel", VIEW], ["Send Messages", SEND], ["Embed Links", EMBED]];
  return {
    roles: roles.filter((x) => x.id !== env.GUILD_ID && !x.managed).sort((a, b) => b.position - a.position).map((x) => ({ id: x.id, name: x.name })),
    channels: channels.filter((c) => c.type === 0 || c.type === 5).sort((a, b) => a.position - b.position).map((c) => ({ id: c.id, name: c.name, read: lacks(c, read), write: lacks(c, write) })),
    now: { member_role: env.MEMBER_ROLE_ID, wipe_role: env.WIPE_ROLE_ID, leader_roles: (env.LEADER_ROLE_IDS || "").split(",").filter(Boolean),
      accepted_channel: env.ACCEPTED_CHANNEL_ID, uid_channel: env.UID_CHANNEL_ID, board_channel: env.BOARD_CHANNEL_ID, goals_channel: env.GOALS_CHANNEL_ID, roles_channel: env.ROLES_CHANNEL_ID },
  };
}

/* ---------- background jobs ---------- */

async function syncPeople(env) {
  const owner = await ownerId(env, true);
  const found = [];
  for (let after = "0"; ;) {
    const res = await bot(env, `/guilds/${env.GUILD_ID}/members?limit=1000&after=${after}`);
    if (!res.ok) throw new HttpError(503, res.status === 403 ? "Turn on Server Members Intent for the bot in Discord." : "Discord didn't answer. Try again in a minute.");
    const page = await res.json();
    found.push(...page.filter((m) => !m.user.bot).map((m) => access(env, m, owner)));
    if (page.length < 1000) break;
    after = page[page.length - 1].user.id;
  }
  const old = new Map((await env.DB.prepare("SELECT * FROM people").all()).results.map((p) => [p.discord_id, p]));
  const changed = [];
  for (const p of found) {
    const o = old.get(p.id);
    old.delete(p.id);
    if (o ? o.name !== p.name || o.is_member !== p.member || o.is_leader !== p.leader || o.is_playing !== p.playing : p.member) changed.push(p);
  }
  const gone = [...old.values()].filter((o) => o.is_member || o.is_leader || o.is_playing).map((o) => o.discord_id), writes = [];
  if (changed.length) writes.push(env.DB.prepare(`INSERT INTO people (discord_id, name, is_member, is_leader, is_playing)
    SELECT value->>'id', value->>'name', value->>'member', value->>'leader', value->>'playing' FROM json_each(?) WHERE true
    ON CONFLICT (discord_id) DO UPDATE SET name=excluded.name, is_member=excluded.is_member, is_leader=excluded.is_leader, is_playing=excluded.is_playing`).bind(JSON.stringify(changed)));
  if (gone.length) writes.push(env.DB.prepare("UPDATE people SET is_member=0, is_leader=0, is_playing=0 WHERE discord_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(gone)));
  if (writes.length) { await env.DB.batch(writes); await updateBoard(env).catch(console.error); }
  return found.filter((p) => p.playing).length;
}

// Turns an accepted Appy application into plain lines, whichever message layout Appy uses.
export function messageLines(m) {
  const out = [];
  const add = (t) => t && out.push(...String(t).split("\n"));
  add(m.content);
  for (const e of m.embeds || []) { add(e.title); add(e.description); for (const f of e.fields || []) { add(f.name); add(f.value); } }
  const walk = (c) => { add(c.content); (c.components || []).forEach(walk); };
  (m.components || []).forEach(walk);
  return out.map((l) => l.replace(/[*_`]/g, "").trim()).filter(Boolean);
}
export function readApplication(m) {
  const lines = messageLines(m);
  const answer = (re) => {
    const i = lines.findIndex((l) => re.test(l));
    const next = i >= 0 ? lines[i + 1] : null;
    return next && !/^\d+\.\s|^Submission stats/i.test(next) ? next : null;
  };
  const uid = answer(/rob run uid/i)?.replace(/\s/g, "");
  const user = lines.map((l) => l.match(/UserId:\s*(\d{5,20})/i) || l.match(/<@!?(\d{5,20})>/)).find(Boolean)?.[1];
  return { uid: UID.test(uid || "") ? uid : null, name: answer(/rob run username/i), user: user || null };
}

const UID = /^\d{4,15}$/;
const cleanName = (t) => String(t ?? "").replace(/[`|\n]/g, "").trim().slice(0, 32);
// Saves one person's UID. New members also get a "has joined" post. The UID table in Discord is updated separately.
async function saveUid(env, key, user, uid, name, joined) {
  const save = (status) => env.DB.prepare("INSERT OR REPLACE INTO uids VALUES (?, ?, ?, ?, ?, ?)").bind(key, user, uid, name, status, Date.now());
  if (await env.DB.prepare("SELECT 1 FROM uids WHERE uid=? AND discord_id<>? AND status='posted'").bind(uid, user).first()) {
    if (joined) await save("duplicate").run();
    return "duplicate";
  }
  if (joined) {
    const sent = await bot(env, `/channels/${env.UID_CHANNEL_ID}/messages`, { method: "POST", body: JSON.stringify({
      content: `👋 **<@${user}> has joined**\n\`\`\`\n${"UID".padEnd(12)}| Rob Run name\n${uid.padEnd(12)}| ${name}\n\`\`\``,
      allowed_mentions: { users: [user] }, nonce: key, enforce_nonce: true }) });
    if (!sent.ok) throw new Error(`Posting to the UID channel failed: ${sent.status}`);
  }
  await env.DB.batch([env.DB.prepare("DELETE FROM uids WHERE discord_id=?").bind(user), save("posted")]);
  return "posted";
}

async function postUids(env) {
  if (!env.ACCEPTED_CHANNEL_ID || !env.UID_CHANNEL_ID) return;
  const cursor = (await env.DB.prepare("SELECT value FROM meta WHERE key='uid_cursor'").first())?.value || "0";
  const res = await bot(env, `/channels/${env.ACCEPTED_CHANNEL_ID}/messages?limit=50&after=${cursor}`);
  if (!res.ok) throw new Error(`Reading accepted applications failed: ${res.status}`);
  const messages = (await res.json()).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
  let joined = 0;
  for (const m of messages) {
    if (m.author?.bot) {
      const a = readApplication(m);
      if (!a.uid || !a.user) await env.DB.prepare("INSERT OR REPLACE INTO uids VALUES (?, ?, ?, ?, 'unreadable', ?)").bind(m.id, a.user, a.uid, a.name, Date.now()).run();
      else {
        const p = await env.DB.prepare("SELECT name FROM people WHERE discord_id=?").bind(a.user).first();
        if ((await saveUid(env, m.id, a.user, a.uid, cleanName(a.name || p?.name) || "Same as Discord", true)) === "posted") joined++;
      }
    }
    await env.DB.prepare("INSERT OR REPLACE INTO meta VALUES ('uid_cursor', ?)").bind(m.id).run();
  }
  // Move the UID table back under the new posts, so it's always the last thing in the channel.
  if (joined) {
    const old = (env.UID_MESSAGE || "").split(":")[0];
    if (old) await bot(env, `/channels/${env.UID_CHANNEL_ID}/messages/${old}`, { method: "DELETE" });
    await saveSetting(env, "uid_message", "");
    await updateBoard(env);
  }
}

/* ---------- entry points ---------- */

async function handle(req, base, ctx) {
  const { pathname } = new URL(req.url);
  try {
    const env = await configure(base);
    if (pathname === "/api/v1" || pathname.startsWith("/api/v1/")) return await v1(req, env, pathname.slice(8), ctx);
    if (req.method === "GET") {
      if (pathname === "/auth/login" || pathname === "/auth/app") return await login(req, env);
      if (pathname === "/auth/callback") {
        try { return await callback(req, env); }
        catch (e) { console.error(e); return Response.redirect(new URL("/?error=discord", req.url), 302); }
      }
      if (pathname === "/api/state") {
        if (missing(env).length) throw new HttpError(503, "setup");
        return json(await state(env, await currentUser(req, env)));
      }
    }
    if (req.method === "GET" && pathname === "/api/alltime") {
      if (missing(env).length) throw new HttpError(503, "setup");
      await currentUser(req, env);
      return json(await allTime(env));
    }
    if (req.method === "GET" && pathname === "/api/setup") {
      if (missing(env).length) throw new HttpError(503, "setup");
      const user = await currentUser(req, env);
      if (user.id !== (await ownerId(env))) throw new HttpError(403, "Only the server owner can open the setup.");
      return json(await setupInfo(env));
    }
    if (req.method === "POST") {
      if (pathname === "/discord") return await interaction(req, env, ctx);
      if (pathname === "/auth/logout") {
        if (req.headers.get("Origin") !== new URL(req.url).origin) throw new HttpError(403, "Request blocked.");
        const token = cookie(req, "__Host-session");
        if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sha256(token)).run();
        return new Response(null, { status: 204, headers: { "Set-Cookie": setCookie("__Host-session", "", 0) } });
      }
      if (pathname.startsWith("/api/")) {
        if (missing(env).length) throw new HttpError(503, "setup");
        return await act(req, env, pathname.slice(5), ctx);
      }
    }
    return json({ error: "Not found." }, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Something broke on our side. Try again in a minute." }, 500);
  }
}

export default {
  async fetch(req, base, ctx) {
    const { pathname } = new URL(req.url), path = pathname.startsWith("/api/v1/") ? pathname.slice(8) : "";
    const method = Object.hasOwn(SIDEKICK_CALLS, path) ? SIDEKICK_CALLS[path] : null, asking = req.method === "OPTIONS";
    if (!method || !(asking || req.method === method)) return handle(req, base, ctx);
    // Browsers only let another website read a reply that names it. Errors are included, so it can show them.
    const res = asking ? new Response(null, { status: 204 }) : await handle(req, base, ctx);
    res.headers.set("Access-Control-Allow-Origin", SIDEKICK);
    if (asking) {
      res.headers.set("Access-Control-Allow-Methods", method);
      res.headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.headers.set("Access-Control-Max-Age", "3600");
    }
    return res;
  },
  async scheduled(event, base) {
    const env = await configure(base);
    if (missing(env).length) return;
    const jobs = [postUids(env), refreshCommands(env)];
    if (new Date(event.scheduledTime).getUTCMinutes() % 5 === 0) jobs.push(syncPeople(env));
    for (const r of await Promise.allSettled(jobs)) if (r.status === "rejected") console.error(r.reason);
  },
};
