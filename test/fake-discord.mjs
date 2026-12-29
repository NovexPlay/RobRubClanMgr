// Stand-in for Discord. The login "code" is the user id.
import http from "node:http";
import { generateKeyPairSync, sign } from "node:crypto";
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const KEY = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
const signed = (url, b, age = 0) => { const t = String(Math.floor(Date.now() / 1000) - age), body = JSON.stringify(b); return fetch(url, { method: "POST", body, headers: { "X-Signature-Timestamp": t, "X-Signature-Ed25519": sign(null, Buffer.from(t + body), privateKey).toString("hex") } }); };
const role = (id, name, position, extra) => ({ id, name, position, permissions: "0", managed: false, ...extra });
const roles = [role("9", "@everyone", 0, { permissions: "68608" }), role("55", "Goblin Den", 1, { managed: true }), role("44", "New Recruit", 2), role("11", "Member", 3), role("22", "Current Wipe", 4), role("33", "Moderator", 5), role("34", "Admin", 6), role("35", "Owner", 7)];
const shut = { id: "9", type: 0, allow: "0", deny: "1024" }, open = { id: "55", type: 0, allow: "84992", deny: "0" };
const channels = [["70", "accepted", [shut, open]], ["71", "uid", [shut]], ["72", "payments-tracking", [shut, open]], ["73", "general-chat", []], ["74", "goals", [shut, open]], ["75", "roles", [shut, open]]].map(([id, name, permission_overwrites], position) => ({ id, name, type: 0, position, permission_overwrites }));
const board = { posts: 0, edits: 0, last: null, commands: [], plan: {} };
const R = { member: "11", wipe: "22", mod: "33" };
export const members = {
  1: ["Boss Man", []], 2: ["Pip", ["11", "22"]], 3: ["Dusty", ["11", "22"]], 4: ["Nova", ["11", "22"]], 5: ["New Guy", ["44"]],
  6: ["Watcher", ["11"]], 7: ["Mod Mel", ["11", "33", "22"]], 8: ["<img src=x onerror=alert(1)>", ["11", "22"]], 10: ["Tash", ["11", "22"]], 11: ["Flint", ["11", "22"]],
};
let down = false; export const posts = []; let accepted = [];
const m = (id) => ({ user: { id, username: members[id][0], bot: false }, nick: members[id][0], roles: members[id][1] });
http.createServer(async (q, s) => {
  let body = ""; for await (const c of q) body += c;
  const u = new URL(q.url, "http://x"), out = (d, c = 200) => { s.writeHead(c, { "content-type": "application/json" }); s.end(JSON.stringify(d)); };
  if (u.pathname === "/ctl") { const c = JSON.parse(body); if ("slow" in c) board.slow = c.slow; if ("gone" in c) board.gone = c.gone; if ("down" in c) down = c.down; if (c.roles) members[c.id][1] = c.roles; if (c.kick) delete members[c.kick]; if (c.accepted) accepted = c.accepted; if (c.openUid) channels[1].permission_overwrites.push(open); if (c.crowd) for (let i = 0; i < c.crowd; i++) members[1000 + i] = [`Extra ${String(i).padStart(2, "0")}`, ["11", "22"]]; if (c.empty) for (const k of Object.keys(members)) if (+k >= 1000) delete members[k]; if (c.click) { const r = await signed(c.url, c.click, c.age); return out({ status: r.status, body: r.status === 200 ? await r.json() : null }); } return out({ posts, board }); }
  if (down) return out({}, 500);
  if (u.pathname === "/oauth2/token") return out({ access_token: new URLSearchParams(body).get("code") });
  if (u.pathname === "/users/@me" && q.headers.authorization.startsWith("Bot ")) return out({ id: "50" });
  if (u.pathname === "/guilds/9/members/50") return out({ user: { id: "50", bot: true, username: "Goblin Den" }, roles: ["55"] });
  if (u.pathname === "/guilds/9/roles") return out(roles);
  if (u.pathname === "/guilds/9/channels") return out(channels);
  if (u.pathname === "/applications/fake/guilds/9/commands") { board.commands = JSON.parse(body).map((c) => c.name); return out([]); }
  if (u.pathname === "/applications/@me") { if (q.method === "PATCH") { const r = await signed(JSON.parse(body).interactions_endpoint_url, { type: 1 }); if (r.status !== 200 || (await r.json()).type !== 1) return out({}, 400); board.linked = true; } return out({ verify_key: KEY }); }
  const pm = u.pathname.match(/^\/channels\/(74|75)\/messages(\/.+)?$/);
  if (pm) { const x = board.plan[pm[1]] ||= { posts: 0, edits: 0 }; if (pm[2] && (board.gone || []).includes(pm[1])) return out({ message: "Unknown Message" }, 404); if (pm[2]) x.edits++; else { x.posts++; board.gone = (board.gone || []).filter((k) => k !== pm[1]); } x.last = JSON.parse(body); return out({ id: "p" + pm[1] }); }
  if (u.pathname === "/channels/72/messages") { if (board.slow) await new Promise((r) => setTimeout(r, 400)); board.posts++; board.last = JSON.parse(body); return out({ id: "b" + board.posts }); }
  if (/^\/webhooks\/fake\//.test(u.pathname)) { board.answer = JSON.parse(body).content; return out({}); }
  if (/^\/channels\/72\/messages\//.test(u.pathname)) { board.edits++; board.last = JSON.parse(body); return out({}); }
  if (u.pathname === "/users/@me") return out({ id: q.headers.authorization.slice(7) });
  if (u.pathname === "/guilds/9") return out({ owner_id: "1" });
  if (u.pathname === "/guilds/9/members") return out(Object.keys(members).map(m));
  const g = u.pathname.match(/^\/guilds\/9\/members\/(\d+)$/); if (g) return members[g[1]] ? out(m(g[1])) : out({}, 404);
  if (u.pathname === "/channels/70/messages") return out(accepted.filter((a) => BigInt(a.id) > BigInt(u.searchParams.get("after"))).reverse());
  // The UID table is the only post with an embed in this channel. The order shows what's last.
  const t71 = u.pathname.match(/^\/channels\/71\/messages(?:\/(.+))?$/);
  if (t71 && (t71[1] || JSON.parse(body || "{}").embeds)) {
    const T = board.uid ||= { posts: 0, edits: 0, id: null };
    if (!t71[1]) { T.id = "u" + ++T.posts; T.after = posts.length; T.last = JSON.parse(body); return out({ id: T.id }); }
    if (t71[1] !== T.id) return out({}, 404);
    if (q.method === "DELETE") { T.id = null; s.writeHead(204); return s.end(); }
    T.edits++; T.last = JSON.parse(body); return out({ id: T.id });
  }
  if (u.pathname === "/channels/71/messages" && q.method === "POST") { posts.push(JSON.parse(body)); return out({ id: "1" }); }
  out({}, 404);
}).listen(9911);
