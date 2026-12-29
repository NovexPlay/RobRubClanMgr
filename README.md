# The Goblin Den

The Loot Goblins' clan tracker for Rob Run: goals, payments, weed plants, T3 plots, points and UIDs. It works on the web and inside Discord, with an API for a mobile app. They all use the same data.

Live at https://goblin-den.workslike.workers.dev. It runs on Cloudflare Workers with a D1 database.

**Building the mobile app? Start with [API.md](API.md).**

## Where things are
| File | What it does |
|---|---|
| `src/plan.js` | Prices, fees, roles, research lists, goals and all the rules text. **Most changes happen here.** |
| `src/score.js` | Points, the waiting list, T3 plots, what the clan owes, the leaderboard |
| `src/index.js` | Login, who may do what, saving changes, reading accepted applications |
| `src/discord.js` | The clan board, the #goals and #roles posts, the UID table, buttons and commands |
| `API.md` | How the mobile app logs in, reads and saves data |
| `public/` | The website: `app.js` (pages), `style.css` (look), `icons.js` (icons) |
| `schema.sql` | The database tables |
| `wrangler.jsonc` | Cloudflare settings. The IDs in here are not secret |
| `test/` | Checks that run against a stand-in for Discord, never the real one |
| `test/demo.mjs` | Fills the test copy with a made-up clan and prints app logins |
| `plan.md` | An earlier design. **It doesn't describe this code** |

All money is in thousands: `250` means $250k.

## Change something and publish it
1. Make the change on a new branch and open a pull request into `main`.
2. GitHub runs the checks. The repo owner reviews and approves it.
3. **Merging into `main` publishes it to the live site** through Cloudflare, usually within a few minutes. Changes to `mobile/` or to `.md` files alone don't publish anything.

To undo a publish: Cloudflare, **goblin-den**, **Deployments**, then **Rollback** on an earlier version. That restores the code, not the data.

If you change text or buttons in Discord, raise `VERSION` near the top of `src/discord.js`. The bot then updates its commands and posts within about a minute.

If you change `schema.sql`, the live database does not change by itself. Add the column by hand **before merging**:

    npx wrangler d1 execute goblin-den --remote --command "ALTER TABLE ..."

## Secrets
`DISCORD_CLIENT_SECRET` and `DISCORD_BOT_TOKEN` are stored in Cloudflare. Never put them in these files, in GitHub or in a chat. To replace one:

    npx wrangler secret put DISCORD_BOT_TOKEN

Roles and channels are chosen on the site's Setup page, not in the code.

## Back up the data
The code does not include payments, plants or UIDs. Those are in the database:

    npx wrangler d1 export goblin-den --remote --output backup.sql

Keep that file private, because it holds members' UIDs and login sessions.

## Run the checks on your own computer
You need Node.js 22 or newer.

    npm install
    cp test/dev.vars.example .dev.vars
    bash start-test.sh
    node test/run.mjs
