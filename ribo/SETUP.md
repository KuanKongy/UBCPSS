# Ribo setup runbook

In order, from nothing to deployed. ~30 minutes. You'll touch the Discord
Developer Portal, your Discord server, the Supabase SQL editor, and Railway.

## 1. Create the Discord application

1. <https://discord.com/developers/applications> → **New Application** → name it `Ribo`.
2. **General Information**: upload `ribo/assets/ribo-1024.png` as the App Icon.
   Copy the **Application ID** → this is `DISCORD_APP_ID`.
3. **Installation** tab: set **Install Link** to **None** and save. Discord
   refuses to make a bot private while it still has a default install link
   ("Private application cannot have a default authorization link").
4. **Bot** tab:
   - Upload `ribo/assets/ribo-1024.png` as the bot avatar too, and
     `ribo/assets/ribo-banner.png` as the **Banner**.
   - **Reset Token** → copy it → this is `DISCORD_TOKEN` (shown once).
   - Privileged intents: leave **all three OFF** (Ribo only needs the plain Guilds intent).
   - Turn **Public Bot OFF** so only you can invite it.

## 2. Invite the bot to the server

Open this URL (replace `APP_ID`):

```
https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot%20applications.commands&permissions=52224
```

`52224` = View Channels + Send Messages + Embed Links + Attach Files + Read
Message History. Pick the UBCPSS server, authorize.

## 3. Create the channels

Exactly two:

1. **#website-requests** — for members. This is the only place commands work
   (locked down below). Every Ribo reply is ephemeral, so members never see
   each other's requests and the channel stays empty. Recommended: deny
   **Send Messages** for @everyone so nobody can chat in it — slash commands
   still work without it.
2. **#website-review** — *private*: reviewers/admins **and Ribo** only (add
   the bot or its role explicitly). Review cards with Approve/Reject buttons
   land here, and the daily digest too.

Then lock commands to those channels: Server Settings → **Integrations →
Ribo** → under **Channels**, turn off *All Channels* and add
#website-requests and #website-review. Commands now fail everywhere else,
and members can't see the review channel at all.

Notifications are sent by DM. If a member has DMs off, they can still check
`/my-requests` any time. (If you ever want a public fallback channel
instead, create one and set it as `notify` in step 6 — optional.)

(No need to copy channel IDs — `/admin-config channels` in step 6 uses
Discord's channel picker.)

## 4. Apply the database migration

Supabase dashboard → **SQL Editor** → paste the whole of
`supabase/migrations/0004_ribo.sql` → **Run**. It only *adds* `ribo_*`
tables and one function; nothing existing is modified. Safe to re-run? No —
run it once (it uses plain `create table`).

## 5. Run the bot locally once

```bash
cd ribo
npm install
cp .env.example .env
```

Fill `.env`:

| Var | Where it comes from |
|---|---|
| `DISCORD_TOKEN` | step 1, Bot tab |
| `DISCORD_APP_ID` | step 1, General Information |
| `DISCORD_GUILD_ID` | right-click the server name → Copy Server ID |
| `SUPABASE_URL` | Supabase → Settings → API (same project as the site) |
| `SUPABASE_SERVICE_ROLE_KEY` | same page, **service_role** key — server-side only, never Vercel |
| `RIBO_SUPERADMIN_DISCORD_ID` | right-click yourself → Copy User ID |

Then:

```bash
npm run register   # pushes the slash commands to your guild
npm run dev
```

You should see `ribo is up 🧬` and `/help` should answer in the server.

## 6. First-run configuration (you, as superadmin)

In Discord:

1. `/admin-config channels` → pick `review:` #website-review (leave `notify`
   unset: notifications go by DM only)
2. `/admin-roles add tier:reviewer role:@Admins` (repeat for `admin`,
   `superadmin`, and set `submitter` to whatever role may file requests —
   e.g. @Exec or @everyone's member role).
3. Optional: `/admin-config settings` (auto-publish on/off, photo & request
   limits) and `/admin-config digest` (hour, timezone — defaults to 9:00
   America/Vancouver).

## 7. Deploy on Railway

1. railway.app → **New Project → Deploy from GitHub repo** → pick this repo.
2. Service → **Settings**:
   - **Root Directory**: `ribo`
   - Build: `npm ci && npm run build` · Start: `npm start` (Railway's
     Node defaults usually detect this; set them explicitly if not)
   - **Health check path**: `/healthz`
3. Service → **Variables**: add the same six vars from step 5 (paste the
   values yourself). `PORT` is injected by Railway automatically.
4. Deploy. Logs should end with `ribo is up 🧬`.
5. Stop your local `npm run dev` so only one instance is running (two
   instances would double-handle interactions).

Commands were already registered in step 5; re-run `npm run register`
(locally, same `.env`) whenever a Ribo update changes command definitions.

## 8. Post-deploy checklist

Run one of each end-to-end, confirm on ubcpss.ca (hard-refresh):

- [ ] `/request-content type:FAQ action:add` → approve → FAQ appears on the site
- [ ] `/request-event action:add current:true` → approve → banner switches
- [ ] `/request-member action:edit` with a photo attached → approve → new photo
- [ ] `/request-gallery action:upload` with 2–3 photos to a **new** album → captions → approve
- [ ] A request → **Request changes** → requester gets the DM → **Resubmit** → approve
- [ ] Press Approve twice fast → second click says someone beat you to it
- [ ] `/request-delete` on a protected site link → politely refused
- [ ] `/request-batch`: one FAQ edit + one member role change → one approve → both live
- [ ] `/admin-sync` → "Everything lines up"

## Vercel note (optional, recommended)

Pushes that only touch `ribo/` don't need a site rebuild. In the Vercel
project → Settings → Git → **Ignored Build Step**:

```bash
git diff --quiet HEAD^ HEAD -- . ':(exclude)ribo'
```

Exit code 0 (no site changes) skips the build.

## Staging (optional)

A free second Supabase project + a second Discord server + a second Discord
application ("Ribo Dev") gives a full staging copy: apply `0004_ribo.sql`
plus the earlier site migrations there, point a local `.env` at it, and
test risky changes before they touch production.
