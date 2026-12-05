import { desc, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import {
  ACTOR_TYPES,
  APPLICATION_STATUSES,
  CAMPAIGN_STATUSES,
  CAMPAIGN_TYPES,
  CHILD_GENDERS,
  FAQ_STATUSES,
  FILE_KINDS,
  IDENTITY_PROVIDERS,
  REVIEW_ENTITY_TYPES,
  UKRAINE_REGIONS,
  USER_ROLES,
} from "./enums";

// Convention: tables below are ordered ALPHABETICALLY by name for navigation
// (helpers first). Uniqueness is expressed with unique INDEXES, not constraints.

// Build a DB CHECK that constrains a column to a fixed set of readable values —
// the "text + CHECK" half of our enum convention (the TS union comes from
// ./enums). Values are our own ASCII constants, inlined as SQL literals.
function oneOf(column: string, values: readonly string[]) {
  const list = values.map((v) => `'${v}'`).join(", ");
  return sql.raw(`${column} in (${list})`);
}
// Same, but allows NULL — for columns that are required only at submit time
// (drafts save partial data), so NOT NULL can't be used.
function oneOfNullable(column: string, values: readonly string[]) {
  const list = values.map((v) => `'${v}'`).join(", ");
  return sql.raw(`${column} is null or ${column} in (${list})`);
}

// Every table carries created_at + updated_at (except append-only audit_logs).
// updated_at defaults to now() on insert and is bumped on every Drizzle update
// via $onUpdate (app-level, like ActiveRecord timestamps — a raw SQL UPDATE
// won't touch it; add a trigger if we ever need DB-guaranteed).
const timestamps = () => ({
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

// Email/password operators (not data subjects). Membership == admin privilege.
// (Auth library session tables are added in Phase 3 and not referenced here.)
export const admins = pgTable(
  "admins",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    displayName: text("display_name").notNull(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("admins_email_unique").on(t.email)],
);

export const applicationFiles = pgTable(
  "application_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: FILE_KINDS }).notNull(),
    storageKey: text("storage_key").notNull(), // S3/R2 object key
    contentType: text("content_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    ...timestamps(),
  },
  (t) => [
    check("application_files_kind_valid", oneOf("kind", FILE_KINDS)),
    index("application_files_application_idx").on(t.applicationId),
  ],
);

// Status lifecycle: draft → submitted → approved → claimed → fulfilled (+ rejected).
// Common fields are nullable in DB so drafts save partially; "required" is
// enforced at SUBMIT via zod (applicationSubmitSchema), not NOT NULL. Range
// rules (child age, etc.) live in zod too, not DB CHECKs.
export const applications = pgTable(
  "applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    parentId: uuid("parent_id")
      .notNull()
      .references(() => users.id),
    parentName: text("parent_name"), // [sensitive] claiming volunteer only
    childName: text("child_name"),
    childAge: integer("child_age"),
    // On the browse card (tier 1), where it draws the child's icon.
    childGender: text("child_gender", { enum: CHILD_GENDERS }),
    homeTown: text("home_town"),
    homeRegion: text("home_region", { enum: UKRAINE_REGIONS }),
    currentTown: text("current_town"), // [sensitive] revealed only to the claiming volunteer
    currentRegion: text("current_region", { enum: UKRAINE_REGIONS }), // primary volunteer filter
    displacedYear: integer("displaced_year"), // year the family was displaced (range validated in zod)
    familyStory: text("family_story"),
    giftDescription: text("gift_description"), // shown on the browse card
    giftPrice: numeric("gift_price", { precision: 10, scale: 2 }), // UAH (single currency)
    deliveryInformation: text("delivery_information"), // [sensitive] claiming volunteer only
    // Campaign-type-specific extras — e.g. the St Nicholas shop link, or school
    // grade / clothing sizes for New School Year. Validated per type in zod.
    typeFields: jsonb("type_fields"),
    status: text("status", { enum: APPLICATION_STATUSES })
      .notNull()
      .default("draft"),
    rejectionNote: text("rejection_note"),
    // When the parent actually submitted. NOT derivable from the other
    // timestamps: created_at is when the draft was started and updated_at moves
    // on every edit. Needed to honour the "we review within two days" promise
    // and to order the admin queue.
    //
    // Consent is deliberately NOT stored: it's a hard gate at submit, so every
    // submitted application has it by definition and a column would only record
    // a foregone conclusion. submitted_at is the timestamp that carries
    // information.
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    // A genuinely optional, separate consent (form Q20): may we use the letter
    // or child photo on social media to promote the initiative? Either answer
    // is valid, so it is a nullable boolean — never a required "true".
    socialMediaConsent: boolean("social_media_consent"),
    ...timestamps(),
  },
  (t) => [
    check("applications_status_valid", oneOf("status", APPLICATION_STATUSES)),
    check(
      "applications_child_gender_valid",
      oneOfNullable("child_gender", CHILD_GENDERS),
    ),
    check(
      "applications_home_region_valid",
      oneOfNullable("home_region", UKRAINE_REGIONS),
    ),
    check(
      "applications_current_region_valid",
      oneOfNullable("current_region", UKRAINE_REGIONS),
    ),
    // Volunteer browse: approved + unclaimed within the active campaign.
    index("applications_campaign_status_idx").on(t.campaignId, t.status),
    index("applications_parent_idx").on(t.parentId),
    // The moderation queue: filter by status, oldest submission first, across
    // ALL campaigns. The index above cannot serve it — status is its second
    // column and the queue has no campaign predicate — so this was the one hot
    // query doing a full scan of a table that grows without bound (the archive
    // is derived, so applications accumulate across campaigns forever).
    // Measured at 20k rows: 1.81ms seq scan → 0.069ms index scan, and it stops
    // scaling with table size. submitted_at is included so the ORDER BY is
    // served by the same index.
    index("applications_status_submitted_idx").on(t.status, t.submittedAt),
  ],
);

// Append-only audit log. Loose polymorphic actor ref (no FK) + snapshot label,
// so rows stay readable after an actor is deleted. Immutable: created_at only.
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").notNull(), // users.id or admins.id — intentionally no FK
    actorType: text("actor_type", { enum: ACTOR_TYPES }).notNull(),
    actorLabel: text("actor_label").notNull(), // @username / admin email snapshot — keeps the row readable after the actor is deleted
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id"),
    // The campaign an APPLICATION row belongs to, copied from the application
    // when the row is written. The trail has to answer "what happened in this
    // campaign" (the analytics replay) after the application itself has been
    // deleted (`pnpm applications:purge`), and target_id alone cannot — it
    // points at a row that is gone. Null for rows about anything else, and for
    // rows whose application was deleted before this column existed. No FK,
    // like actor_id and target_id.
    campaignId: uuid("campaign_id"),
    // The client address the request came from (clientIp). Null for rows
    // written before it was recorded, and outside a request.
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    check("audit_logs_actor_type_valid", oneOf("actor_type", ACTOR_TYPES)),
    // id-first so both lookups seek straight to the rows (2-value *_type columns
    // are poor prefixes): "activity on this target" and "everything this actor did".
    index("audit_logs_target_idx").on(t.targetId, t.targetType),
    index("audit_logs_actor_idx").on(t.actorId, t.actorType),
    // The admin log view's only ordering. Append-only and the fastest-growing
    // table here — every browse and every file view writes a row — so the
    // default plan (seq scan + sort on every page load) degrades with use
    // rather than staying flat.
    index("audit_logs_created_at_idx").on(desc(t.createdAt), desc(t.id)),
    // The analytics replay: one campaign's rows, oldest first.
    index("audit_logs_campaign_idx").on(t.campaignId, t.createdAt),
  ],
);

export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type", { enum: CAMPAIGN_TYPES }).notNull(),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status", { enum: CAMPAIGN_STATUSES })
      .notNull()
      .default("draft"),
    // Intake gate: campaign can stay live while new submissions are closed.
    acceptingApplications: boolean("accepting_applications")
      .notNull()
      .default(true),
    // Per-campaign gift budget ceiling in UAH (St Nicholas 2025 used 700).
    // Null = no cap. Enforced at submit in zod, not as a DB CHECK, so changing
    // the cap never needs a migration and never invalidates existing rows.
    giftPriceCap: numeric("gift_price_cap", { precision: 10, scale: 2 }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    check("campaigns_type_valid", oneOf("type", CAMPAIGN_TYPES)),
    check("campaigns_status_valid", oneOf("status", CAMPAIGN_STATUSES)),
    // At most one 'active' campaign at a time (invariant) — partial unique index.
    uniqueIndex("campaigns_one_active")
      .on(t.status)
      .where(sql`${t.status} = 'active'`),
  ],
);

// Atomic claim: exactly one claim row per application (unique index), so a
// double-claim is impossible. Releasing sets released_at on that row; a re-claim
// UPDATEs the same row (new volunteer_id, released_at back to NULL) rather than
// inserting. Combine with a transaction on claim.
export const claims = pgTable(
  "claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id),
    volunteerId: uuid("volunteer_id")
      .notNull()
      .references(() => users.id),
    claimedAt: timestamp("claimed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("claims_application_unique").on(t.applicationId),
    index("claims_volunteer_idx").on(t.volunteerId),
  ],
);

// The landing page's «Питання та відповіді». Content, not UI chrome — which is
// why it lives here rather than in messages/uk.json: the answers state what a
// volunteer can see and whether we take money, and those change with policy,
// not with a release. There is one locale (uk), so no per-language columns.
//
// `ordinal` is the display order, renumbered 0..n-1 by the admin move actions
// (see features/faqs/adminQueries). Deliberately NOT unique: uniqueness is a
// structural guard for races, and two rows briefly sharing a position is a
// cosmetic problem, not a corrupt one — a unique index would instead force a
// temp-value dance through every reorder. Reads order by (ordinal, created_at)
// so a tie still resolves the same way on every request.
export const faqs = pgTable(
  "faqs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(), // the question
    description: text("description").notNull(), // the answer
    status: text("status", { enum: FAQ_STATUSES }).notNull().default("active"),
    ordinal: integer("ordinal").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    check("faqs_status_valid", oneOf("status", FAQ_STATUSES)),
    // The landing query: active rows in display order, served entirely by the
    // index so the public page never sorts.
    index("faqs_status_ordinal_idx").on(t.status, t.ordinal, t.createdAt),
  ],
);

// Linked auth methods; one row per provider (Telegram now, Google/FB later).
export const identities = pgTable(
  "identities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider", { enum: IDENTITY_PROVIDERS }).notNull(),
    providerUserId: text("provider_user_id").notNull(), // provider's stable id
    data: jsonb("data"), // verified provider payload (telegram: username, photo_url, …)
    ...timestamps(),
  },
  (t) => [
    // A given provider account links to exactly one user.
    uniqueIndex("identities_provider_uid_unique").on(
      t.provider,
      t.providerUserId,
    ),
    check("identities_provider_valid", oneOf("provider", IDENTITY_PROVIDERS)),
  ],
);

// Fixed-window rate-limit counters. One row per identifier+action, reset in
// place when its window expires — so the table grows with distinct callers, not
// with requests.
//
// In Postgres rather than Redis or process memory (Vital, Phase 8). Memory is
// per-dyno and resets on deploy, so the effective limit silently doubles the day
// we run two; Redis would add a managed dependency the portability rule exists
// to avoid. This keeps the hard requirement that we need only DATABASE_URL.
//
// `key` carries the action AND the identifier ("login:ip:1.2.3.4",
// "submit:user:<uuid>"), so one table serves every gate without a discriminator
// column. It is the primary key because every read and write is a lookup by it.
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  // Start of the current window. Comparing it to now() is what decides whether
  // to increment or reset, and it is what the sweep deletes on.
  windowStart: timestamp("window_start", { withTimezone: true })
    .defaultNow()
    .notNull(),
  count: integer("count").notNull().default(0),
  ...timestamps(),
});

export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    // What the review is about, as a type + id pair (like sessions' actor):
    // an application, a campaign, or a family's parent user. No FK — the
    // target table depends on the type.
    entityType: text("entity_type", { enum: REVIEW_ENTITY_TYPES }).notNull(),
    entityId: uuid("entity_id").notNull(),
    // The campaign the review belongs to. A family review needs it (its entity
    // is the parent, who returns each year); the others carry it too, so one
    // unique index covers every kind.
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    rating: integer("rating").notNull(), // range (1–5) validated in zod, not a DB CHECK
    body: text("body"),
    isPublished: boolean("is_published").notNull().default(false), // admin-moderated
    // The family's gift photo in the site gallery. Separate from isPublished:
    // the gallery shows the photo alone, never the text. Only meaningful with
    // the application's social_media_consent — enforced app-side.
    inGallery: boolean("in_gallery").notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    check(
      "reviews_entity_type_valid",
      oneOf("entity_type", REVIEW_ENTITY_TYPES),
    ),
    // A Чарівник's review of a family is for admins only: it can never be on
    // the public «Відгуки» page or in the gallery. In the database because it
    // is a privacy boundary one forgotten condition in a query would cross.
    check(
      "reviews_family_review_private",
      sql.raw(
        "entity_type <> 'user' or (is_published = false and in_gallery = false)",
      ),
    ),
    // One review per author per thing per campaign: an application once, a
    // campaign once, a family once each campaign. Entity first, so it also
    // serves "the review about this application".
    uniqueIndex("reviews_entity_author_idx").on(
      t.entityType,
      t.entityId,
      t.userId,
      t.campaignId,
    ),
    index("reviews_user_idx").on(t.userId),
    // Partial: the gallery reads only the rows that are in it, a small slice
    // of a table that grows with every fulfilled wish.
    index("reviews_in_gallery_idx")
      .on(t.id)
      .where(sql`${t.inGallery} = true`),
  ],
);

// App-layer sessions (we roll our own auth). The cookie holds an opaque random
// token; we store only its SHA-256 hash, so a read-only DB leak can't hijack
// live sessions. actor_id is a polymorphic ref to users/admins (no FK, like
// audit_logs), discriminated by actor_type. Delete the row to revoke instantly.
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull(),
    actorType: text("actor_type", { enum: ACTOR_TYPES }).notNull(),
    actorId: uuid("actor_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps(),
  },
  (t) => [
    check("sessions_actor_type_valid", oneOf("actor_type", ACTOR_TYPES)),
    uniqueIndex("sessions_token_hash_unique").on(t.tokenHash),
    // actor_id (uuid, high-cardinality) leads so "this actor's sessions" seeks
    // straight to the rows; actor_type (2 values) would be a poor prefix.
    index("sessions_actor_idx").on(t.actorId, t.actorType),
  ],
);

// Global settings as a key-value store: one row per switch (e.g.
// 'applications_enabled' → true, the emergency kill switch). New switches are
// new rows, no migration. Keys live in SETTING_KEYS (./enums).
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  ...timestamps(),
});

// The person: Telegram parents/volunteers (data subjects). Never admins.
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Capability set, combinable: {'parent'}, {'volunteer'}, or both.
    role: text("role", { enum: USER_ROLES })
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    username: text("username"), // denormalized handle for display + volunteer filter
    // Denormalized from the verified provider profile (also kept in
    // identities.data). A Telegram @username is OPTIONAL, so without these a
    // user with no handle is anonymous everywhere — unusable for admin
    // moderation and confusing in the header. Nullable: we can't guarantee a
    // name for pre-existing rows or a future provider.
    firstName: text("first_name"),
    lastName: text("last_name"),
    // Fallback contact for someone with no Telegram @username (it's optional on
    // Telegram, and a numeric id is usable by our bot, not by a human
    // volunteer). Asked once at submit/claim, reused by every application of
    // theirs — deliberately NOT copied onto applications: a snapshot would go
    // stale exactly when a volunteer needs to reach the family.
    // [sensitive] revealed only to the volunteer holding the active claim.
    phone: text("phone"),
    // Coordination note written BY AN ADMIN about this person — "phone doesn't
    // answer, reached them on Telegram". Admin-only: shown in the admin UI and
    // nowhere else, never to the person it is about and never to a volunteer.
    // One per user, overwritten on edit; if a history of who wrote what is ever
    // needed, that is a `user_notes` table, not a longer string.
    note: text("note"),
    // Set by an admin to ban this person; null = not banned. A timestamp
    // rather than a boolean so "since when" is answerable from the row — the
    // audit log says who. A banned user still signs in, but resolves to a
    // `banned` actor that every authz predicate refuses (lib/auth/session.ts).
    bannedAt: timestamp("banned_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    check(
      "users_role_valid",
      sql`${t.role} <@ ARRAY['parent','volunteer']::text[]`,
    ),
  ],
);
