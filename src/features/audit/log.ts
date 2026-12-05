import { headers } from "next/headers";

import { getDb } from "@/db";
import { auditLogs } from "@/db/schema";
import { clientIp } from "@/features/rateLimit/policy";
import { isAdmin, type Actor } from "@/lib/actor";

import { applicationCampaignId } from "./campaign";

// Where the request came from. `headers()` throws outside a request scope (a
// script, a test), and there is no address to record there.
async function requestIp(): Promise<string | null> {
  try {
    return clientIp(await headers());
  } catch {
    return null;
  }
}

// Append-only audit trail (invariant: log every view/claim/export of child
// data, plus the actions that change an application's fate).
//
// actor_label is a SNAPSHOT — the row must stay readable after the actor is
// deleted, which is exactly when an audit trail matters most.
export async function recordAuditLog(entry: {
  actor: Actor;
  action: string;
  targetType: string;
  targetId?: string | null;
  // Only for a row about an application that is already deleted; otherwise
  // it is read from the application (applicationCampaignId).
  campaignId?: string;
}): Promise<void> {
  const { actor, action, targetType, targetId = null } = entry;
  const actorLabel = isAdmin(actor)
    ? actor.email
    : (actor.username ?? actor.firstName ?? actor.id);
  const ip = await requestIp();

  try {
    await getDb()
      .insert(auditLogs)
      .values({
        actorId: actor.id,
        actorType: actor.kind,
        actorLabel,
        action,
        targetType,
        targetId,
        campaignId:
          entry.campaignId ??
          (targetType === "application" && targetId
            ? applicationCampaignId(targetId)
            : null),
        ip,
      });
  } catch (error) {
    // Never let logging break the user's action — but make the failure loud in
    // the server log, because a silently missing audit trail is a real problem.
    console.error("recordAuditLog failed:", { action, targetType, error });
  }
}
