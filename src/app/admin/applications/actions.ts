"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  decideApplication,
  getApplicationForAdmin,
  reopenApplication,
  updateApplicationByAdmin,
} from "@/features/applications/adminQueries";
import { describeChangedFields } from "@/features/applications/adminEdit";
import type { AdminEditState } from "@/features/applications/adminEditState";
import { moderationDecisionSchema } from "@/features/applications/moderation";
import {
  moderationCampaignScope,
  moderationQueueHref,
  parseModerationQuery,
} from "@/features/applications/moderationFilter";
import type { ModerationActionState } from "@/features/applications/moderationState";
import { recordAuditLog } from "@/features/audit/log";
import { notifyAfterResponse } from "@/features/notifications/afterResponse";
import {
  deleteDraftAsAdmin,
  getApplicationForFileAccess,
} from "@/features/applications/queries";
import { adminApplicationEditSchema } from "@/features/applications/validation";
import { listCampaigns } from "@/features/campaigns/adminQueries";
import { assignVolunteer, releaseClaim } from "@/features/claims/queries";
import { isContactable } from "@/features/users/contact";
import { getUserContact } from "@/features/users/queries";
import { requireAdmin } from "@/lib/auth/session";
import { deleteStoredObjects } from "@/lib/storage/client";

// Approve / reject. requireAdmin() first — a server action is a public
// endpoint, so the fact that only /admin links here proves nothing.
export async function decideApplicationAction(
  _prev: ModerationActionState,
  formData: FormData,
): Promise<ModerationActionState> {
  const admin = await requireAdmin();

  const parsed = moderationDecisionSchema.safeParse({
    applicationId: formData.get("applicationId"),
    decision: formData.get("decision"),
    rejectionNote: formData.get("rejectionNote") ?? undefined,
  });
  if (!parsed.success) {
    const missingNote = parsed.error.issues.some(
      (issue) => issue.message === "note_required",
    );
    return { status: missingNote ? "note_required" : "invalid" };
  }

  const { applicationId, decision, rejectionNote } = parsed.data;
  const changed = await decideApplication(
    applicationId,
    decision,
    rejectionNote,
  );
  if (!changed) {
    // The status guard refused it — someone else decided it first, or it isn't
    // awaiting review any more.
    return { status: "already_decided" };
  }

  await recordAuditLog({
    actor: admin,
    action: `application.${decision}`,
    targetType: "application",
    targetId: applicationId,
  });

  await notifyAfterResponse(admin, applicationId, decision);

  revalidatePath("/admin/applications");
  revalidatePath(`/admin/applications/${applicationId}`);
  return { status: "done" };
}

// Return a decided application to the moderation queue. The escape hatch for a
// decision made in error — an approval that shouldn't have passed, or a
// rejection the family has since explained away.
//
// Rejection stays final FOR THE PARENT: they still cannot edit and resubmit on
// their own (Phase 5). This is an admin undoing their own call, and it takes
// the rejection note with it — the application is awaiting review again, so the
// old reason is not an answer to anything.
export async function reopenApplicationAction(
  applicationId: string,
): Promise<void> {
  const admin = await requireAdmin();

  const reopened = await reopenApplication(applicationId);

  // Logged either way. A refused reopen means the application moved under the
  // admin (claimed in another tab), and "who tried to pull this child back out
  // of a volunteer's hands" is worth a line.
  await recordAuditLog({
    actor: admin,
    action: reopened ? "application.reopened" : "application.reopen_failed",
    targetType: "application",
    targetId: applicationId,
  });

  revalidatePath("/admin/applications");
  revalidatePath(`/admin/applications/${applicationId}`);
  // The parent's view changes too: the lock lifts and the rejection note goes.
  revalidatePath(`/account/parent/applications/${applicationId}`);
  redirect(
    `/admin/applications/${applicationId}${reopened ? "" : "?reopenError=1"}`,
  );
}

// Delete a draft, from the confirmation on its detail page — the same hard
// delete a parent gets on «Мої заявки», photos and certificate included.
//
// Only a draft, and that is decided in the SQL, not here: a parent can submit
// in another tab between the page rendering the prompt and this running, and
// then the application is in the queue and must stay.
//
// `view` is the queue filter the admin came from, bound by the page so they
// land back on it. Bound arguments round-trip through the browser, so it is
// re-parsed down to known values — never used as a url as given.
export async function deleteDraftAction(
  applicationId: string,
  view: Record<string, unknown>,
): Promise<void> {
  const admin = await requireAdmin();

  const { deleted, storageKeys, campaignId } =
    await deleteDraftAsAdmin(applicationId);
  await recordAuditLog({
    actor: admin,
    action: deleted
      ? "application.draft_deleted_by_admin"
      : "application.delete_noop",
    targetType: "application",
    targetId: applicationId,
    campaignId: campaignId ?? undefined,
  });
  if (!deleted) {
    redirect(`/admin/applications/${applicationId}?deleteError=1`);
  }
  // After the rows are gone, so nothing can serve these objects any more.
  await deleteStoredObjects(storageKeys);

  const params = Object.fromEntries(
    Object.entries(view).filter(([, value]) => typeof value === "string"),
  ) as Record<string, string>;
  revalidatePath("/admin/applications");
  revalidatePath("/account/parent/applications");
  redirect(
    moderationQueueHref(
      parseModerationQuery(
        params,
        moderationCampaignScope(await listCampaigns()),
      ),
    ),
  );
}

// Admin edit (operational override): a parent locked out by approval can't fix a
// wrong delivery address themselves. Deliberately cannot change status, campaign
// or parent — only the content fields.
export async function updateApplicationAction(
  applicationId: string,
  _prev: AdminEditState,
  formData: FormData,
): Promise<AdminEditState> {
  const admin = await requireAdmin();

  const detail = await getApplicationForAdmin(applicationId);
  if (!detail) {
    return { status: "not_found", errors: {} };
  }
  const { application, campaignType, giftPriceCap } = detail;

  const parsed = adminApplicationEditSchema({
    // A draft may stay incomplete; anything past draft was submitted whole and
    // must remain so — an admin must not be able to blank out a field a
    // volunteer is relying on.
    requireComplete: application.status !== "draft",
    campaignType,
    giftPriceCap,
    hasChildGender: application.childGender !== null,
    currentGiftPrice: application.giftPrice,
  }).safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    // Field-keyed so each input can show its own message.
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === "string" && !(key in errors)) {
        errors[key] = issue.message;
      }
    }
    return { status: "invalid", errors };
  }

  const { giftUrls, ...fields } = parsed.data;
  await updateApplicationByAdmin(applicationId, {
    ...fields,
    // typeFields carries the shop link; merge rather than replace so a future
    // campaign type's extras aren't dropped by an edit that didn't know them.
    typeFields:
      giftUrls === undefined
        ? ((application.typeFields as Record<string, unknown> | null) ?? null)
        : {
            ...((application.typeFields as Record<string, unknown> | null) ??
              {}),
            giftUrls,
          },
  });

  // Field NAMES, never values: this is a child's address and family story, and
  // the audit log is a second place that data would then live. Names are enough
  // to answer "who changed what, and when".
  const changed = describeChangedFields(application, parsed.data);
  await recordAuditLog({
    actor: admin,
    action: changed
      ? `application.updated_by_admin:${changed}`
      : "application.updated_by_admin",
    targetType: "application",
    targetId: applicationId,
  });

  revalidatePath("/admin/applications");
  revalidatePath(`/admin/applications/${applicationId}`);
  revalidatePath(`/account/parent/applications/${applicationId}`);
  redirect(`/admin/applications/${applicationId}`);
}

// Assign a volunteer to an application by hand (plan §9 Phase 6).
//
// Goes through the SAME write path as a self-claim — one transaction, the same
// unique index — so the "no double claim" invariant cannot be broken by an
// admin override. Reassignment replaces the incumbent rather than inserting a
// second row.
export async function assignVolunteerAction(
  applicationId: string,
  volunteerId: string,
): Promise<void> {
  const admin = await requireAdmin();

  const context = await getApplicationForFileAccess(applicationId);
  if (!context) {
    redirect("/admin/applications");
  }

  // The contact gate applies to an admin assignment too: the point is that the
  // FAMILY can reach the volunteer, which is unaffected by who recorded it.
  const volunteer = await getUserContact(volunteerId);
  if (!isContactable(volunteer)) {
    redirect(`/admin/applications/${applicationId}?assignError=no_contact`);
  }

  const outcome = await assignVolunteer(applicationId, volunteerId);

  // Logged DISTINCTLY from a self-claim: "who decided this volunteer gets this
  // child" is exactly the question the audit trail exists to answer, and an
  // admin assignment is a different answer from a volunteer choosing.
  await recordAuditLog({
    actor: admin,
    action:
      outcome === "claimed" ? "claim.assigned_by_admin" : "claim.assign_failed",
    targetType: "application",
    targetId: applicationId,
  });
  if (outcome === "claimed") {
    await notifyAfterResponse(admin, applicationId, "claimed");
  }

  revalidatePath(`/admin/applications/${applicationId}`);
  revalidatePath("/account/volunteer/children");
  redirect(`/admin/applications/${applicationId}`);
}

// Release a claim. Admin only by decision (Phase 6): a volunteer who cannot
// follow through contacts the coordinator, so a human sees every drop-out.
export async function releaseClaimAction(applicationId: string): Promise<void> {
  const admin = await requireAdmin();
  const released = await releaseClaim(applicationId);

  await recordAuditLog({
    actor: admin,
    action: released ? "claim.released_by_admin" : "claim.release_noop",
    targetType: "application",
    targetId: applicationId,
  });

  revalidatePath(`/admin/applications/${applicationId}`);
  revalidatePath("/account/volunteer/children");
  redirect(`/admin/applications/${applicationId}`);
}
