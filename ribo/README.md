# Ribo 🧬

Discord bot for UBC Project STEM Search that turns website content management
into a request → review → approve → publish pipeline. Members ask for changes
with slash commands; reviewers approve them on a card in a private channel;
approved changes are written straight into the same Supabase tables the site
reads, so they're live on ubcpss.ca on the next page load. No rebuilds, no
DMing admins.

Named after the ribosome: requests come in as mRNA, reviewers proofread,
and the change is synthesized into the site.

First time here? **[SETUP.md](./SETUP.md)** is the step-by-step runbook
(Discord app, channels, migration, Railway).

## What it covers

Full parity with the `/admin` dashboard:

| Site content | Command |
|---|---|
| Events (incl. current-event banner, tag colors) | `/request-event` |
| Team members & execs (incl. profile photos) | `/request-member` |
| Gallery albums, photo uploads, captions, ordering | `/request-gallery` |
| Club email, signup link, site buttons | `/request-contact` |
| Testimonials, FAQ, partners (logos), stats, linked events, site links | `/request-content` |
| Deleting anything (protected links refused) | `/request-delete` |
| Several changes across any tables, approved as one | `/request-batch` |
| Anything else, in your own words (freeform suggestion) | `/suggest` |

Reorder and publish/hide are actions on the relevant command. Everyone can
track their own requests with `/my-requests` and `/request-details`.

Review side: approve/reject/request-changes buttons on each card,
`/admin-requests` queue, `/admin-review`, `/admin-approve`, `/admin-reject`,
`/admin-stats`, `/admin-sync`, plus a **daily digest** that pings reviewers
when requests are waiting (configure with `/admin-config digest`).

## How a request lives

```
draft ──submit──▶ pending ──claim──▶ under_review
                     │                   │
                     ├──── approve ◀─────┤──── request changes ──▶ changes_requested
                     ▼                                                  │ resubmit
                 approved ──publish──▶ published ✓                      ▼ (revision+1)
                     │                                               pending
                     └──▶ failed ──retry──▶ published ✓
```

Approve publishes immediately by default (`auto_publish` — flip it with
`/admin-config settings` to get a separate Publish button).

## Architecture notes

- **Standalone service** in `ribo/` — its own package.json and tsconfig; the
  website build never sees it.
- **Atomic publishing**: each approved request compiles to a *write plan*
  (ordered ops) executed by one Postgres function,
  `ribo_publish_request` (see `supabase/migrations/0004_ribo.sql`), in a
  single transaction with a row lock. Double-approvals are no-ops; a
  cross-table batch is all-or-nothing; `is_current` switches clear the old
  banner in the same transaction.
- **Stateless buttons**: every custom id is `1:ns:action:args` with the
  request UUID inside; all state lives in `ribo_*` tables, so restarts and
  the 15-minute interaction-token limit don't matter.
- **Images** mirror the site's pipeline exactly (`src/admin/imageTools.ts`):
  gallery lg≤1600/md≤800/thumb≤400 WebP q78 with ratio+width recorded,
  avatars 480×480 q82, logos ≤256 q82; same bucket paths and filenames.
  Uploads stage under `_ribo/{requestId}/` and move to their final paths at
  publish (storage first, DB second); reject/cancel cleans staging, and
  `/admin-sync` sweeps anything a crash leaves behind.
- **Permissions**: five tiers (member < submitter < reviewer < admin <
  superadmin) mapped from Discord roles via `/admin-roles`, checked
  server-side on every interaction. `RIBO_SUPERADMIN_DISCORD_ID` bootstraps
  the first superadmin.
- **New tables** (`ribo_requests`, `ribo_request_revisions`,
  `ribo_audit_log`, `ribo_config`, `ribo_uploads`) are service-role only
  (RLS enabled, zero policies). Existing site tables, policies and
  functions are untouched.

## Running locally

```bash
cd ribo
npm install
cp .env.example .env      # fill it in (see SETUP.md)
npm run register          # push slash commands to the guild (re-run when commands change)
npm run dev               # tsx watch
```

`GET /healthz` reports gateway status (Railway health check uses it).

## Tests

```bash
npm test
```

Unit tests cover the custom-id codec, the status machine, permissions,
every content type's validation, and the write plans ("what does approving
this actually write"). Integration tests run the full
submit → approve → publish lifecycle against an in-memory Supabase fake
with a JS mirror of the publish RPC: exact rows written, sort_order
appends, duplicate approvals, failure + retry, resubmit revisions, and
batch atomicity (one bad item rolls back everything).

## Adding a content type

1. Schema module in `src/core/validation/` (form fields + parse + labels),
   registered in `validation/index.ts` and `CONTENT_TYPES` in `types.ts`.
2. Add the table to the whitelist in `ribo_publish_request`
   (`0004_ribo.sql`) — new migration.
3. Expose it in a command (usually a new choice in `/request-content`).
4. Special write semantics? Extend `opsForItem` in `src/core/publish/ops.ts`.

## Troubleshooting

- **"This control is from an older Ribo version"** — a card predates a
  custom-id format change; re-open via `/admin-review id:<n>`.
- **Approve worked but nothing on the site** — check the card: `failed`
  shows the SQL error and a Retry button. `/admin-sync` lists stuck
  requests.
- **Bot silent** — `/healthz`, then Railway logs. Interactions require the
  commands to be registered (`npm run register`) in *that* guild.
- **DMs not arriving** — the member has server DMs off. If a notify channel
  is configured Ribo falls back to it; otherwise they can always check
  `/my-requests`.

⚠️ Never run `scripts/seed-cms.mjs` at the repo root against the production
Supabase — it wipes and reseeds every content table.
