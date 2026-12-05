# Wizards Among Us — «Чарівники поруч»

A Ukrainian social project that connects **parents of children displaced by the war** with **volunteers** who fulfill a child's wish during seasonal campaigns (New School Year, Christmas, …). Parents submit an application per child; volunteers browse approved children, claim one, and coordinate delivery over Telegram; parents confirm receipt.

**Status:** in development. UI language: Ukrainian (`uk`).

> ⚠️ This app handles **personal data about children**. Privacy and safety are first-class requirements, not polish. Read the "Guardrails" section before writing any code.

---

## Source of truth

The full specification lives in **[`docs/wizards-among-us-build-plan.md`](docs/wizards-among-us-build-plan.md)**. It is authoritative. This README is the *how we work* layer; the plan is the *what we build* layer. If they ever disagree, the plan wins — and open an issue to reconcile them.

The plan includes a designer-facing chapter (Appendix A) that can be shared with a designer independently.

---

## Tech stack

- **Next.js (App Router) + TypeScript** — responsive, mobile-first.
- **Tailwind CSS** for styling.
- **Drizzle ORM** + **Postgres** (the database is treated as plain, portable Postgres behind `DATABASE_URL`).
- **App-layer auth** (Auth.js / NextAuth v5, or better-auth) storing sessions in our own Postgres. Telegram Login Widget for parents/volunteers; email + password for admins.
- **Cloudflare**: R2 (S3-compatible file storage) and Turnstile (captcha) — used as plain APIs, callable from any host.
- **Domain**: `wizards-among-us.pp.ua`, registered at **NIC.UA**, which also serves DNS (`ns10/11/12.uadns.com`).
- Deploy target: **Heroku** (any Node host works — the app is host-agnostic; see [Deploying](#deploying-heroku)).

---

## How we work with Claude Code

**Build the project one phase at a time.** Do not scaffold everything at once. For **each** phase:

1. **Restate** what you're about to build and list any decisions or env vars you need from a human.
2. **Wait** for an explicit go-ahead.
3. **Implement** in a single focused branch / PR.
4. **Show DB migrations / SQL before applying them.**
5. Add **tests** and a short **README/docs** note for what you built.
6. **Stop and wait for review** before starting the next phase.

Never commit secrets. Never introduce a hosting-provider-specific dependency (keep it portable — see Guardrails). When in doubt about a product decision, ask rather than assume.

### Build phases (see plan §3 / §13 for detail)

| Phase | What | Key output |
|---|---|---|
| 0 | Infra & scaffold | Next.js + TS + Tailwind, i18n (`uk`), deploys a hello build |
| 1 | Data layer | Drizzle schema + migrations for all tables; server-layer authz helpers |
| 2 | Public site + indexing policy | Landing + info pages; crawler/noindex policy |
| 3 | Auth | Telegram login (`users` + `identities`); admin email/password (`admins`) |
| 4 | Parent flow | Multistep application form + Turnstile + uploads; my applications (edit-lock) |
| 5 | Admin flow | Campaigns (status + intake + kill switch), moderation queues, export |
| 6 | Volunteer flow | Children list + filters, atomic claim, my claims |
| 7 | Fulfilment loop | Confirmation upload → `fulfilled`; look up my volunteer; reviews |
| 8 | Hardening | Rate limits, validation, audit logging, backups, monitoring, a11y |

---

## Repo conventions

- **TypeScript everywhere**; shared **zod** schemas for validation, reused on client and server.
- **Enums as readable text** (`text` + `CHECK`, or Drizzle `pgEnum`) mapped to TS string-literal unions — never integer-backed enums. DB values must be human-readable (`status = 'approved'`, not `3`).
- **Authorization in the server layer** (server actions / route handlers) via reusable `getSessionActor()` / `requireAdmin()` helpers — not client-side checks. Optional later: Postgres RLS via `SET LOCAL app.current_user_id`.
- **Portability is a hard rule.** The app may depend only on: a Postgres `DATABASE_URL`, S3-compatible storage creds, and an app-layer auth library that stores to that Postgres. No provider-managed identity tables, no BaaS-only APIs in the schema.
- **i18n:** all copy in `uk` locale files; structure so a second language can be added later.
- **Migrations** are code-defined (Drizzle) and reviewed before running.
- One PR per phase; keep changes reviewable.

---

## Guardrails (do not regress these)

- **Child-data privacy.** Minimize what's stored and exposed. The volunteer **browse card** shows only non-sensitive fields (child first name, age, current region, gift description + price). `current_town`, `delivery_information`, `parent_name`, and the family's Telegram are revealed **only to the volunteer who claims**, never on the public list. Log every view/claim/export of child data in `audit_log`.
- **Indexing policy.** Only the landing page (`/`) is indexable. Everything else is `noindex`; all data-bearing routes sit behind auth + server-layer authorization regardless.
- **Consent & retention.** Explicit consent checkbox on the parent form (store timestamp/version). Archived-campaign data is not kept forever — honor the retention policy once defined.
- **Secrets** never enter the repo. Use env vars / a secrets manager.
- **No lock-in.** Nothing hosting-provider-specific in the schema or data access.

---

## Environment variables

Copy `.env.example` → `.env.local` and fill in. Never commit real values.

```
# Database (plain Postgres — Heroku Postgres in staging/production; any Postgres works)
DATABASE_URL=           # local: postgresql://wau:wau@localhost:5433/wau
DIRECT_DATABASE_URL=    # optional: a separate migration-only string (not used on Heroku)

# Auth
AUTH_SECRET=            # session/JWT signing
FILE_LINK_SECRET=       # signs the export's photo links; rotate to revoke them all
TELEGRAM_BOT_TOKEN=     # secret; the bot that messages people
TELEGRAM_CLIENT_ID=     # Telegram login (OpenID Connect): the bot's numeric id
TELEGRAM_CLIENT_SECRET= # secret; BotFather → bot → Login Widget (OpenID Connect)
TELEGRAM_BOT_USERNAME=  # the bot's @username (no @); used by notify:backfill
ADMIN_ALLOWLIST=        # comma-separated emails allowed to self-provision as admin
DEV_LOGIN=              # local only: 1 enables /dev/login (see below). Never set in a deploy.

# Captcha (Cloudflare Turnstile)
TURNSTILE_SITE_KEY=    # not NEXT_PUBLIC_: read server-side, passed as a prop
TURNSTILE_SECRET_KEY=

# File storage (Cloudflare R2 now; any S3-compatible store later)
S3_ENDPOINT=           # R2: https://<ACCOUNT_ID>.r2.cloudflarestorage.com
S3_REGION=auto         # R2 uses the literal string "auto"
S3_ACCESS_KEY_ID=
S3_SECRET_ACCESS_KEY=
S3_BUCKET=             # a SEPARATE bucket per environment
```

External accounts (human task, Phase 0 — see plan §3): domain + DNS (`wizards-among-us.pp.ua` at NIC.UA), Cloudflare (Turnstile + R2), Heroku (app hosting, pipeline `wau`, plus a Heroku Postgres add-on per app), and a Telegram bot per environment (for the Login Widget).

---

## Local setup

Package manager: **pnpm** (v11+). Node 20+.

```bash
# 1. Install (also enables git hooks via the "prepare" script)
pnpm install

# 2. Configure (optional for Phase 0 — the scaffold runs with no env set)
cp .env.example .env.local   # fill in values as later phases need them

# 3. Database (Phase 1 onward — no schema yet)
pnpm db:migrate              # apply Drizzle migrations
pnpm db:seed                 # optional: seed a draft campaign

# 4. Run
pnpm dev                     # http://localhost:3003
```

### Local services (Docker)

**Only the backing services run in Docker — the app itself does not.** `pnpm dev` runs
Next.js on your host (fastest HMR; Heroku builds from source with a buildpack, not an image),
so there is **no application image to build or rebuild**. `compose.yml` provides just
**Postgres 17** and an optional **Adminer** web UI. (If we ever need a container-parity build,
we'll add a Dockerfile then — we don't have one now, on purpose.)

Requires Docker Desktop (or any Docker Engine) running.

| Command | Underlying `docker compose` | What it does |
|---|---|---|
| `pnpm db:up` | `up -d db` | Start Postgres in the background |
| `pnpm db:down` | `down` | Stop & remove the containers (**data is kept** in the volume) |
| `pnpm db:reset` | `down -v && up -d db` | **Wipe the database** (drops the data volume) and start fresh |
| `pnpm db:logs` | `logs -f db` | Tail Postgres logs |
| — | `docker compose ps` | Show what's running / health |
| — | `docker compose up -d adminer` | Start the Adminer DB UI (not started by `db:up`) |
| — | `docker compose pull` | Pull newer `postgres:17` / `adminer` images |
| — | `docker compose exec db psql -U wau wau` | Open a `psql` shell inside the container |

**Connect** — put this in `.env.local`:

```
DATABASE_URL=postgresql://wau:wau@localhost:5433/wau
```

> Host port is **5433** (not the default 5432) to avoid colliding with any other local
> Postgres you already run. User / password / db are all `wau` (local dev only — see `compose.yml`).

The DB scripts (`db:generate` / `db:migrate` / `db:seed`) auto-load `.env.local` via
`@next/env` — the same files `next dev` reads — so you don't need to export `DATABASE_URL`
in your shell.

`db:migrate` runs `scripts/migrate.mjs` instead of `drizzle-kit migrate`, which gives real
errors (e.g. "is Postgres running?") — drizzle-kit swallows them, reporting a stopped
database and an empty migrations folder identically. That script is **plain `.mjs`, not
TypeScript, on purpose**: it also runs in Heroku's release phase, where devDependencies
(including `tsx`) have been pruned, so it must run on bare `node` using only production
dependencies.

**Adminer UI** (optional): `docker compose up -d adminer`, then http://localhost:8080 —
System: PostgreSQL · Server: `db` · Username / Password: `wau`.

**Data & persistence:** rows live in the named volume `wau_pgdata`, so `db:down` → `db:up`
keeps your data; only `db:reset` (or `docker compose down -v`) erases it. Postgres is only
actually *used* from Phase 1 onward. Node version is pinned in `.nvmrc` (`nvm use`).

### Ports

`pnpm dev` and `pnpm start` listen on **3003** (`PORT` overrides). Not 3000 — that port
collects state across every Next project on the machine, and a browser that has cached a broken
chunk graph or an HSTS entry for `host:3000` keeps serving it back long after the cause is
fixed. A distinct port per project sidesteps that entirely.

Heroku sets `PORT` itself and runs the `Procfile` through a shell, so `${PORT:-3003}` resolves
to Heroku's value in a deploy; the fallback only ever applies locally.

**Changing the port breaks the Telegram Login Widget locally.** BotFather's `/setdomain` is
validated against the exact origin the page is served from, port included, so moving the dev
server invalidates the registration and the widget answers `Bot domain invalid`. We don't chase
that: **use [`/dev/login`](http://localhost:3003/dev/login) locally** and exercise the real
widget on staging, where the domain is stable and registered. If you do want the widget against
a local server, re-run `/setdomain` with the full `host:port` and expect to redo it whenever the
port moves.

### Browsing the dev server from another origin

If you open the dev server as anything other than `http://localhost:3003` — a tunnel, an
internal DNS name, another machine on your LAN — set `DEV_ORIGINS` in `.env.local`:

```
DEV_ORIGINS=my-tunnel.example.com
```

Next blocks cross-origin access to its **dev** resources by default. Without this, HMR
(`/_next/webpack-hmr`) is refused, the browser stops receiving module updates, and Turbopack's
client chunk graph goes stale — you get `module factory is not available` or `Module not found`
for files that plainly exist. The insidious part is that pages still **server-render perfectly**,
so the app looks fine while **nothing hydrates**: every client component is inert, buttons do
nothing, and there is no visible error. We lost a long session to exactly that. Dev only; Next
ignores it in a production build.

### Signing in locally (dev login)

The Telegram Login Widget can't render on `localhost` — it only appears on a domain you've
authorized with BotFather (`/setdomain`). To develop the signed-in parent/volunteer flows
locally **without** a tunnel, set `DEV_LOGIN=1` in `.env.local` and visit
[`/dev/login`](http://localhost:3003/dev/login) (also linked from `/login` when enabled).
It creates a deterministic test user for the role you pick (parent, volunteer, or both) and
starts a real session — same cookie/session machinery as Telegram, just skipping the widget.

> ⚠️ This is a **login backdoor**. It's disabled unless `DEV_LOGIN=1`, and additionally hard-off
> whenever `NODE_ENV=production` — so it can never be reached in a real deploy (the route 404s).
> Keep `DEV_LOGIN` **out of** all staging/prod secrets. It only ever mints a *user* session,
> never an admin one (admins use `/admin/login`).

To verify the real Telegram widget end-to-end, deploy to **staging** with a separate dev bot —
see [Deploying](#deploying-heroku) below.

### Data layer (Phase 1)

Drizzle schema for all tables lives in `src/db/schema.ts` (hand-written; the source of
truth). Enum-like columns are stored as readable `text` + a `CHECK` constraint, mapped to TS
unions in `src/db/enums.ts`. Structural invariants are enforced in the DB (uniqueness, FKs, enum CHECKs): one active
campaign (partial unique index), one claim per application. Settings is a **key-value** table
(`key`/`value`; kill switch = `applications_enabled`). Business/range validation lives in zod,
not DB CHECKs. Every table has `created_at`/`updated_at` (except append-only `audit_log`). Regions are the 24 oblasts + Crimea (slugs in `enums.ts`, Ukrainian labels
in `messages/uk.json`); city/town is free text; gift price is UAH-only.

Authorization is a set of **pure predicates** in `src/lib/authz.ts` (edit-lock, claim rules,
sensitive-field access, browse-card redaction) with direct allow/deny tests — the security
boundary. Session resolution (`getSessionActor`) is wired in Phase 3; these predicates are
what the guards will call. Shared **zod** schemas live in `src/lib/validation.ts` (server is
authoritative).

```bash
pnpm db:up                    # local Postgres (see above)
pnpm db:generate              # edit schema.ts → regenerate migration SQL (review it!)
pnpm db:migrate               # apply pending migrations
pnpm db:seed                  # one draft campaign + settings row (idempotent)
```

### Volunteer flow (Phase 6)

`/volunteer` resolves its call to action from the session — sign in → opt in → browse. The
**volunteer role is self-serve**: nothing else grants it and `canBrowseChildren` requires it,
which is the same circular-role trap `canStartApplication` hit in Phase 4.

`/volunteer/children` browses the **active campaign only**, paged at 24, filtered by region,
age range and availability through a plain GET form (no client JS, every result set is a
shareable url). Rows come from `toBrowseCard`, so the redaction is done at the data layer —
a card physically cannot carry an address or a contact to the client. Claimed children stay
visible, marked, so volunteers can see how the campaign is going.

**Claiming is atomic.** The unique index on `claims.application_id` is the real guard: two
volunteers pressing the button at the same instant both reach the insert and exactly one
survives; the loser is told, not silently ignored. Re-claiming a released application reuses
that row (`ON CONFLICT … setWhere released_at IS NOT NULL`), so an *active* claim can never be
stolen. The application's status moves in the same transaction — a claim that didn't flip the
status would leave the child listed as available.

Two gates before a claim lands, both server-enforced:

- **Contactability.** A volunteer with no `@username` and no phone is someone the family
  cannot reach, so claiming sends them to `/volunteer/contact` first. Same rule parents hit at
  submit, and it applies to admin assignment too.
- **Availability.** Approved, and not already held.

`/volunteer/claims` is the only place a volunteer sees tier-2 data — delivery information,
parent name, the family's contact — plus, once the family confirms, the **gift photo they
uploaded**. Every render is audit-logged (`claim.details_viewed`), as are browsing
(`children.browsed`) and the claim itself (`claim.created`). It is linked from `/volunteer` and
from the browse list, not only from the redirect after claiming.

**No self-release.** A volunteer who cannot follow through contacts the coordinator, who
releases the claim in the admin UI, so a human sees every drop-out instead of children quietly
returning to the pool.

### Query plans (Phase 8)

The plan asks to "load-test the volunteer list". A load test on a laptop mostly measures the
laptop; reading the query plans at realistic volume answers the question that matters — whether
a query **scales** — so that is what was done (20k applications, seeded and removed).

| query | plan | note |
|---|---|---|
| volunteer browse | `applications_campaign_status_idx` (bitmap) | bounded to one campaign |
| browse count (pager) | same index | |
| my claims | `claims_volunteer_idx` | |
| rate-limit lookup | primary key | |
| moderation queue | **was a full scan** | fixed by `applications_status_submitted_idx` |

The moderation queue was the only hot query with **unbounded growth**: it filters by status
across all campaigns, and `applications` never shrinks because the archive is derived rather
than moved. `(campaign_id, status)` cannot serve it — no campaign predicate, and status is the
second column. At 20k rows: 1.81 ms seq scan → 0.069 ms index scan, with the `ORDER BY` served
by the same index.

If you ever add an index to an already-large table, note that drizzle generates a plain
`CREATE INDEX`, which takes a write lock. `CREATE INDEX CONCURRENTLY` cannot run inside a
transaction and so needs the migration hand-edited.

### Error monitoring (Phase 8)

Sentry, wired for server, edge and browser. **Entirely inert without `SENTRY_DSN`** — `init()`
is never called, so a local checkout and CI never talk to it.

**What we refuse to send** (`src/lib/monitoring/scrub.ts`, enforced by tests using this app's
real data shapes):

| dropped | why |
|---|---|
| request body | it *is* the child's data — name, town, delivery address |
| cookies | `wau_session` is a live credential; leaking it into an issue tracker lets anyone with issue access impersonate that user |
| query string | the volunteer search puts a person's name in it |
| headers | all but `user-agent`, `referer`, `accept-language`, `content-type` |
| breadcrumb data | the same content by another route |
| stack-frame locals | the last place a child's name hides |
| user fields | reduced to an opaque `id`; identity stays in our own audit log |

`sendDefaultPii` is off and `tracesSampleRate` is `0` — tracing samples real requests and would
carry urls describing real families. **Session Replay is deliberately not enabled**: it records
the DOM of real sessions, which here means a parent typing their child's address.

One project for all environments, separated by `SENTRY_ENV` (`staging` / `production`) —
both Heroku apps run as `NODE_ENV=production` and would otherwise be indistinguishable.

Browser events go through `tunnelRoute: "/monitoring"` on our own origin, so an ad blocker
doesn't silently swallow client-side errors — the ones we are least likely to hear about
otherwise.

**Source maps** upload automatically when `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT`
are set — the token's presence is the switch, so there is no separate flag to forget. Without
them the build uploads nothing and production traces stay minified. Maps are deleted from our own
bundle after upload, so they are not also served from our origin. The token must be available
during `pnpm build`, which on Heroku means a config var on the app, not just locally.

### Rate limiting (Phase 8)

Three actions are gated: **admin login** (5 / 15 min, by IP), **application submit** (10 / hour,
by user) and **claim** (20 / hour, by user). Policies live in
`features/rateLimit/policy.ts` so the numbers are reviewable in one place.

Counters live in **Postgres** (`rate_limits`), not Redis or process memory. Memory is per-dyno
and resets on deploy, so the effective limit silently doubles the day we run two; Redis would
add a managed dependency the portability rule exists to avoid. This keeps the hard requirement
that the app needs only `DATABASE_URL` and S3 credentials.

The check is **one statement** — an `INSERT … ON CONFLICT` that resets or increments and returns
the new count — so two concurrent requests cannot both read "4 used" and both proceed. Verified:
20 simultaneous attempts against a limit of 5 allow exactly 5.

It **fails open**. If the counter query throws, the request is allowed and the failure is logged
loudly. That is deliberately the opposite of the intake kill switch, which fails closed: there,
failure should stop new child data arriving; here, a database blip must not lock every admin out
of logging in.

Keys are `action:kind:value`, so a login attempt can't consume a submit allowance and a user id
can't collide with an address. Login is keyed by IP (rotating the email buys nothing); submit and
claim by user id, because families share networks and one household filing for three children
must not exhaust a shared address.

**Known limit:** `x-forwarded-for` is client-controllable in principle, so a determined attacker
can rotate it. This raises the cost of casual abuse and protects the admin password from a naive
script; it is not a defence against someone who knows what they are doing.

### Fulfilment loop (Phase 7)

**Confirming receipt.** `/parent/applications/<id>/confirm` — the parent uploads a photo of the
child with the gift, then marks the wish `fulfilled`. **The photo is required** (Vital, Phase 7):
it is the proof the wish landed and the thing the volunteer who paid for it gets to see. Note the
knock-on — reviews are gated on `fulfilled`, so a family who cannot manage a photo is blocked
from both.

The upload needed its own rule. Approval *freezes* an application's content, and the
confirmation arrives long after that, so reusing the edit lock would make confirming impossible.
`canUploadApplicationFile` splits them: form uploads follow the edit lock; `confirmation` is
allowed only while the application is `claimed` — not before (nothing to confirm) and not after
(already done). The status change is guarded on `claimed` in SQL too, so a double submit can't
double-fire.

The confirmation photo reaches **admin + the claiming volunteer** (tier 2), like the letter
photos.

**`/parent/my-volunteer`** is the only disclosure that runs *volunteer → parent*: everywhere else
the family's details flow outward. A family that has handed over a child's address deserves to
know who has it and how to reach them. Audit-logged like any other contact reveal.

**Reviews.** A parent may review only once the wish is `fulfilled`, once per application. Reviews
are created **unpublished** and an admin publishes them at `/admin/reviews` (the moderation
deferred from Phase 5). Published reviews appear on the landing page with a **first name only** —
enough to read as a person, not enough to tie a review to one family beside a story and an
oblast. The admin queue shows the full identity, because that is who is deciding.

The landing section used to render three hardcoded testimonials. On a public page those read as
real people vouching for the project, so they are gone rather than kept as a fallback: with
nothing published, the section does not render at all. An empty shelf is honest; invented praise
is not.

### Admin (Phase 5)

Sign in at `/admin/login` (email + password; the address must be in `ADMIN_ALLOWLIST`).
Three surfaces, linked from the shared nav:

- **`/admin/campaigns`** — the list. Activate one (activating archives the incumbent in the
  same transaction, so the "one active campaign" index can never be tripped), open/close
  intake, archive. `/admin/campaigns/new` creates one; `/admin/campaigns/<id>/edit` changes
  title, description and gift cap. The **type** is editable only while the campaign is a
  draft: past that, applications carry `type_fields` validated against it, so changing it
  would leave them describing a form nobody fills in. Enforced in the action *and* in SQL.
- **`/admin/settings`** — the global kill switch. It lives apart from campaigns on purpose:
  `accepting_applications` is a routine per-campaign toggle, this is the emergency stop, and
  it's the only one that stays off across a campaign activation (`accepting_applications`
  defaults to `true`, so activating a campaign otherwise reopens intake immediately).
- **`/admin/applications`** — the moderation queue. Ordered **oldest submission first**: we
  promise parents a review within two days, so newest-first would starve exactly the
  applications that are already late. Filter by status; the default view is everything
  awaiting a decision. Paged at 50 (`MODERATION_PAGE_SIZE`). Filter *and* page live in the url
  and are carried into each application and back out again (`moderationFilter.ts`), so
  returning from one lands on the exact view you left rather than the default queue's first
  page. Changing the filter resets to page 1 — a filter with three results has no page four —
  and a `?page=` beyond the end clamps to the last page instead of showing an empty queue that
  reads as "nothing to review". Ordering breaks ties on `id`: without a total order two rows
  sharing a `submitted_at` could swap between pages and one would never be seen.
- **`/admin/applications/<id>`** — every field, the family's resolved contact, and links to
  the uploaded files (including the ВПО certificate, which **only** an admin may open —
  never a volunteer, not even the one holding the claim).

Every campaign state change — activate, archive, open/close intake, kill switch — confirms
first, in a modal that needs **no client JavaScript**. The trigger is a plain `<Link>` carrying
`?confirm=<action>&id=<id>`; the page re-renders with `ConfirmModal` as a fixed overlay and the
page content marked `inert`; confirming is an ordinary `<form>` posting a server action. The
prompt states what will actually happen rather than asking "are you sure?".

`inert` on the content behind is what makes it a real modal rather than a floating box — without
it, Tab walks into the buttons underneath. Focus starts on the dialog (`autofocus` +
`tabIndex={-1}`), deliberately *not* on the confirm button, so Enter can't complete a
destructive action. The one thing a native `<dialog>` would add is Escape-to-close; that needs a
key handler, so cancelling is a visible control instead.

Why not `<dialog>` + `showModal()`: that version was correct in every browser we could test and
still never ran on the reviewer's machine. Once a submit fallback was added so the button
wasn't dead, it fired with no prompt at all and archived a live campaign. A confirmation whose
only job is to prevent a mistake must not depend on hydration succeeding — if the page
rendered, the confirmation works.

The `?confirm=` value is validated (`isCampaignConfirm`) and must name a real row, so a crafted
or stale link resolves to "nothing pending". The action is chosen from the confirm value, not
from the campaign's current state, so what the admin agreed to is what runs. Actions are
re-authorized server-side regardless.

Approve / reject is one form with two submit buttons, so it works without JS. **Rejection is
final** — the parent cannot edit and resubmit, they start a new application — which is why a
note is required on rejection and is shown to the parent verbatim. The `UPDATE` is guarded on
`status = 'submitted'`, so two admins working the same queue can't both land a decision.

`/admin/applications/<id>/edit` is an **operational override**: approval locks the parent out,
so an admin has to be able to fix a wrong delivery address or a misspelled name. It edits
content fields only — status, campaign and parent are absent, so a typo fix can never move an
application through the workflow. It reuses the parent's zod field rules rather than looser
ones, so an admin can't save an age of 99 either. Two conditional rules:

- **Completeness** is required for anything past `draft`. A draft may legitimately have holes;
  a submitted application was complete and must stay that way, so an admin can't blank out a
  field a volunteer is relying on.
- **The gift cap** is enforced only when the price is actually *changed*. Caps move
  mid-campaign, and an application submitted under an older, higher cap must stay fixable —
  otherwise correcting an address is blocked by a price nobody touched.

Editing a `claimed` application warns first: a volunteer has already seen the old details and
may be out buying the gift.

Opening an application detail page writes an `application.viewed_full` audit entry, as do the
decisions (`application.approved` / `application.rejected`) and edits
(`application.updated_by_admin:<changed,field,names>`). That trail records field **names, never
values** — these fields hold a child's address and the family's story, and `audit_logs` must not
become a second copy of that data with a different retention story. Queue links carry
`prefetch={false}` so a hover never logs a view that nobody made.

#### Assigning a volunteer by hand

On an application's detail page an admin can search existing volunteers by `@username` or name,
assign one, reassign to someone else, or release the claim. Search, assignment and release are
all links and forms plus the same page-state confirm modal — no client JavaScript.

It goes through the **same write path as a self-claim** (`writeClaim` in
`features/claims/queries.ts`): one transaction, the same unique index on
`claims.application_id`. The only difference is a `takeover` flag — a volunteer may never
overwrite an active claim, an admin reassignment is exactly that. With one claim row per
application, the overwrite *is* the release of the incumbent; who held it before survives in
`audit_log`, not in the row.

Never add a second writer to `claims`. The invariant that double-claiming is impossible is one
index and one transaction, and a "quick admin override" is how that gets lost.

The contact gate applies here too: a volunteer with no `@username` and no phone cannot be
assigned, because the point is that the *family* can reach them and that is unaffected by who
recorded the assignment. Unreachable volunteers appear in search results with the reason shown,
rather than an Assign button that fails.

Assignment and release are audit-logged **distinctly** from a self-claim
(`claim.assigned_by_admin` / `claim.released_by_admin`) — "who decided this volunteer gets this
child" is the question the trail exists to answer, and an admin choosing is a different answer
from a volunteer choosing.

#### Export

One export per campaign: the «Експорт» button on the campaigns list downloads the full
working CSV (`/admin/export/download?campaignId=…`), admin-gated and audit-logged as
`campaign.exported`.

The applications queue has a second one: «Експорт» on `/admin/applications`
downloads the queue **under its current filter** — status, dates, name search, all pages —
as the coordinators' working list, with Ukrainian headings
(`/admin/applications/export?…`, the queue's own query string). Logged as
`campaign.applications_exported`; the audit row names the campaign, not the filter (the table
has nowhere to put it). The letter photo and the child-with-letter photo go in as **signed
links** (`/photos/<token>`) that open **without a session** — the coordinators who work from
this file have no account. Each token is for one photo, expires after **30 days**, and is
re-checked on every read: the file must still exist and the campaign still be active, and the
admin who exported it must still be in `ADMIN_ALLOWLIST`. Each open is logged as
`application.file_viewed_via_link` against that admin. Never the ВПО certificate. To revoke
every outstanding link at once, rotate `FILE_LINK_SECRET`. «Усі кампанії» is refused, for the
reason below.

It carries the fields the child-data invariant calls sensitive — parent name, current town,
delivery information, family story and the family's contact — so **the file itself is the most
dangerous artifact this system produces**. Treat it accordingly: keep it only where it is
genuinely needed and delete it after the campaign.

It exports no files. The ВПО certificate stays behind the authorized route that logs each read:
a state document about a child does not belong in a spreadsheet that gets emailed around.
Exports are scoped to **one campaign**; a file spanning all of them would resurrect years of
archived families into one spreadsheet.

Cells that begin with `=`, `+`, `-` or `@` are prefixed with an apostrophe: Excel and Google
Sheets otherwise execute them as formulas, and every free-text field here is parent-written.
The file carries a UTF-8 BOM so Excel on Windows reads the Ukrainian correctly.

### Uploaded photos

Nothing a parent uploads is stored as sent. `features/applications/photos.ts` re-encodes every
photo with sharp: turned by its EXIF tag, at most 2560px, a JPEG with **no metadata**. That
last part is a privacy fix, not tidiness: Android cameras write GPS coordinates into the file,
and the letter photo is on the browse card. HEIC is refused, which makes iOS Safari send a
JPEG instead.

A document shot flat on a table can have a wrong EXIF tag (the phone cannot tell which way is
up). The ↺ ↻ buttons in the photo viewer turn it by hand (parent while they could re-upload,
admin always; never a volunteer).

> **Why there is no automatic detection from the text.** From 2026-11-02 to 2026-11-03 every upload
> also went through Tesseract's orientation detection. It was removed for memory: it added
> ~130 MB per photo on a 512 MB dyno during the first day of real traffic. It also hardly helped
> where photos most need turning. On that day's uploads, letters were still turned by hand
> **18.5%** of the time (handwriting scored 0.5–4.6, and one wrong 180° turn got through), child
> photos 8.8% (EXIF alone: no text to read), and certificates 3.6%. Printed text is the one
> place it worked, so certificates will likely need the button more often now. Bring it back
> only off the web dyno.

Photos stored before this existed are brought up to date by a one-off script, in three steps
because the last cannot be undone:

```bash
pnpm photos:normalize                              # dry run — reads, changes nothing
pnpm photos:normalize --apply                      # new objects + rows; originals KEPT,
                                                   # their keys saved to a list it names
pnpm photos:normalize --delete-originals <list>    # after looking: removes the originals
```

`--only <file id>` limits a run to one photo. The list is stored in the target's own bucket
(`maintenance/photo-originals/…`), and the script prints the database host and bucket before
it does anything.

It runs from a checkout, not on a dyno (`tsx` is a dev dependency, which Heroku prunes). It
reads `DATABASE_URL`, `PGSSLMODE` and `S3_*` (`ENDPOINT`, `BUCKET`, `ACCESS_KEY_ID`,
`SECRET_ACCESS_KEY`, `REGION`) from the shell and fills anything unset from `.env.local` — so pass
**all** of the target's, never some. Without `PGSSLMODE` Heroku refuses the connection, and the
script fails on its first query. For one command against staging:

```bash
env $(heroku config -s -a wau-staging | grep -E '^(DATABASE_URL|PGSSLMODE|S3_[A-Z_]+)=' | tr -d "'") pnpm photos:normalize
```

Swap the app for production, and append `--apply` or `--delete-originals <list>` as above.

Before an upload replaced the previous file of its kind, each «Замінити» added another row, so
older applications can hold several photos of one kind (the admin page lists them all). Only
the newest is ever shown, and `photos:dedupe` removes the rest, rows and objects. It takes the
same environment variables as above:

```bash
pnpm photos:dedupe            # dry run — prints what it would remove
pnpm photos:dedupe --apply    # deletes those rows, then their objects
```

`files:size` reports how much stored file data belongs to applications in the given statuses,
per status, campaign (with its own status) and file kind, plus a grand total. It sums
`application_files.size_bytes` rather than listing the bucket, so objects no row points at (the
originals `photos:normalize` keeps) are not counted. Read-only, and the output carries statuses,
campaign titles, file kinds and numbers only. It needs the target's `DATABASE_URL` and
`PGSSLMODE`:

```bash
env $(heroku config -s -a wau | grep -E '^(DATABASE_URL|PGSSLMODE)=' | tr -d "'") pnpm files:size                          # every status
env $(heroku config -s -a wau | grep -E '^(DATABASE_URL|PGSSLMODE)=' | tr -d "'") pnpm files:size --status draft,rejected  # those statuses
```

A parent who opens a new application and leaves gets a draft with nothing in it. Once its
campaign is no longer active, `drafts:cleanup` removes those — only drafts where every answer,
consent and photo is empty (`blankDraftCondition` in `features/applications/blankDrafts.ts`);
anything a parent wrote into stays. It needs the target's `DATABASE_URL` and `PGSSLMODE`:

```bash
env $(heroku config -s -a wau | grep -E '^(DATABASE_URL|PGSSLMODE)=' | tr -d "'") pnpm drafts:cleanup            # dry run — prints what it would remove
env $(heroku config -s -a wau | grep -E '^(DATABASE_URL|PGSSLMODE)=' | tr -d "'") pnpm drafts:cleanup --apply    # deletes them
```

A parent who presses «отримали» by mistake can't take it back, and there is no admin screen for
it. `fulfilment:revert` undoes it for one application: back to `claimed` (or `processed`, if the
volunteer had marked it so — replayed from the audit log), the confirmation photo removed (row
and object) and the parent's review of it deleted, in one transaction with its audit rows. It
refuses anything not `fulfilled` or with no active claim. The volunteer's Telegram notice can't
be unsent; the real confirmation later sends another. It takes the same environment variables
as `photos:dedupe`:

```bash
pnpm fulfilment:revert <application id>                          # dry run — prints the plan
pnpm fulfilment:revert <application id> --apply --admin <email>  # reverts, logged under that admin
```

Every audit row about an application carries its campaign (`audit_logs.campaign_id`), and the
campaign analytics read that column rather than joining the application — so an application
purged below keeps its history in the chart. Rows written before the column existed are filled
by `audit:backfill-campaign`, from the application each points at; a row whose application is
already gone stays empty and is counted. Until it has run, an older campaign's chart is empty:
run it right after the deploy that adds the column, and once more a few minutes later for rows
the previous release wrote while the new one was starting (it only touches empty rows). It needs
the target's `DATABASE_URL` and `PGSSLMODE`:

```bash
env $(heroku config -s -a wau | grep -E '^(DATABASE_URL|PGSSLMODE)=' | tr -d "'") pnpm audit:backfill-campaign            # dry run — prints the counts
env $(heroku config -s -a wau | grep -E '^(DATABASE_URL|PGSSLMODE)=' | tr -d "'") pnpm audit:backfill-campaign --apply    # fills them
```

`applications:purge` removes every application of one status, `draft` or `rejected`, in one
campaign: the rows, their file rows and the objects in the bucket. Each application is its own
transaction, with campaign and status checked again under the row lock, so one submitted or
reopened since the dry run stays. Each delete writes an `application.purged_by_admin:<status>`
audit row under the admin named by `--admin`. An application with an active claim or a review
about it is refused and listed; a released claim row goes with its application. An object the
bucket refuses is printed by key, to delete by hand. The dry run shows the campaign's status:
drafts in the active campaign are parents in the middle of the form. It needs the target's
`DATABASE_URL`, `PGSSLMODE` and `S3_*`:

```bash
env $(heroku config -s -a wau | grep -E '^(DATABASE_URL|PGSSLMODE|S3_[A-Z_]+)=' | tr -d "'") pnpm applications:purge <campaign id> <draft|rejected>                          # dry run — prints what it would remove
env $(heroku config -s -a wau | grep -E '^(DATABASE_URL|PGSSLMODE|S3_[A-Z_]+)=' | tr -d "'") pnpm applications:purge <campaign id> <draft|rejected> --apply --admin <email>  # deletes, logged under that admin
```

A parent can file the same child twice in one campaign. `applications:duplicates` lists those,
grouped by parent: application ids of one parent, in one campaign, whose child names match after
trimming, lower-casing and folding apostrophes (`'` `’` `ʼ`). Drafts and rejected applications
are left out; typos and diminutives are not caught. Read-only, and the output carries ids,
statuses and campaigns only — never the child's name. It needs the target's `DATABASE_URL`
and `PGSSLMODE`:

```bash
env $(heroku config -s -a wau | grep -E '^(DATABASE_URL|PGSSLMODE)=' | tr -d "'") pnpm applications:duplicates
```

Telegram's OpenID Connect login sends names HTML-escaped (`Мар&#39;яна`), and until login
decoded them they were stored that way. A person heals on their next sign-in, which resyncs the
name; `users:decode-names` repairs the rest — `users.first_name` / `last_name` and the copy in the
Telegram identity's `data` — with the same decoder login uses. Each write matches the names it
read, so someone who signs in mid-run keeps what their login wrote. The output carries ids and
the names before and after. It needs the target's `DATABASE_URL` and `PGSSLMODE`:

```bash
env $(heroku config -s -a wau | grep -E '^(DATABASE_URL|PGSSLMODE)=' | tr -d "'") pnpm users:decode-names            # dry run — prints what it would change
env $(heroku config -s -a wau | grep -E '^(DATABASE_URL|PGSSLMODE)=' | tr -d "'") pnpm users:decode-names --apply    # rewrites them
```

A review is audit-logged by what it is about: `review.created` (a parent's), `review.campaign_created`
and `review.family_created` (a Чарівник's). The first Чарівник reviews were all logged as
`review.created`; `reviews:relabel-audit` renames those rows from the review each points at. It
only touches a row that still says `review.created` and whose review is of that kind, so
re-running finds nothing to do, and only `action` changes. This is the one deliberate edit to the
otherwise append-only trail. The output carries counts, id prefixes and timestamps only. It needs
the target's `DATABASE_URL` and `PGSSLMODE`:

```bash
env $(heroku config -s -a wau | grep -E '^(DATABASE_URL|PGSSLMODE)=' | tr -d "'") pnpm reviews:relabel-audit            # dry run — prints the rows it would rename
env $(heroku config -s -a wau | grep -E '^(DATABASE_URL|PGSSLMODE)=' | tr -d "'") pnpm reviews:relabel-audit --apply    # renames them
```

### Telegram notifications

This environment's bot messages the person on the other side of four moments:

| When | Who | Links to |
| --- | --- | --- |
| an admin approves / rejects | the parent | the application (where the rejection note is shown) |
| a volunteer claims, or an admin assigns one | the parent | «Мої Чарівники» |
| the parent confirms the gift arrived | the volunteer holding the claim | «Мої підопічні» |

A message names the child's first name and the status, and links to `CANONICAL_HOST` — nothing
else: no rejection note, no contact, no address. It is sent after the response and is best
effort: someone who unticked «allow messages» at login, or blocked the bot, gets a 403 and still
sees it in the app. Every attempt is audit-logged under whoever caused it, as
`notification.<approved|rejected|claimed|fulfilled>` or `…_failed:<reason>`.

Applications that got somewhere before notices existed are backfilled by a one-off script. Each
gets **one** notice, for its **current** status — the latest thing that happened, not the
history: `approved`/`rejected` → the decision, `claimed`/`processed` → «знайшовся чарівник» to
the parent, `fulfilled` → «подарунок отримано» to the volunteer. One whose notice is already in
the audit log is skipped, so re-running it never messages anyone twice:

```bash
pnpm notify:backfill                          # dry run — lists who would get which message
pnpm notify:backfill --send --admin <email>   # sends, logged under that admin
```

Like the photo scripts it runs from a checkout and fills unset variables from `.env.local`, so
pass all of the target's — `CANONICAL_HOST` included, or the links point at production:

```bash
env $(heroku config -s -a wau-staging | grep -E '^(DATABASE_URL|PGSSLMODE|TELEGRAM_BOT_TOKEN|TELEGRAM_BOT_USERNAME|CANONICAL_HOST)=' | tr -d "'") pnpm notify:backfill
```

### Project layout & scripts (Phase 0)

```
src/
  app/                 App Router: layout.tsx, page.tsx, globals.css, api/health/
  components/          UI components (landing.tsx) + __tests__/ specs beside them
  i18n/request.ts      next-intl request config (locale = uk)
  db/                  schema.ts (tables) · enums.ts (enum consts) · index.ts (client) · migrate.ts · seed.ts
  lib/                 authz.ts (authorization predicates) · validation.ts (shared zod) · __tests__/
messages/uk.json       all Ukrainian UI copy incl. region labels (no hardcoded strings)
drizzle/               GENERATED migrations (0000_*.sql + meta/) — don't hand-edit meta/
drizzle.config.ts      Drizzle Kit config (reads DATABASE_URL)
Procfile               the entire deploy layer: `web: pnpm start`
.github/workflows/     ci.yml (lint/typecheck/test/build)
```

Quality gates (all green on `main`, enforced by CI as 4 parallel jobs):
`pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm build`.

**Git hooks:** a `pre-commit` hook (in `git-hooks/`, wired via `core.hooksPath`) runs
Prettier `--write` + ESLint `--fix --max-warnings=0` on your **staged** files and re-stages
the fixes. It installs automatically on `pnpm install`; re-run manually with
`pnpm hooks:install`. Bypass in an emergency with `git commit --no-verify`. The heavier
gates (typecheck/test/build) stay in CI, not the hook, to keep commits fast.

**Stack notes for this scaffold:** Next.js 16 (App Router, Turbopack) · React 19 ·
Tailwind v4 · **next-intl** (`uk`, single-locale, no URL prefix — structured to add
locales later) · Drizzle ORM + **node-postgres** (portable across Node hosts; requires a
long-lived process — see [Deploying](#deploying-heroku)). Whole app is `noindex` by default;
the landing page opts back in during Phase 2.

### Deploying (Heroku)

The app is standard, host-agnostic Next.js running as a **long-lived Node process**. Nothing
host-specific lives in app code — the entire deploy layer is the two-line `Procfile` plus the
config vars below, so moving hosts later is a docs change, not a rewrite.

```
release: pnpm db:migrate
web: NODE_OPTIONS="--max-old-space-size=${WEB_HEAP_MB:-384}" pnpm start
```

The heap cap is set on the `web` line, not as a config var, on purpose; see [Memory](#memory).

**Migrations run automatically on every deploy**, in Heroku's `release` phase — before the new
code goes live. If a migration fails the release is **aborted** and the previous version keeps
serving, so a bad migration can't ship a half-broken app. (This is the same shape as
`release: rails db:migrate`.) Note it also runs on `pipelines:promote`, migrating production
against production's own config vars.

> Migrations are reviewed in the PR that introduces them (we show the SQL before applying) —
> the release phase then applies the already-reviewed migration. Nothing unreviewed reaches a
> database this way.

> **Why a long-lived Node process, and not Cloudflare Workers?**
> We tried Workers (via OpenNext) and hit a hard wall: `src/db/index.ts` caches a `pg.Pool` at
> module scope, which is correct on Node but **invalid on Workers** — a pool holds sockets bound
> to the request that opened them, and Workers forbid reusing I/O across request contexts. Every
> DB-backed route alternated OK / hang. The fixes (per-request client, Hyperdrive, or an
> HTTP-only driver) each mean either a data-layer rewrite or provider lock-in, so we host on a
> plain Node process instead. See the comment in `src/db/index.ts`.
> We still use Cloudflare for **R2** (file storage) and **Turnstile** (captcha) — those are plain
> APIs, callable from any host. DNS is at NIC.UA, not Cloudflare.

**Pipeline:** `wau` — staging app `wau-staging`, production app `wau`.

**Database:** a Heroku Postgres **Essential-0** add-on per app (Postgres 18, EU region), attached
as `DATABASE`. Essential-0 allows 1 GB and 20 connections, and has no point-in-time restore.
Production is backed up daily at 03:00 Kyiv time (`heroku pg:backups:schedules -a wau`). Staging
deliberately has no backups. Both apps moved from Neon on 2026-11-19; how, and what broke along
the way, is in [`docs/runbook-neon-to-heroku-postgres.md`](docs/runbook-neon-to-heroku-postgres.md).

**Runtime config vars** (Heroku *Config Vars*, set per app — never commit them). All are read at
**request time**, so they differ per app and survive a pipeline promotion correctly:

| Var | Value |
|---|---|
| `DATABASE_URL` | Postgres connection string. **Set by the Heroku Postgres add-on** — don't set it by hand |
| `PGSSLMODE` | **Required with Heroku Postgres:** `no-verify`. The app passes no `ssl` option to `pg`, and Heroku's URL carries no `sslmode`, so without it `pg` connects unencrypted and Heroku refuses the connection. `no-verify`, not `require`: in node-postgres `require` verifies the certificate, and Heroku's don't chain to a public CA. `pg` ignores it whenever the URL has its own `sslmode` |
| `DIRECT_DATABASE_URL` | Optional, **not set on Heroku**. A separate connection string used only by migrations, for a provider whose default string goes through a transaction-mode pooler (those can break migration locks). Falls back to `DATABASE_URL`. If you set it, it must point at the **same database** — `scripts/migrate.mjs` prefers it, so a stale value migrates the wrong one |
| `CANONICAL_HOST` | *Recommended.* The one host this app should be served on, no scheme (e.g. `staging.wizards-among-us.pp.ua`). Requests on any other host are redirected to it. Unset = accept whatever host was requested |
| `MAINTENANCE_MODE` | Optional. `true` (or `1`) serves every page and API route as the maintenance screen (`/maintenance`, the 404/500 layout with its own copy) with a `503`. Static assets still load. Flip it with `heroku config:set MAINTENANCE_MODE=true -a <app>` and `heroku config:unset MAINTENANCE_MODE -a <app>` — a config change restarts the dyno, no rebuild |
| `AUTH_SECRET` | `openssl rand -base64 32` |
| `FILE_LINK_SECRET` | `openssl rand -base64 32`. Signs the photo links in the queue export (30 days each). Rotating it revokes every outstanding link without signing anyone out. Without it the export fails |
| `TELEGRAM_BOT_TOKEN` | BotFather token for **this** environment's bot |
| `TELEGRAM_CLIENT_ID` | That bot's numeric id — the OpenID Connect client id for Telegram login |
| `TELEGRAM_CLIENT_SECRET` | That bot's client secret: BotFather → bot → **Login Widget** → *Switch to OpenID Connect Login*. Register `https://<host>/auth/telegram/callback` as a redirect URL there. Without both vars the login button is hidden |
| `TELEGRAM_BOT_USERNAME` | That bot's @username (no `@`) |
| `ADMIN_ALLOWLIST` | Comma-separated admin emails |
| `SENTRY_DSN` | Optional. Error reporting; unset = no reporting initialised. **One project for all environments** — separated by the `environment` tag, not by project. Payloads are scrubbed: error contexts here can carry child data |
| `SENTRY_ENV` | `staging` / `production`. Defaults to `NODE_ENV`; must be set explicitly on Heroku, where both apps run as `production` |
| `MALLOC_ARENA_MAX` | `2`. **Required** — see [Memory](#memory) |
| `JEMALLOC_ENABLED` | `true`. Loads jemalloc instead of glibc's allocator; needs the jemalloc buildpack — see [Memory](#memory). Unset it to roll back (restart, no rebuild) |
| `MALLOC_CONF` | `dirty_decay_ms:1000,narenas:2,background_thread:true`. jemalloc's tuning: hand freed memory back to the OS after ~1 s instead of the default 10 s. Ignored without jemalloc |
| `WEB_HEAP_MB` | Optional. The web process's JS heap cap in MB; unset = `384`, for a 512 MB dyno. Raise it with the dyno size (~75% of the quota) — see [Memory](#memory) |

**Never set `NODE_OPTIONS`** as a config var. Heroku passes config vars to the **build** too, and
`next build` doesn't fit in a web-sized heap: with `--max-old-space-size=384` set on the app, staging's
build died with `JavaScript heap out of memory` (2026-11-03).

> **Why no `NEXT_PUBLIC_*` vars.** Heroku pipeline promotion copies the **compiled slug** from
> staging to production instead of rebuilding. `NEXT_PUBLIC_*` values are inlined into the browser
> bundle at *build* time, so a promoted build would carry **staging's** values into production —
> e.g. rendering the login widget for the staging bot. So the bot username is read on the server
> per request and passed to the client component as a prop. Keep it that way: don't reintroduce a
> `NEXT_PUBLIC_` var for anything that differs between environments.

#### Memory

The web process needs a heap cap and a memory allocator that returns freed memory. Without them, production ran at 200% of
its 512 MB quota on the first day real parents used it (2026-11-03), swapping until Heroku killed
the dyno (R15).

- **The heap cap (`--max-old-space-size`, on the Procfile's `web` line).** Heroku's shared dynos
  don't cap a process's memory, so Node sizes its heap from the host: on a 512 MB Basic dyno it
  saw 63 GB of RAM and picked a **4 GB** heap limit, then barely collected. 384 leaves ~128 MB
  for what lives outside the JS heap. Change it per app with `WEB_HEAP_MB` when the dyno size
  changes. It's on the `web` line only, so the build and the release phase keep Node's default.
- **`MALLOC_ARENA_MAX=2`.** The cap alone still left the dyno at ~600 MB, spiking with every
  photo upload: sharp and Tesseract (orientation detection, since removed) allocated natively
  across threads, and glibc keeps up to 8 arenas per core (8 cores here) without returning freed
  memory. Limiting the arenas kept production under quota for ~20 minutes of uploads, but not
  for the rest of the day. Tesseract was removed next.
- **jemalloc.** With Tesseract gone and the heap capped, the JS heap sat at ~110 MB, but `rss` still
  rose by 30–40 MB with each photo upload and gave only part of it back (330 → 511 MB in 17
  minutes, v39). That is sharp/libvips memory that glibc keeps, which sharp's own docs say to fix
  with a different allocator. Both apps run the jemalloc buildpack **before** `heroku/nodejs`,
  pinned to a commit. It compiles jemalloc from source at build time and checks the download
  against a SHA-256. At runtime it preloads jemalloc for every process in the dyno, only while
  `JEMALLOC_ENABLED=true`:

  ```bash
  heroku buildpacks:add --index 1 'https://github.com/gaffneyc/heroku-buildpack-jemalloc.git#3bdce59b90b47257ec86ba01e1746a29fef38c9e' -a <app>
  heroku config:set JEMALLOC_ENABLED=true 'MALLOC_CONF=dirty_decay_ms:1000,narenas:2,background_thread:true' -a <app>
  ```

  The buildpack only takes effect on the next build, so push after adding it. Check that it
  loaded with `heroku run -a <app> 'grep -c jemalloc /proc/self/maps'` (≥ 1).

Each dyno logs a line a minute (`lib/monitoring/memory.ts`):

```
memory rss=412MB heapUsed=202MB heapTotal=250MB external=40MB arrayBuffers=18MB
```

Read it with `heroku logs -a wau -t | grep 'memory rss='`. `heapUsed` climbing toward the cap
means something in our JS keeps growing. `rss` climbing while the heap stays flat means native
memory, which the heap cap can't limit.

**Never set `DEV_LOGIN`** on any deployed app — the dev-login backdoor is local-only, and is
additionally hard-disabled whenever `NODE_ENV=production` (which Heroku sets for you).

#### HTTPS and canonical host

`src/middleware.ts` enforces both in production (it's a no-op in local dev):

- **http → https**, as a `308`. Heroku serves the app on both, and browsing over plain http
  silently **drops the session cookie** — it's `Secure` in production — so login appears to
  succeed and then shows you signed out. This is the fix for that class of confusion, and it
  also sends `Strict-Transport-Security` so browsers stop trying http at all.
- **any host → `CANONICAL_HOST`**, as a `307`. Cookies are scoped per host, so bouncing between
  the `herokuapp.com` URL and the custom domain looks exactly like being logged out.

The host redirect is deliberately **temporary (307)** while domains are still being set up — a
permanent redirect to a mistyped canonical host would stick in browser caches. Switch it to 308
at launch. Set `CANONICAL_HOST` to whichever host you point BotFather's `/setdomain` at, so the
login flow and browsing always agree.

#### Staging (needed to test the Telegram widget)

The Telegram Login Widget can't render on `localhost` — it only appears on a BotFather-authorized
domain. A staging app gives you that domain. Order matters: the app must exist before you can set
config vars, and you can't authorize the domain until you know the URL.

1. **Create a separate staging bot** in BotFather. The widget allows one `/setdomain` per bot, so
   don't reuse the production bot. Keep its token secret; you only need the @username now.
2. **Add the database and set the config vars** from the table above. `DATABASE_URL` comes from
   the add-on (`heroku addons:create heroku-postgresql:essential-0 --version 18 --app wau-staging`);
   don't forget `PGSSLMODE=no-verify`. Each `heroku config:set` restarts the app:
   ```bash
   heroku config:set --app wau-staging AUTH_SECRET="$(openssl rand -base64 32)"
   ```
   Set the remaining vars the same way, or paste them in the Heroku dashboard to keep secrets out
   of your shell history.
3. **Deploy** — the release phase applies migrations before the new code goes live, so there's no
   separate migration step:
   ```bash
   git push https://git.heroku.com/wau-staging.git HEAD:main
   ```
   Or add the remote once with `heroku git:remote --app wau-staging --remote staging`, then
   `git push staging HEAD:main`.
4. **Authorize the domain**: BotFather → `/setdomain` → the staging bot → the URL you'll actually
   browse (`heroku apps:info --app wau-staging` shows the `herokuapp.com` one). The widget only
   renders on an authorized domain, and it checks the domain the *page* is served from — so if you
   set a custom domain below, use that one here.

#### Custom domain (optional)

The `herokuapp.com` URL is enough for `/setdomain` and for testing. To use
`staging.wizards-among-us.pp.ua` instead:

```bash
heroku domains:add staging.wizards-among-us.pp.ua --app wau-staging
```

That prints a **DNS Target** (`<something>.herokudns.com`). Add it at **NIC.UA** — which serves
our DNS; Cloudflare is not in the DNS path — as a `CNAME` on the `staging` label.

> ⚠️ **Enter the target with a trailing dot** (`xxx.herokudns.com.`). Without it, the value is
> treated as relative to the zone and you get
> `xxx.herokudns.com.wizards-among-us.pp.ua.` — a broken record. Never use an A record; Heroku's
> IPs rotate.

Verify with `dig +short staging.wizards-among-us.pp.ua`, then wait for
`heroku certs:auto --app wau-staging` to report the certificate as OK before pointing BotFather at
the custom domain.

**Promoting to production**: `heroku pipelines:promote --app wau-staging`. This reuses the built
slug — so production must have its **own** config vars (its own database, its own bot token +
username). Set those on `wau` before the first promotion.

**Logs**: `heroku logs --tail --app wau-staging`.

**Dyno size**: use **Basic** ($7/mo), not Eco. Eco dynos sleep after inactivity, and a parent
hitting a multi-second cold start on a stressful errand is not a UX we want to ship.

#### If the first deploy fails

- **`tsc` / `tailwindcss` not found during build** — the buildpack pruned devDependencies before
  building. Force them to stay:
  ```bash
  heroku config:set NPM_CONFIG_PRODUCTION=false YARN_PRODUCTION=false
  ```
- **pnpm not used / wrong version** — the buildpack picks the package manager from the
  `packageManager` field in `package.json` (`pnpm@11.18.0`) via corepack. Don't commit a
  `package-lock.json`; it would make the buildpack choose npm.
- **Node version** — pinned via `engines.node` (`22.x`), matching `.nvmrc`. Heroku reads
  `engines`, not `.nvmrc`, so keep the two in sync.
- **App boots but every page 500s** — almost always a missing config var. Check
  `heroku config` against the table above; `DATABASE_URL` and `AUTH_SECRET` are required.

---

## Open decisions to confirm before Phase 1 (see plan §14)

- **Region taxonomy** — fixed oblast/city list vs. free text (affects filtering quality and the schema).
- **Gift currency** — single currency (UAH assumed) vs. add a `gift_currency` column.

The rest (retention window, one-vs-many active campaigns, per-application reviews) can be settled later without rework.

---

## Kickoff prompt for Claude Code

Paste this as the first message:

> Read `README.md` and `docs/wizards-among-us-build-plan.md` in full. You'll build this project one phase at a time (Phase 0 → 8). For every phase: (1) restate what you're about to build and list any decisions or env vars you need from me; (2) wait for my go-ahead; (3) implement in a single focused branch/PR; (4) show any DB migrations/SQL before applying; (5) add tests and a short docs note; (6) stop and wait for my review before the next phase. Never commit secrets. Don't introduce any hosting-provider-specific dependency — keep it portable per the plan. Respect the child-data privacy guardrails in the README.
>
> Start with **Phase 0 only**: scaffold the app (Next.js App Router + TypeScript + Tailwind + `uk` i18n), set up Drizzle and the project structure, and list every env var and external account you need from me. Do not start Phase 1 yet.

---

## Contributing (humans)

This is a volunteer project. Keep changes small and reviewable, prefer boring well-documented approaches over clever ones, and never expose more child data than a task strictly needs. See the plan for the full rationale behind the architecture.
