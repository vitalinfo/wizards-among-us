import { loadEnvConfig } from "@next/env";
import { and, count, eq, isNull, sql } from "drizzle-orm";

import { getDb } from "@/db";
import { applications, auditLogs } from "@/db/schema";

// Fills audit_logs.campaign_id on the rows about an application written before
// the column existed, from the application each row points at. New rows get it
// when they are written (recordAuditLog); the campaign analytics read only the
// column, so until this has run an older campaign's chart is empty.
//
//   pnpm audit:backfill-campaign            dry run — reads, changes nothing,
//                                           prints the counts
//   pnpm audit:backfill-campaign --apply    fills them
//
// Only rows still NULL are touched, so re-running finds nothing left to do —
// run it once more after the deploy, for rows the previous release's dynos
// wrote while the new one was starting. A row whose application is already
// gone (a deleted draft) cannot be filled and stays NULL; it is counted.
//
// Run against another environment the same way as photos:dedupe, passing that
// app's DATABASE_URL for the one command (README, "Uploaded photos"). It
// prints the database host first. The output carries counts only.
//
// Not audit-logged, like reviews:relabel-audit: it adds what every row already
// implied through its target, and changes nothing about who did what, when.
loadEnvConfig(process.cwd());

async function main() {
  printTarget();
  const apply = process.argv.slice(2).includes("--apply");
  const db = getDb();

  const missing = and(
    eq(auditLogs.targetType, "application"),
    isNull(auditLogs.campaignId),
  );
  const [{ total }] = await db
    .select({ total: count() })
    .from(auditLogs)
    .where(missing);
  const [{ fillable }] = await db
    .select({ fillable: count() })
    .from(auditLogs)
    .innerJoin(applications, eq(applications.id, auditLogs.targetId))
    .where(missing);

  console.log(
    `${apply ? "APPLYING" : "DRY RUN — nothing will change"}: ${total} application rows without a campaign, ${fillable} fillable, ${total - fillable} whose application is gone\n`,
  );
  if (!apply || fillable === 0) {
    return;
  }

  const filled = await db
    .update(auditLogs)
    .set({ campaignId: sql`${applications.campaignId}` })
    .from(applications)
    .where(and(missing, eq(applications.id, auditLogs.targetId)))
    .returning({ id: auditLogs.id });
  console.log(`Filled ${filled.length} rows.`);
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
  .then(() => process.exit())
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    // drizzle wraps a driver error as "Failed query: …"; the reason is only on
    // its cause.
    if (err instanceof Error && err.cause instanceof Error) {
      console.error(`cause: ${err.cause.message}`);
    }
    process.exit(1);
  });
