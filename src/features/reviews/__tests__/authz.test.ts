import { describe, expect, it } from "vitest";

import type { Actor, MaybeActor } from "@/lib/actor";

import {
  canLeaveCampaignReview,
  canModerateReviews,
  getCampaignReviewBlockReason,
  getFamilyReviewBlockReason,
  getReviewBlockReason,
} from "../authz";

const parent: Actor = {
  kind: "user",
  id: "p1",
  username: "p1",
  firstName: "Petro",
  roles: ["parent"],
};
const other: Actor = { ...parent, id: "p2", username: "p2" };
const admin: Actor = { kind: "admin", id: "a1", email: "a@example.test" };

const fresh = { alreadyReviewed: false };

describe("getReviewBlockReason", () => {
  it("lets the owning parent review a fulfilled application", () => {
    expect(
      getReviewBlockReason(
        parent,
        { parentId: "p1", status: "fulfilled" },
        fresh,
      ),
    ).toBeNull();
  });

  // Vital, Phase 7: a review means something because the experience finished.
  it("refuses until the wish is actually fulfilled", () => {
    for (const status of [
      "claimed",
      "approved",
      "submitted",
      "draft",
    ] as const) {
      expect(
        getReviewBlockReason(parent, { parentId: "p1", status }, fresh),
      ).toBe("not_fulfilled");
    }
  });

  it("refuses someone else's application", () => {
    expect(
      getReviewBlockReason(
        other,
        { parentId: "p1", status: "fulfilled" },
        fresh,
      ),
    ).toBe("not_owner");
    expect(
      getReviewBlockReason(
        null,
        { parentId: "p1", status: "fulfilled" },
        fresh,
      ),
    ).toBe("not_owner");
  });

  // One per application, so a single family can't flood a public page.
  it("refuses a second review for the same application", () => {
    expect(
      getReviewBlockReason(
        parent,
        { parentId: "p1", status: "fulfilled" },
        { alreadyReviewed: true },
      ),
    ).toBe("already_reviewed");
  });

  // Ownership is checked before completeness, so a stranger is told the real
  // reason rather than learning the application's status.
  it("reports ownership before status", () => {
    expect(
      getReviewBlockReason(other, { parentId: "p1", status: "draft" }, fresh),
    ).toBe("not_owner");
  });
});

describe("getCampaignReviewBlockReason", () => {
  const wizard: Actor = { ...parent, id: "v1", roles: ["volunteer"] };
  const open = { holdsClaim: true, alreadyReviewed: false };

  it("lets a Чарівник who holds a child review the campaign", () => {
    expect(getCampaignReviewBlockReason(wizard, open)).toBeNull();
    expect(canLeaveCampaignReview(wizard, open)).toBe(true);
  });

  // Vital + Олена: after claiming. Someone who holds nobody has not taken part.
  it("refuses someone who holds no child", () => {
    expect(
      getCampaignReviewBlockReason(wizard, { ...open, holdsClaim: false }),
    ).toBe("no_claim");
  });

  it("refuses a second review of the same campaign", () => {
    expect(
      getCampaignReviewBlockReason(wizard, { ...open, alreadyReviewed: true }),
    ).toBe("already_reviewed");
    expect(
      canLeaveCampaignReview(wizard, { ...open, alreadyReviewed: true }),
    ).toBe(false);
  });

  it("refuses an admin, a banned user and a signed-out visitor", () => {
    const banned: MaybeActor = { kind: "banned", id: "v1" };
    for (const actor of [admin, banned, null]) {
      expect(getCampaignReviewBlockReason(actor, open)).toBe("no_claim");
    }
  });
});

describe("getFamilyReviewBlockReason", () => {
  const wizard: Actor = { ...parent, id: "v1", roles: ["volunteer"] };
  const held = { volunteerId: "v1", releasedAt: null };
  const open = { campaignActive: true, alreadyReviewed: false };

  it("lets the Чарівник who holds the child review the family", () => {
    expect(getFamilyReviewBlockReason(wizard, held, open)).toBeNull();
  });

  it("refuses a child nobody holds, one released, and one held by someone else", () => {
    for (const claim of [
      null,
      undefined,
      { volunteerId: "v1", releasedAt: new Date("2026-11-20T10:00:00Z") },
      { volunteerId: "v2", releasedAt: null },
    ]) {
      expect(getFamilyReviewBlockReason(wizard, claim, open)).toBe("no_claim");
    }
  });

  // The archive is derived: last year's child is not this year's review.
  it("refuses a child from a campaign that is no longer running", () => {
    expect(
      getFamilyReviewBlockReason(wizard, held, {
        ...open,
        campaignActive: false,
      }),
    ).toBe("no_claim");
  });

  it("refuses a second review of the same family", () => {
    expect(
      getFamilyReviewBlockReason(wizard, held, {
        ...open,
        alreadyReviewed: true,
      }),
    ).toBe("already_reviewed");
  });

  it("refuses an admin, a banned user and a signed-out visitor", () => {
    const banned: MaybeActor = { kind: "banned", id: "v1" };
    for (const actor of [admin, banned, null]) {
      expect(getFamilyReviewBlockReason(actor, held, open)).toBe("no_claim");
    }
  });
});

describe("canModerateReviews", () => {
  it("is admin-only — publishing puts words on a public page", () => {
    expect(canModerateReviews(admin)).toBe(true);
    expect(canModerateReviews(parent)).toBe(false);
    expect(canModerateReviews(null)).toBe(false);
  });
});
