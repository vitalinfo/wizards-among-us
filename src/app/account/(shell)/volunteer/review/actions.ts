"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getApplicationForFileAccess } from "@/features/applications/queries";
import { recordAuditLog } from "@/features/audit/log";
import { getActiveCampaignForIntake } from "@/features/campaigns/queries";
import { claimsHref, parseClaimsQuery } from "@/features/claims/claimTabs";
import { countMyClaims } from "@/features/claims/queries";
import { REVIEW_CREATED_ACTION } from "@/features/reviews/audit";
import {
  getCampaignReviewBlockReason,
  getFamilyReviewBlockReason,
} from "@/features/reviews/authz";
import type { ReviewActionState } from "@/features/reviews/formState";
import {
  createCampaignReview,
  createFamilyReview,
  hasReviewedCampaign,
  hasReviewedFamily,
} from "@/features/reviews/queries";
import { reviewFormSchema } from "@/features/reviews/validation";
import { isUser } from "@/lib/actor";
import { getSessionActor } from "@/lib/auth/session";
import { isUuid } from "@/lib/uuid";

// The Чарівник's review of the campaign as a whole, from the dialog over «Мої
// підопічні». `view` is the list's tab, page and size, bound by the dialog;
// parsed down to known values before the redirect is built from it.
export async function submitCampaignReviewAction(
  view: { tab: string; page: number; per: number },
  _prev: ReviewActionState,
  formData: FormData,
): Promise<ReviewActionState> {
  const actor = await getSessionActor();
  if (!isUser(actor)) {
    redirect("/login");
  }

  // The campaign is the active one, read here — never taken from the client.
  const campaign = await getActiveCampaignForIntake();
  if (!campaign) {
    return { status: "blocked", reason: "no_claim" };
  }

  // Re-checked server-side even though the page hides the card.
  const blocked = getCampaignReviewBlockReason(actor, {
    holdsClaim: (await countMyClaims(actor.id, campaign.id, "all")) > 0,
    alreadyReviewed: await hasReviewedCampaign(actor.id, campaign.id),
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

  const id = await createCampaignReview({
    userId: actor.id,
    campaignId: campaign.id,
    rating: parsed.data.rating,
    body: parsed.data.body,
  });
  // Lost a race with their own second submit: the unique index kept the first.
  if (id === null) {
    return { status: "blocked", reason: "already_reviewed" };
  }
  await recordAuditLog({
    actor,
    action: REVIEW_CREATED_ACTION.campaign,
    targetType: "review",
    targetId: id,
  });

  // Unpublished until an admin says otherwise, so nothing changes publicly yet.
  revalidatePath("/admin/reviews");
  redirect(
    claimsHref(
      parseClaimsQuery({
        tab: String(view.tab),
        page: String(view.page),
        per: String(view.per),
      }),
    ),
  );
}

// The Чарівник's review of one child's family, from the dialog opened on that
// child's row. The client names the APPLICATION; the family (the parent's
// user) and the campaign are read from it here, and only for the Чарівник who
// holds that child now.
export async function submitFamilyReviewAction(
  applicationId: string,
  view: { tab: string; page: number; per: number },
  _prev: ReviewActionState,
  formData: FormData,
): Promise<ReviewActionState> {
  const actor = await getSessionActor();
  if (!isUser(actor)) {
    redirect("/login");
  }

  const context = isUuid(applicationId)
    ? await getApplicationForFileAccess(applicationId)
    : null;
  if (!context) {
    return { status: "blocked", reason: "no_claim" };
  }
  const { application } = context;

  // Re-checked server-side even though the row hides the link.
  const blocked = getFamilyReviewBlockReason(actor, context.claim, {
    campaignActive: context.campaignActive,
    alreadyReviewed: await hasReviewedFamily(
      actor.id,
      application.parentId,
      application.campaignId,
    ),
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

  const id = await createFamilyReview({
    userId: actor.id,
    parentId: application.parentId,
    campaignId: application.campaignId,
    rating: parsed.data.rating,
    body: parsed.data.body,
  });
  if (id === null) {
    return { status: "blocked", reason: "already_reviewed" };
  }
  await recordAuditLog({
    actor,
    action: REVIEW_CREATED_ACTION.user,
    targetType: "review",
    targetId: id,
  });

  revalidatePath("/admin/reviews");
  redirect(
    claimsHref(
      parseClaimsQuery({
        tab: String(view.tab),
        page: String(view.page),
        per: String(view.per),
      }),
    ),
  );
}
