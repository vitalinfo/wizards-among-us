import type { ReviewEntityType } from "@/db/enums";

// The audit action written when a review is created, by what it is about — so
// the trail says who wrote which kind without looking the review up:
// a parent about their application, a Чарівник about the campaign, a Чарівник
// about a family (the parent's user).
//
// `review.created` stays the parent's: every row written before the other two
// kinds existed is one, and keeps reading correctly.
export const REVIEW_CREATED_ACTION = {
  application: "review.created",
  campaign: "review.campaign_created",
  user: "review.family_created",
} as const satisfies Record<ReviewEntityType, string>;
