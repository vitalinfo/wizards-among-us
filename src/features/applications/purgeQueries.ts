import { and, asc, count, eq, isNotNull, sql } from "drizzle-orm";

import { getDb } from "@/db";
import type { CampaignStatus } from "@/db/enums";
import {
  applicationFiles,
  applications,
  auditLogs,
  campaigns,
  claims,
  reviews,
} from "@/db/schema";
import type { AdminActor } from "@/lib/actor";

import { purgeBlocker, type PurgeableStatus, type PurgeBlocker } from "./purge";

type Db = ReturnType<typeof getDb>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type PurgeCandidate = {
  id: string;
  createdAt: Date;
  submittedAt: Date | null;
  fileCount: number;
  blocker: PurgeBlocker | null;
};

export type PurgePlan = {
  campaign: { id: string; title: string; status: CampaignStatus };
  applications: PurgeCandidate[];
};

// The dry run, and the list the apply walks: every application of `status` in
// the campaign, oldest first, with what each would take with it. Reads only.
export async function planPurge(
  campaignId: string,
  status: PurgeableStatus,
): Promise<PurgePlan | null> {
  const db = getDb();
  const [campaign] = await db
    .select({
      id: campaigns.id,
      title: campaigns.title,
      status: campaigns.status,
    })
    .from(campaigns)
    .where(eq(campaigns.id, campaignId))
    .limit(1);
  if (!campaign) {
    return null;
  }

  const rows = await db
    .select({
      id: applications.id,
      createdAt: applications.createdAt,
      submittedAt: applications.submittedAt,
      fileCount: sql<number>`(
        select count(*)::int from ${applicationFiles}
        where ${applicationFiles.applicationId} = ${applications.id}
      )`,
      claimReleasedAt: claims.releasedAt,
      hasClaim: sql<boolean>`${claims.id} is not null`,
      reviewCount: sql<number>`(
        select count(*)::int from ${reviews}
        where ${reviews.entityType} = 'application'
          and ${reviews.entityId} = ${applications.id}
      )`,
    })
    .from(applications)
    .leftJoin(claims, eq(claims.applicationId, applications.id))
    .where(
      and(
        eq(applications.campaignId, campaignId),
        eq(applications.status, status),
      ),
    )
    .orderBy(asc(applications.createdAt), asc(applications.id));

  return {
    campaign,
    applications: rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt,
      submittedAt: row.submittedAt,
      fileCount: row.fileCount,
      blocker: purgeBlocker({
        claim: row.hasClaim ? { releasedAt: row.claimReleasedAt } : null,
        reviewCount: row.reviewCount,
      }),
    })),
  };
}

export type PurgeResult =
  | { deleted: true; storageKeys: string[]; releasedClaims: number }
  | { deleted: false; reason: "gone" | PurgeBlocker };

// One application, one transaction: its released claim row, the application
// (its file rows go by the FK's cascade) and the audit row land together or not
// at all.
//
// Campaign and status are in the SQL under the row lock, not only in the plan:
// a draft the parent submits between the dry run and the apply is in the queue
// and stays; a rejected application an admin reopened stays. The lock also
// holds off an upload racing the delete — its insert needs the row, and then
// fails on the FK instead of leaving an object nothing points at
// (deleteDraft does the same).
//
// The audit row is inserted HERE, not through recordAuditLog, for the reason
// revertFulfilment gives: that one writes outside the transaction and swallows
// its own failure. Audit rows already about this application stay —
// append-only.
//
// Returns the storage keys of the removed files. Deleting the objects is the
// caller's, AFTER the commit — rows first, as everywhere else: a failure in
// between leaves an orphaned object, which is inert.
export async function purgeApplication(
  id: string,
  campaignId: string,
  status: PurgeableStatus,
  admin: AdminActor,
): Promise<PurgeResult> {
  return getDb().transaction(async (tx) => {
    const target = and(
      eq(applications.id, id),
      eq(applications.campaignId, campaignId),
      eq(applications.status, status),
    );
    const [locked] = await tx
      .select({ id: applications.id })
      .from(applications)
      .where(target)
      .for("update");
    if (!locked) {
      return { deleted: false, reason: "gone" };
    }

    const blocker = await readBlocker(tx, id);
    if (blocker) {
      return { deleted: false, reason: blocker };
    }

    const files = await tx
      .select({ storageKey: applicationFiles.storageKey })
      .from(applicationFiles)
      .where(eq(applicationFiles.applicationId, id));
    // Only a released one can be here — readBlocker refused an active claim.
    const releasedClaims = await tx
      .delete(claims)
      .where(and(eq(claims.applicationId, id), isNotNull(claims.releasedAt)))
      .returning({ id: claims.id });
    const removed = await tx
      .delete(applications)
      .where(target)
      .returning({ id: applications.id });
    if (removed.length !== 1) {
      throw new Error(
        `${id.slice(0, 8)}: the row changed under the lock — rolled back.`,
      );
    }

    await tx.insert(auditLogs).values({
      actorId: admin.id,
      actorType: "admin",
      actorLabel: admin.email,
      ip: null,
      action: `application.purged_by_admin:${status}`,
      targetType: "application",
      targetId: id,
      campaignId,
    });

    return {
      deleted: true,
      storageKeys: files.map((file) => file.storageKey),
      releasedClaims: releasedClaims.length,
    };
  });
}

async function readBlocker(tx: Tx, id: string): Promise<PurgeBlocker | null> {
  const [claim] = await tx
    .select({ releasedAt: claims.releasedAt })
    .from(claims)
    .where(eq(claims.applicationId, id))
    .limit(1);
  const [about] = await tx
    .select({ n: count() })
    .from(reviews)
    .where(
      and(eq(reviews.entityType, "application"), eq(reviews.entityId, id)),
    );
  return purgeBlocker({ claim: claim ?? null, reviewCount: about?.n ?? 0 });
}
