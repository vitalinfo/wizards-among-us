import type { applications, claims } from "@/db/schema";
import { isAdmin, isUser, type MaybeActor } from "@/lib/actor";

type Application = typeof applications.$inferSelect;
type Claim = typeof claims.$inferSelect;

// Why a review can't be left, so the UI explains instead of hiding the form.
export type ReviewBlockReason =
  | "not_owner"
  | "not_fulfilled" // the wish isn't complete yet (Vital, Phase 7)
  | "already_reviewed";

export function getReviewBlockReason(
  actor: MaybeActor,
  application: Pick<Application, "parentId" | "status">,
  ctx: { alreadyReviewed: boolean },
): ReviewBlockReason | null {
  if (!isUser(actor) || actor.id !== application.parentId) {
    return "not_owner";
  }
  // Only once the wish is actually complete (Vital, Phase 7): a review means
  // something because the experience finished. The trade-off is that a family
  // whose gift never arrives has no way to say so here — that goes to the
  // coordinator instead.
  if (application.status !== "fulfilled") {
    return "not_fulfilled";
  }
  // One review per application, so a single family can't flood the page.
  if (ctx.alreadyReviewed) {
    return "already_reviewed";
  }
  return null;
}

export function canLeaveReview(
  actor: MaybeActor,
  application: Pick<Application, "parentId" | "status">,
  ctx: { alreadyReviewed: boolean },
): boolean {
  return getReviewBlockReason(actor, application, ctx) === null;
}

// A Чарівник's review of the campaign as a whole — one per campaign, and only
// from someone taking part in it: they hold a child now (Vital + Олена,
// 2026-11-29: "after claiming"). The page works both facts out; this decides.
export type CampaignReviewBlockReason = "no_claim" | "already_reviewed";

export function getCampaignReviewBlockReason(
  actor: MaybeActor,
  ctx: { holdsClaim: boolean; alreadyReviewed: boolean },
): CampaignReviewBlockReason | null {
  if (!isUser(actor) || !ctx.holdsClaim) {
    return "no_claim";
  }
  if (ctx.alreadyReviewed) {
    return "already_reviewed";
  }
  return null;
}

export function canLeaveCampaignReview(
  actor: MaybeActor,
  ctx: { holdsClaim: boolean; alreadyReviewed: boolean },
): boolean {
  return getCampaignReviewBlockReason(actor, ctx) === null;
}

// A Чарівник's review of a family — for admins only, never shown to the family
// or published (Vital + Олена, 2026-11-29). Only from the Чарівник who holds
// this child now, in the running campaign, and once per family per campaign:
// two children of one family are one review.
export type FamilyReviewBlockReason = "no_claim" | "already_reviewed";

export function getFamilyReviewBlockReason(
  actor: MaybeActor,
  claim: Pick<Claim, "volunteerId" | "releasedAt"> | null | undefined,
  ctx: { campaignActive: boolean; alreadyReviewed: boolean },
): FamilyReviewBlockReason | null {
  if (
    !isUser(actor) ||
    !claim ||
    claim.releasedAt !== null ||
    claim.volunteerId !== actor.id ||
    !ctx.campaignActive
  ) {
    return "no_claim";
  }
  if (ctx.alreadyReviewed) {
    return "already_reviewed";
  }
  return null;
}

export function canLeaveFamilyReview(
  actor: MaybeActor,
  claim: Pick<Claim, "volunteerId" | "releasedAt"> | null | undefined,
  ctx: { campaignActive: boolean; alreadyReviewed: boolean },
): boolean {
  return getFamilyReviewBlockReason(actor, claim, ctx) === null;
}

// Publishing decides what appears on a public page, so it is admin-only —
// the deferred "review moderation" from Phase 5.
export function canModerateReviews(actor: MaybeActor): boolean {
  return isAdmin(actor);
}
