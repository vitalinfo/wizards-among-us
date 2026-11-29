import { loadEnvConfig } from "@next/env";
import { and, eq, or, sql } from "drizzle-orm";

import { getDb } from "@/db";
import { identities, users } from "@/db/schema";
import { ENTITY_PATTERN, decodedNames } from "@/features/users/decodeNames";

// Repairs names the Telegram OIDC login stored HTML-escaped (`Мар&#39;яна`)
// before it learned to decode them. Login now decodes, and resyncs the name on
// every sign-in, so a person heals by logging in again — this is for the ones
// who don't come back.
//
//   pnpm users:decode-names            dry run — reads, changes nothing, prints
//                                      what it would change
//   pnpm users:decode-names --apply    rewrites them
//
// Decodes with decodeHtmlEntities, the same function login uses, so the two
// never disagree about a name. Fixes `users.first_name` / `last_name` and the
// copy in the Telegram identity's `data`.
//
// Each update matches the exact names it read, so a person who logs in between
// the listing and the write keeps what their login wrote, and is reported as
// skipped. Re-running finds nothing left to do.
//
// Run against another environment the same way as photos:dedupe, passing that
// app's DATABASE_URL for the one command (README, "Uploaded photos"). It
// prints the database host first. Unlike the other scripts the output carries
// names, before and after — they are what the dry run is there to check.
//
// Not audit-logged: login rewrites the same columns on every sign-in without
// an audit row, and this changes nothing a person did.
loadEnvConfig(process.cwd());

async function main() {
  printTarget();
  const apply = process.argv.slice(2).includes("--apply");
  const db = getDb();

  const rows = await db
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(users)
    .where(
      or(
        sql`${users.firstName} ~* ${ENTITY_PATTERN}`,
        sql`${users.lastName} ~* ${ENTITY_PATTERN}`,
      ),
    )
    .orderBy(users.createdAt);

  const changes = rows.flatMap((row) => {
    const decoded = decodedNames(row);
    return decoded ? [{ row, decoded }] : [];
  });

  console.log(
    `${apply ? "APPLYING" : "DRY RUN — nothing will change"}: ${changes.length} users with an HTML-escaped name\n`,
  );
  for (const { row, decoded } of changes) {
    console.log(`${row.id.slice(0, 8)}  ${show(row)}  →  ${show(decoded)}`);
  }
  if (!apply || changes.length === 0) {
    return;
  }

  let fixed = 0;
  const skipped: string[] = [];
  for (const { row, decoded } of changes) {
    const updated = await db.transaction(async (tx) => {
      const result = await tx
        .update(users)
        .set(decoded)
        .where(
          and(
            eq(users.id, row.id),
            sql`${users.firstName} is not distinct from ${row.firstName}`,
            sql`${users.lastName} is not distinct from ${row.lastName}`,
          ),
        )
        .returning({ id: users.id });
      if (result.length === 0) {
        return false;
      }
      await tx
        .update(identities)
        .set({
          data: sql`coalesce(${identities.data}, '{}'::jsonb) || ${JSON.stringify(decoded)}::jsonb`,
        })
        .where(
          and(
            eq(identities.userId, row.id),
            eq(identities.provider, "telegram"),
          ),
        );
      return true;
    });
    if (updated) {
      fixed += 1;
    } else {
      skipped.push(row.id.slice(0, 8));
    }
  }

  console.log(`\nFixed ${fixed} users.`);
  if (skipped.length > 0) {
    console.log(
      `Skipped ${skipped.length} whose name changed since the listing (a login, most likely): ${skipped.join(", ")}`,
    );
  }
}

function show({
  firstName,
  lastName,
}: {
  firstName: string | null;
  lastName: string | null;
}) {
  return [firstName, lastName].filter((part) => part !== null).join(" ");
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
