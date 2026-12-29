# The Goblin Den API (version 1)

For the mobile app. It reads and writes the same data as the website and the Discord bot, with the same access rules.

- **Address:** `https://goblin-den.workslike.workers.dev/api/v1`
- **Format:** JSON both ways
- **Money:** in thousands. `250` means $250k
- **Times:** milliseconds since 1970, UTC
- **People:** identified by their Discord user ID, as text

## Log in
Members log in with Discord. The app never sees a password or any clan secret, and it needs no key of its own. This is the standard "PKCE" flow, which most login libraries support.

1. Make two random values: a `code_verifier` (43 to 128 characters: letters, numbers, `-`, `_`) and a `state`. Keep both on the phone.
2. Work out `code_challenge`: the SHA-256 of `code_verifier`, as base64url without `=`.
3. Open this in the phone's secure login browser (iOS `ASWebAuthenticationSession`, Android Custom Tabs, Expo `WebBrowser.openAuthSessionAsync`), not in a web view:

       https://goblin-den.workslike.workers.dev/auth/app?code_challenge=CHALLENGE&state=STATE

4. After Discord, the browser returns to `goblinden://login?code=CODE&state=STATE`. Register the `goblinden` link in the app. Check that `state` matches yours.
5. Within 2 minutes, swap the code for a token. Each code works once.

       POST /api/v1/token
       { "code": "CODE", "code_verifier": "VERIFIER" }

       200 { "token": "64 characters", "expires_at": 1801121284000 }

Keep the token in the phone's secure storage (Keychain or Keystore), and send it with every request:

    Authorization: Bearer TOKEN

It lasts 30 days. Access is checked against Discord every 2 minutes, so someone who loses the Member role is locked out even with a valid token.

If login fails, the link has `error` instead of `code`:

| `error` | Meaning |
|---|---|
| `login` | Cancelled or expired. Try again |
| `server` | Not in our Discord server |
| `member` | Doesn't have the Member role yet |
| `discord` | Discord didn't answer. Try again in a minute |
| `setup`, `unfinished` | The site isn't set up yet |

Log out with `POST /api/v1/logout`. It returns 204, and the token stops working.

## Android
Add the return link to the activity that handles login:

```xml
<activity android:name=".LoginActivity" android:exported="true" android:launchMode="singleTask">
  <intent-filter>
    <action android:name="android.intent.action.VIEW" />
    <category android:name="android.intent.category.DEFAULT" />
    <category android:name="android.intent.category.BROWSABLE" />
    <data android:scheme="goblinden" android:host="login" />
  </intent-filter>
</activity>
```

Making the two values and opening the login, in Kotlin (needs `androidx.browser`):

```kotlin
val flags = Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
fun random() = Base64.encodeToString(ByteArray(32).also { SecureRandom().nextBytes(it) }, flags)

val verifier = random()   // save both: Android may close the app while the browser is open
val state = random()
val challenge = Base64.encodeToString(
    MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)), flags)

CustomTabsIntent.Builder().build().launchUrl(this, Uri.parse(
    "https://goblin-den.workslike.workers.dev/auth/app?code_challenge=$challenge&state=$state"))
```

Read `code` and `state` from `intent.data` in both `onCreate` and `onNewIntent`.

## Build and test without touching the live clan
**The live address changes real clan data and the Discord board.** Build against the test copy instead. It runs on your own computer with a made-up clan and a stand-in for Discord. You need Node.js 22 or newer, and Git Bash or WSL on Windows.

    npm install
    cp test/dev.vars.example .dev.vars
    bash start-test.sh
    node test/demo.mjs

The last command prints a token for a leader, the Landlord, the Weed player and a normal member, so you can see what each one may do. Try one:

    curl http://localhost:8799/api/v1/state -H "Authorization: Bearer TOKEN"

To reach it from an Android emulator or a phone on USB, run this, then use `http://localhost:8799/api/v1` in the app:

    adb reverse tcp:8799 tcp:8799

Android blocks plain `http` by default, so allow it for `localhost` in the debug build only (`network_security_config`). `start-test.sh` empties the test copy each time, so run `demo.mjs` again for new tokens.

The Discord login screen works only on the live site. To test it there, you need the Member role in the clan's Discord. Logging in and reading change nothing.

## Read
| Address | Returns |
|---|---|
| `GET /state` | Everything the app shows for the current wipe |
| `GET /alltime` | The leaderboard across all wipes |
| `GET /` | The API's name and version. No login needed |

### What's in `/state`
| Field | What it is |
|---|---|
| `me` | `id`, `name`, `leader`, `owner`, `playing`, and `uid` (`{uid, name}` or null) |
| `wipe` | `name`, `starts_at`, `ends_at`, `player_count`, `t3_plots`. **Null when no wipe has started** |
| `players` | Everyone on this wipe's list |
| `assignments` | Who has each role: `landlord`, `weed`, `meth` |
| `plan` | Fees, quotas, research lists, rules and the clan's aim. Show this text instead of copying it into the app |
| `payments` | Who has paid which goal. Goal 3 means they have a T3 plot, and `role: "own"` means they paid for it |
| `research` | IDs of finished research. Names and prices are in `plan.roles` |
| `tracker` | The clan progress bars: `title`, `from`, `have`, `need`, `research` |
| `score.people[id]` | One member: plants, reagents, extra money, `owed`, `points`, `paid1`, `paid2`, `paid3` |
| `score.line` | The T3 plot waiting list, first place first |
| `score.rank` | This wipe's leaderboard, first place first |
| `score.homes` | T3 plots: given, still needed, empty spots, and `next` (who gets one now) |
| `activity`, `uids` | Leaders only: recent changes, and everyone's UID |

`score` and `tracker` are missing when `wipe` is null.

There's no live connection. Fetch `/state` when the app opens or comes back to the front, on pull-to-refresh, and about once a minute while it's on screen.

## Write
Every change is `POST /api/v1/NAME` with a JSON body. A successful one returns the new `/state`, so the app can redraw from the reply. Send `Content-Type: application/json`. The Discord board updates by itself.

"Landlord" below means the Landlord or any leader.

| Name | Body | Who |
|---|---|---|
| `payment` | `{ "player": ID, "goal": 1, "paid": true }` | Landlord |
| `payments` | `{ "goal": 3, "paid": [IDs], "unpaid": [IDs] }` | Landlord |
| `ownplot` | `{ "player": ID }` They paid $2M for their own T3 plot | Landlord |
| `extra` | `{ "player": ID, "amount": "250k" }` | Landlord |
| `repay` | `{ "player": ID, "amount": "250k" }` | Landlord |
| `farm` | `{ "crop": "weed" or "meth", "amount": "1.5m" }` | Landlord |
| `research` | `{ "item": "landlord-1-0", "done": true }` | Landlord |
| `goods` | `{ "player": ID, "kind": "weed" or "reagent", "qty": 4 }` Sets the total | Weed or Meth player, or a leader |
| `moving` | `{ "moving": false }` Add `player` to answer for someone else | Yourself, or the Landlord |
| `uid` | `{ "uid": "12345678", "name": "Rob Run name" }` Add `player` for someone else | Yourself, or a leader |
| `assign` | `{ "role": "landlord", "player": ID }` Use `null` to clear it | Leaders |
| `wipe` | `{ "name": "US-0 4174", "starts": ms or null, "count": 10, "plots": 4, "fresh": false }` | Leaders |
| `sync` | `{}` Refreshes the player list from Discord | Leaders |

- **Amounts** are text, as a person would type them: `250k`, `1.5m`, `-250k` to undo.
- **`fresh: true` starts a new wipe** and clears the current board. Ask the person to confirm first.
- Choosing Discord roles and channels stays on the website.

### Sending a change twice
Phones lose signal, and `extra`, `repay` and `farm` **add** money, so sending one twice would count twice. Send a new random ID with each change, and reuse the same ID only when retrying that change:

    Idempotency-Key: 5f1c2a9e-0b7d-4e55-9a43-1f2f0c3b8d11

The same ID is counted once within 24 hours.

## Other websites that read our data
A website can be allowed to read the clan's data, but never change it. The list is fixed in `src/index.js`, and today it holds one:

| Website | Login returns to |
|---|---|
| Rob Run Sidekick, `https://rob-run-sidekick.apps.grok.bot` | `https://rob-run-sidekick.apps.grok.bot/goblin/callback` |

It logs in the same way as the app, with one addition: name the return address, exactly as listed and URL-encoded.

    https://goblin-den.workslike.workers.dev/auth/app?code_challenge=CHALLENGE&state=STATE&redirect_uri=https%3A%2F%2Frob-run-sidekick.apps.grok.bot%2Fgoblin%2Fcallback

Without `redirect_uri`, the login returns to `goblinden://login`. Any address that isn't on the list gets a 400.

- **Its pages may call** `POST /token`, `POST /logout`, `GET /state` and `GET /alltime` from a browser, with the `Authorization` and `Content-Type` headers. Don't send cookies (`credentials`).
- **Its tokens are read-only.** Every change gets a 403, wherever it's sent from.
- Members see what they would see on our site, so a leader's login also returns `activity` and `uids`. Don't show those to anyone else.

## Errors
Errors look like `{ "error": "A sentence you can show to the person." }`

| Status | Meaning | What the app should do |
|---|---|---|
| 400 | Something in the request is wrong | Show the message |
| 401 | Not logged in, or the token has ended | Delete the token and show the login |
| 403 | Not allowed to do this | Show the message |
| 404 | No such address | Check the name |
| 409 | Not possible right now, such as no wipe started | Show the message |
| 429 | Too soon after the last change | Show the message |
| 500, 503 | Our side or Discord is having trouble | Try again in a minute |

## Rules for changing this API
Adding fields is fine, so the app should ignore ones it doesn't know. Anything that removes or renames a field goes into `/api/v2`, so older versions of the app keep working.
