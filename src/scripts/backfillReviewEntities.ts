import { loadEnvConfig } from "@next/env";
import { and, count, eq, isNotNull, isNull } from "drizzle-orm";

import { getDb } from "@/db";
import { applications, reviews } from "@/db/schema";

// Step 2 of replacing reviews.application_id with the entity pair: gives the
// reviews written before the pair existed their `entity_type`, `entity_id` and
// `campaign_id`, from the application they are about. New reviews already
// write all three (createReview).
//
//   pnpm reviews:backfill-entities            dry run — reads, changes nothing,
//                                             prints the counts
//   pnpm reviews:backfill-entities --apply    fills them in
//
// One UPDATE, and only for rows whose pair is still empty — it never
// overwrites a pair that is there, so re-running finds nothing left to do.
//
// A review with neither an application nor a pair cannot be filled in from
// anything. There should be none; if there are, they are listed and the run
// exits non-zero, because the next step makes the pair required.
//
// Run against another environment the same way as photos:dedupe, passing that
// app's DATABASE_URL for the one command (README, "Uploaded photos"). It
// prints the database host first. The output carries counts and the first 8
// characters of review ids — nothing about a person.
//
// Not audit-logged: it records what each row already said, in a second place.
loadEnvConfig(process.cwd());

async function main() {
  printTarget();
  const apply = process.argv.slice(2).includes("--apply");
  const db = getDb();

  const [totals] = await db
    .select({ total: count(), withPair: count(reviews.entityType) })
    .from(reviews);
  const [pending] = await db
    .select({ total: count() })
    .from(reviews)
    .where(and(isNull(reviews.entityType), isNotNull(reviews.applicationId)));
  const orphans = await db
    .select({ id: reviews.id })
    .from(reviews)
    .where(and(isNull(reviews.entityType), isNull(reviews.applicationId)))
    .orderBy(reviews.createdAt);

  console.log(
    `${apply ? "APPLYING" : "DRY RUN — nothing will change"}: ${totals.total} reviews, ${totals.withPair} already have the pair, ${pending.total} to fill in`,
  );

  if (apply && pending.total > 0) {
    const filled = await db
      .update(reviews)
      .set({
        entityType: "application",
        entityId: applications.id,
        campaignId: applications.campaignId,
        // Kept as it was: nothing about the review changed, and the schema
        // would otherwise stamp every row with the time of this run.
        updatedAt: reviews.updatedAt,
      })
      .from(applications)
      .where(
        and(
          eq(applications.id, reviews.applicationId),
          isNull(reviews.entityType),
        ),
      )
      .returning({ id: reviews.id });
    console.log(`Filled in ${filled.length} reviews.`);
  }

  if (orphans.length > 0) {
    throw new Error(
      `${orphans.length} reviews have neither an application nor a pair: ${orphans
        .map((row) => row.id.slice(0, 8))
        .join(", ")}`,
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
