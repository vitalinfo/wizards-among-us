"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  applicationsHref,
  parseApplicationsQuery,
} from "@/features/applications/applicationTabs";
import { getMyApplication } from "@/features/applications/queries";
import { recordAuditLog } from "@/features/audit/log";
import { REVIEW_CREATED_ACTION } from "@/features/reviews/audit";
import type { ReviewActionState } from "@/features/reviews/formState";
import { createReview, hasReviewed } from "@/features/reviews/queries";
import { getReviewBlockReason } from "@/features/reviews/authz";
import { reviewFormSchema } from "@/features/reviews/validation";
import { isUser } from "@/lib/actor";
import { getSessionActor } from "@/lib/auth/session";

// The review, from the dialog over «Мої заявки» that follows confirming the
// gift. `view` is the list's tab, page and size, bound by the dialog; parsed
// down to known values before the redirect is built from it.
export async function submitReviewAction(
  applicationId: string,
  view: { tab: string; page: number; per: number },
  _prev: ReviewActionState,
  formData: FormData,
): Promise<ReviewActionState> {
  const actor = await getSessionActor();
  if (!isUser(actor)) {
    redirect("/login");
  }

  const application = await getMyApplication(applicationId, actor.id);
  if (!application) {
    return { status: "blocked", reason: "not_owner" };
  }

  // Re-checked server-side even though the page hides the form.
  const blocked = getReviewBlockReason(actor, application, {
    alreadyReviewed: await hasReviewed(actor.id, applicationId),
  });
  if (blocked) {
    return { status: "blocked", reason: blocked };
  }

  const parsed = reviewFormSchema.safeParse({
    rating: formData.get("rating"),
    body: formData.get("body"),
  });
  if (!parsed.success) {
    return { status: "invalid" };
  }

  const id = await createReview({
    userId: actor.id,
    applicationId,
    campaignId: application.campaignId,
    rating: parsed.data.rating,
    body: parsed.data.body,
  });
  // Lost a race with this parent's own second submit: the unique index kept
  // the first review, and this one was not written.
  if (id === null) {
    return { status: "blocked", reason: "already_reviewed" };
  }
  await recordAuditLog({
    actor,
    action: REVIEW_CREATED_ACTION.application,
    targetType: "review",
    targetId: id,
  });

  // Unpublished until an admin says otherwise, so nothing changes publicly yet.
  revalidatePath("/admin/reviews");
  redirect(
    applicationsHref(
      parseApplicationsQuery({
        tab: String(view.tab),
        page: String(view.page),
        per: String(view.per),
      }),
    ),
  );
}
