import { loadEnvConfig } from "@next/env";
import { eq } from "drizzle-orm";

import { getDb } from "@/db";
import { admins } from "@/db/schema";
import { parsePurgeArgs } from "@/features/applications/purge";
import {
  planPurge,
  purgeApplication,
  type PurgePlan,
} from "@/features/applications/purgeQueries";

import { deleteObjectsOrReport } from "./lib/deleteObjects";

// Removes every application of one status — `draft` or `rejected` — in one
// campaign: the rows, their file rows, and the stored objects in the bucket.
//
//   pnpm applications:purge <campaign id> <draft|rejected>                         dry run
//   pnpm applications:purge <campaign id> <draft|rejected> --apply --admin <email> deletes
//
// The dry run reads and changes nothing; it prints the campaign (with its
// status — drafts in the ACTIVE campaign are parents mid-form) and every
// application it would remove, by the first 8 characters of its id, with its
// file count. Never a name.
//
// The apply deletes one application per transaction (purgeApplication), with
// campaign and status repeated under the row lock, so one a parent submitted or
// an admin reopened since the dry run stays. Each delete writes an
// `application.purged_by_admin:<status>` audit row under the admin named by
// --admin. An application with an active claim or a review about it is
// refused and listed, never deleted.
//
// Objects go after each application's commit, so a crash midway leaves no
// committed row whose files were skipped by a later batch; any object the
// bucket refuses is printed by key, to delete by hand.
//
// Run against another environment the same way as photos:dedupe, passing ALL
// of that app's DATABASE_URL and S3_* for the one command (README, "Uploaded
// photos"). It prints the database host and bucket first.
loadEnvConfig(process.cwd());

async function main() {
  printTarget();
  const args = parsePurgeArgs(process.argv.slice(2));

  const plan = await planPurge(args.campaignId, args.status);
  if (!plan) {
    throw new Error("No campaign with that id.");
  }

  if (!args.apply) {
    console.log("DRY RUN — nothing will change\n");
    printPlan(plan, args.status);
    return;
  }

  // Resolved before anything is written, and a miss stops the run: deletes
  // whose audit rows name nobody would be the worst kind of gap in the trail.
  const [admin] = await getDb()
    .select({ id: admins.id, email: admins.email })
    .from(admins)
    .where(eq(admins.email, args.adminEmail ?? ""))
    .limit(1);
  if (!admin) {
    throw new Error(
      `No admin with email ${args.adminEmail} — nothing was changed.`,
    );
  }

  console.log("APPLYING\n");
  printPlan(plan, args.status);
  console.log("");

  let deleted = 0;
  let files = 0;
  let objects = 0;
  const skipped: string[] = [];
  for (const application of plan.applications) {
    const short = application.id.slice(0, 8);
    if (application.blocker) {
      skipped.push(`${short} refused: ${application.blocker}`);
      continue;
    }
    const result = await purgeApplication(
      application.id,
      args.campaignId,
      args.status,
      { kind: "admin", ...admin },
    );
    if (!result.deleted) {
      skipped.push(
        `${short} ${result.reason === "gone" ? `no longer ${args.status} in this campaign` : `refused: ${result.reason}`}`,
      );
      continue;
    }
    deleted += 1;
    files += result.storageKeys.length;
    objects += await deleteObjectsOrReport(result.storageKeys);
  }

  console.log(
    `Deleted ${deleted} of ${plan.applications.length} ${args.status} applications, ${files} file rows and ${objects} objects, logged as ${admin.email}.`,
  );
  if (skipped.length > 0) {
    console.log(`Left in place (${skipped.length}):`);
    for (const line of skipped) {
      console.log(`  ${line}`);
    }
  }
}

function printPlan(plan: PurgePlan, status: string) {
  const files = plan.applications.reduce((sum, a) => sum + a.fileCount, 0);
  const refused = plan.applications.filter((a) => a.blocker).length;
  console.log(
    `campaign ${plan.campaign.id.slice(0, 8)} «${plan.campaign.title}» (${plan.campaign.status})`,
  );
  console.log(
    `${plan.applications.length} ${status} applications, ${files} files${refused > 0 ? `, ${refused} refused` : ""}\n`,
  );
  for (const application of plan.applications) {
    console.log(
      `${application.id.slice(0, 8)} created ${application.createdAt.toISOString()}${application.submittedAt ? ` submitted ${application.submittedAt.toISOString()}` : ""}  files: ${application.fileCount}${application.blocker ? `  REFUSED: ${application.blocker}` : ""}`,
    );
  }
}

// Which database and bucket this run is about to touch — the host only, never
// a credential.
function printTarget() {
  const database = process.env.DATABASE_URL
    ? new URL(process.env.DATABASE_URL).host
    : "(DATABASE_URL not set)";
  console.log(
    `database: ${database}\nbucket:   ${process.env.S3_BUCKET ?? "(S3_BUCKET not set)"} at ${process.env.S3_ENDPOINT ? new URL(process.env.S3_ENDPOINT).host : "(S3_ENDPOINT not set)"}\n`,
  );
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
