import { loadEnvConfig } from "@next/env";
import { and, count, eq, isNull, sql } from "drizzle-orm";

import { getDb } from "@/db";
import { auditLogs, reviews } from "@/db/schema";
import { REVIEW_CREATED_ACTION } from "@/features/reviews/audit";

// Renames the audit rows written for a Чарівник's reviews before each kind of
// review had its own action. They were all logged as `review.created`, the
// parent's; this gives a review of the campaign `review.campaign_created` and
// a review of a family `review.family_created`, from the review each row
// points at. New reviews already write the right one.
//
//   pnpm reviews:relabel-audit            dry run — reads, changes nothing,
//                                         prints the rows it would rename
//   pnpm reviews:relabel-audit --apply    renames them
//
// It only renames a row that still says `review.created` AND whose review is
// of that kind, so a parent's row is never touched and re-running finds
// nothing left to do. Only `action` changes — who, when and the target stay.
//
// A `review.created` row whose review no longer exists is left as it is: the
// only reviews ever deleted are parents' (`pnpm fulfilment:revert`), so that
// name is already right. They are counted, not changed.
//
// Run against another environment the same way as photos:dedupe, passing that
// app's DATABASE_URL for the one command (README, "Uploaded photos"). It
// prints the database host first. The output carries counts, the first 8
// characters of ids and timestamps — nothing about a person.
//
// The trail is append-only everywhere else. This is the one edit to it, made
// on purpose (Vital, 2026-11-29) so the two kinds read correctly from their
// first row; it is not itself audit-logged, and this file is its record.
loadEnvConfig(process.cwd());

const RENAMES = [
  { entityType: "campaign", to: REVIEW_CREATED_ACTION.campaign },
  { entityType: "user", to: REVIEW_CREATED_ACTION.user },
] as const;

// The parent's action — what every one of these rows says now.
const FROM = REVIEW_CREATED_ACTION.application;

async function main() {
  printTarget();
  const apply = process.argv.slice(2).includes("--apply");
  const db = getDb();

  const rows = await db
    .select({
      id: auditLogs.id,
      reviewId: reviews.id,
      entityType: reviews.entityType,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .innerJoin(reviews, eq(reviews.id, auditLogs.targetId))
    .where(
      and(
        eq(auditLogs.targetType, "review"),
        eq(auditLogs.action, FROM),
        sql`${reviews.entityType} <> 'application'`,
      ),
    )
    .orderBy(auditLogs.createdAt, auditLogs.id);

  const [orphans] = await db
    .select({ total: count() })
    .from(auditLogs)
    .leftJoin(reviews, eq(reviews.id, auditLogs.targetId))
    .where(
      and(
        eq(auditLogs.targetType, "review"),
        eq(auditLogs.action, FROM),
        isNull(reviews.id),
      ),
    );

  console.log(
    `${apply ? "APPLYING" : "DRY RUN — nothing will change"}: ${rows.length} audit rows to rename\n`,
  );
  for (const row of rows) {
    const rename = RENAMES.find((r) => r.entityType === row.entityType);
    console.log(
      `${row.id.slice(0, 8)}  ${row.createdAt.toISOString()}  review ${row.reviewId.slice(0, 8)}  ${FROM} → ${rename?.to ?? `?? (${row.entityType})`}`,
    );
  }
  if (orphans.total > 0) {
    console.log(
      `\n${orphans.total} \`${FROM}\` rows point at a review that no longer exists — left as they are.`,
    );
  }
  // A kind this script has no name for would be renamed to nothing: stop
  // before writing anything rather than leave some rows done and some not.
  const unknown = rows.filter(
    (row) => !RENAMES.some((r) => r.entityType === row.entityType),
  );
  if (unknown.length > 0) {
    throw new Error(
      `${unknown.length} rows are for a kind of review this script does not know. Nothing was changed.`,
    );
  }
  if (!apply || rows.length === 0) {
    return;
  }

  // Both renames or neither.
  const renamed = await db.transaction(async (tx) => {
    let total = 0;
    for (const { entityType, to } of RENAMES) {
      const done = await tx
        .update(auditLogs)
        .set({ action: to })
        .from(reviews)
        .where(
          and(
            eq(reviews.id, auditLogs.targetId),
            eq(auditLogs.targetType, "review"),
            eq(auditLogs.action, FROM),
            eq(reviews.entityType, entityType),
          ),
        )
        .returning({ id: auditLogs.id });
      console.log(`${to}: ${done.length}`);
      total += done.length;
    }
    return total;
  });

  console.log(`\nRenamed ${renamed} audit rows.`);
  if (renamed !== rows.length) {
    console.log(
      `The listing had ${rows.length}: a review was written or removed in between. Run the dry run again to see what is left.`,
    );
  }
}

// Which database this run is about to touch — the host only, never a
// credential.
function printTarget() {
  const database = process.env.DATABASE_URL
    ? new URL(process.env.DATABASE_URL).host
    : "(DATABASE_URL not set)";
  console.log(`database: ${database}\n`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
