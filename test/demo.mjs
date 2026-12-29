// Fills the test copy with a made-up clan and prints app logins for it.
// Run "bash start-test.sh" first. Works only on this computer, never on the live site.
import { createHash } from "node:crypto";
const B = "http://localhost:8799", V = B + "/api/v1", verifier = "v".repeat(50);
const cookies = (r) => r.headers.getSetCookie().map((c) => c.split(";")[0]);
const must = async (r, what) => { if (r.ok) return r.status === 204 ? null : r.json(); throw new Error(`${what}: ${r.status} ${await r.text()}`); };

// Set the site up as the owner, the way the Setup page does.
const a = await fetch(B + "/auth/login", { redirect: "manual" }), state = cookies(a)[0];
const back = await fetch(`${B}/auth/callback?code=1&state=${state.split("=")[1]}`, { redirect: "manual", headers: { Cookie: state } });
const owner = cookies(back).find((c) => c.startsWith("__Host-session="));
await must(await fetch(B + "/api/setup", { method: "POST", headers: { Origin: B, "Content-Type": "application/json", Cookie: owner }, body: JSON.stringify({ member_role: "11", wipe_role: "22", leader_roles: ["33", "34"], accepted_channel: "70", uid_channel: "71", board_channel: "72", goals_channel: "74", roles_channel: "75" }) }), "setup");

// The same login the app does, with the stand-in for Discord answering.
async function token(id) {
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const r = await fetch(`${B}/auth/app?code_challenge=${challenge}&state=demo-state`, { redirect: "manual" }), jar = cookies(r);
  const st = jar.find((c) => c.startsWith("__Host-state=")).split("=")[1];
  const done = await fetch(`${B}/auth/callback?code=${id}&state=${st}`, { redirect: "manual", headers: { Cookie: jar.join("; ") } });
  const code = new URL(done.headers.get("location")).searchParams.get("code");
  return (await must(await fetch(V + "/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, code_verifier: verifier }) }), "login")).token;
}
const post = async (t, name, body) => must(await fetch(`${V}/${name}`, { method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }), name);

const boss = await token("1");
await post(boss, "wipe", { name: "Test wipe", starts: Date.now(), count: 7, plots: 3, fresh: true });
await post(boss, "assign", { role: "landlord", player: "10" });
await post(boss, "assign", { role: "weed", player: "2" });
await post(boss, "assign", { role: "meth", player: "3" });
await post(boss, "payments", { goal: 1, paid: ["2", "3", "10"], unpaid: [] });
await post(boss, "payments", { goal: 2, paid: ["3"], unpaid: [] });
await post(boss, "extra", { player: "3", amount: "250k" });

console.log(`Ready. Address: ${V}\n`);
for (const [who, t] of [["Leader (Boss Man)", boss], ["Landlord (Tash)", await token("10")], ["Weed player (Pip)", await token("2")], ["Member (Nova)", await token("4")]]) console.log(`${who}\n  ${t}\n`);
