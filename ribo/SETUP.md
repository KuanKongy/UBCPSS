# Ribo setup runbook

In order, from nothing to deployed, roughly 30 minutes. You'll touch the Discord Developer Portal, your Discord server, the Supabase SQL editor, and Railway.

## 1. Create the Discord application

1. Go to <https://discord.com/developers/applications>, click **New Application**, name it `Ribo`.
2. On **General Information**: upload `ribo/assets/ribo-1024.png` as the App Icon, and copy the **Application ID** — this is `DISCORD_APP_ID`.
3. On the **Installation** tab: set **Install Link** to **None** and save. Discord refuses to make a bot private while it still has a default install link ("Private application cannot have a default authorization link").
4. On the **Bot** tab:
   - Upload `ribo/assets/ribo-1024.png` as the bot avatar and `ribo/assets/ribo-banner.png` as the **Banner**.
   - Click **Reset Token** and copy it — this is `DISCORD_TOKEN` (shown only once).
   - Leave all three privileged intents **off**. Ribo only needs the plain Guilds intent.
   - Turn **Public Bot off** so only you can invite it.

## 2. Invite the bot to the server

Open this URL with your Application ID in place of `APP_ID`:

```
https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot%20applications.commands&permissions=52224
```

`52224` is View Channels, Send Messages, Embed Links, Attach Files, and Read Message History. Pick the UBCPSS server and authorize.

## 3. Create the channels

Two channels. Members file requests in the first; reviewers approve them in the second. Every reply Ribo sends in the request channel is ephemeral, so members never see each other's requests and the channel stays empty.

**#website-requests** (members):

1. Hover over the category you want it in and click the **+** that appears.
2. Keep the type as Text, name it `website-requests`, leave the Private Channel toggle **off**, click Create.
3. Open the channel's gear icon → **Permissions**. First click **+** next to Roles/Members, add your admin role (or yourself), and set **Send Messages** to the green ✓. Save.
4. Now select **@everyone** and set **Send Messages** to the red ✗. Save. (If you skip step 3, Discord blocks this with "you cannot deny this permission to @everyone because it will deny it to you as well".)
5. Leave **View Channel** and **Use Application Commands** allowed for @everyone. Members can now run slash commands there but can't chat.

**#website-review** (admins):

1. Hover over your private/committee category and click the **+**.
2. Keep the type as Text, name it `website-review`, turn the Private Channel toggle **on**, click Next.
3. On the "Add members or roles" screen, add your admin role **and add Ribo itself**, then Create. The bot must be added explicitly — it doesn't have your committee roles.

**Lock commands to those channels:**

1. Open **Server Settings → Integrations** and click **Ribo**.
2. In the Channels section, turn **off** "All Channels", then add `#website-requests` and `#website-review`. Commands now fail everywhere else.

Notifications are sent by DM. A member with DMs off can always check `/my-requests`. If you ever want a public fallback channel instead, create one and set it as `notify` in step 6 — it's optional.

You don't need to copy any channel IDs: `/admin-config channels` in step 6 uses Discord's channel picker.

## 4. Apply the database migration

Supabase dashboard → **SQL Editor** → paste the whole of `supabase/migrations/0004_ribo.sql` → **Run**. It only *adds* `ribo_*` tables and one function; nothing existing is modified. Run it once — it uses plain `create table`, so it is not re-runnable.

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

The two Copy ID entries only appear when Developer Mode is on: User Settings → Advanced → **Developer Mode**.

Then:

```bash
npm run register   # pushes the slash commands to your guild
npm run dev
```

You should see `ribo is up 🧬`, and `/help` should answer in the server.

## 6. First-run configuration (you, as superadmin)

In Discord:

1. `/admin-config channels` → pick `review:` #website-review. Leave `notify` unset: notifications go by DM only.
2. `/admin-roles add tier:reviewer role:@Admins`, and repeat for `admin` and `superadmin`. Set `submitter` to whatever role may file requests, e.g. your member role or @everyone.
3. Optional: `/admin-config settings` for auto-publish and photo/request limits, and `/admin-config digest` for the daily reminder hour (defaults to 9:00 America/Vancouver).

## 7. Deploy on Railway

1. railway.app → **New Project → Deploy from GitHub repo** → pick this repo.
2. Service → **Settings**: set **Root Directory** to `ribo`. Everything else is automatic — build and start commands are detected from package.json, and the health check comes from `ribo/railway.json`.
3. Service → **Variables**: add the same six vars from step 5, pasting the values yourself. `PORT` is injected by Railway automatically.
4. Deploy. Logs should end with `ribo is up 🧬`.
5. Stop your local `npm run dev` so only one instance is running — two instances would double-handle interactions.

Commands were already registered in step 5. Re-run `npm run register` (locally, same `.env`) whenever a Ribo update changes command definitions.

## 8. Post-deploy checklist

Run one of each end-to-end and confirm on ubcpss.ca with a hard refresh:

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

Pushes that only touch `ribo/` don't need a site rebuild. In the Vercel project → Settings → Git → **Ignored Build Step**:

```bash
git diff --quiet HEAD^ HEAD -- . ':(exclude)ribo'
```

Exit code 0 (no site changes) skips the build.

## Staging (optional)

A free second Supabase project, a second Discord server, and a second Discord application ("Ribo Dev") give you a full staging copy: apply `0004_ribo.sql` plus the earlier site migrations there, point a local `.env` at it, and test risky changes before they touch production.
