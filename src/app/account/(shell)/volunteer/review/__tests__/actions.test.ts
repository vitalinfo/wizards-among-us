import { afterEach, describe, expect, it, vi } from "vitest";

// The queries are SQL and the session is the cookie; what is under test is the
// action's own decisions — who may leave the review, which campaign it is
// written against, and when the audit trail is written.
const state = vi.hoisted(() => ({
  actor: null as unknown,
  campaign: { id: "c1" } as { id: string } | null,
  claims: 1,
  reviewed: false,
  // What the insert returns: the new id, or null when the index refused it.
  created: "r1" as string | null,
  inserts: [] as unknown[],
  // What the family review reads about the child's application.
  context: null as unknown,
  familyReviewed: false,
  familyLookups: [] as unknown[],
  audit: [] as Array<{ action: string; targetId: string }>,
}));

vi.mock("@/lib/auth/session", () => ({
  getSessionActor: async () => state.actor,
}));
vi.mock("@/features/campaigns/queries", () => ({
  getActiveCampaignForIntake: async () => state.campaign,
}));
vi.mock("@/features/applications/queries", () => ({
  getApplicationForFileAccess: async () => state.context,
}));
vi.mock("@/features/claims/queries", () => ({
  countMyClaims: async () => state.claims,
}));
vi.mock("@/features/reviews/queries", () => ({
  hasReviewedCampaign: async () => state.reviewed,
  createCampaignReview: async (values: unknown) => {
    state.inserts.push(values);
    return state.created;
  },
  hasReviewedFamily: async (...args: unknown[]) => {
    state.familyLookups.push(args);
    return state.familyReviewed;
  },
  createFamilyReview: async (values: unknown) => {
    state.inserts.push(values);
    return state.created;
  },
}));
vi.mock("@/features/audit/log", () => ({
  recordAuditLog: async (entry: { action: string; targetId: string }) => {
    state.audit.push({ action: entry.action, targetId: entry.targetId });
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (href: string) => {
    throw new Error(`redirect:${href}`);
  },
}));

import {
  submitCampaignReviewAction,
  submitFamilyReviewAction,
} from "../actions";

const wizard = {
  kind: "user",
  id: "v1",
  username: "v1",
  firstName: "Ірина",
  roles: ["volunteer"],
};
const view = { tab: "active", page: 2, per: 20 };

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    data.set(name, value);
  }
  return data;
}

function submit(fields: Record<string, string> = { rating: "5", body: "" }) {
  return submitCampaignReviewAction(view, { status: "idle" }, form(fields));
}

afterEach(() => {
  state.actor = null;
  state.campaign = { id: "c1" };
  state.claims = 1;
  state.reviewed = false;
  state.created = "r1";
  state.inserts = [];
  state.audit = [];
  state.context = null;
  state.familyReviewed = false;
  state.familyLookups = [];
});

describe("submitCampaignReviewAction", () => {
  it("writes the review against the active campaign, logs it, and returns to the list", async () => {
    state.actor = wizard;

    await expect(
      submit({ rating: "4", body: " Було тепло. " }),
    ).rejects.toThrow(
      "redirect:/account/volunteer/claims?tab=active&page=2&per=20",
    );

    expect(state.inserts).toEqual([
      { userId: "v1", campaignId: "c1", rating: 4, body: "Було тепло." },
    ]);
    expect(state.audit).toEqual([
      { action: "review.campaign_created", targetId: "r1" },
    ]);
  });

  it("sends a signed-out visitor, an admin and a banned user to sign in", async () => {
    for (const actor of [
      null,
      { kind: "admin", id: "a1", email: "admin@example.com" },
      { kind: "banned", id: "v1" },
    ]) {
      state.actor = actor;
      await expect(submit()).rejects.toThrow("redirect:/login");
    }
    expect(state.inserts).toEqual([]);
  });

  it("refuses someone who holds no child", async () => {
    state.actor = wizard;
    state.claims = 0;

    expect(await submit()).toEqual({ status: "blocked", reason: "no_claim" });
    expect(state.inserts).toEqual([]);
    expect(state.audit).toEqual([]);
  });

  it("refuses when no campaign is running", async () => {
    state.actor = wizard;
    state.campaign = null;

    expect(await submit()).toEqual({ status: "blocked", reason: "no_claim" });
    expect(state.inserts).toEqual([]);
  });

  it("refuses a second review", async () => {
    state.actor = wizard;
    state.reviewed = true;

    expect(await submit()).toEqual({
      status: "blocked",
      reason: "already_reviewed",
    });
    expect(state.inserts).toEqual([]);
  });

  // Two submits racing past the check: the unique index keeps the first, and
  // the second is told so rather than logged as a review that does not exist.
  it("reports a review the index refused, and logs nothing", async () => {
    state.actor = wizard;
    state.created = null;

    expect(await submit()).toEqual({
      status: "blocked",
      reason: "already_reviewed",
    });
    expect(state.audit).toEqual([]);
  });

  it("asks for a rating before writing anything", async () => {
    state.actor = wizard;

    for (const rating of ["", "0", "6", "чудово"]) {
      expect(await submit({ rating, body: "…" })).toEqual({
        status: "invalid",
      });
    }
    expect(state.inserts).toEqual([]);
  });

  // The view is bound by the client, so the redirect is built from parsed
  // values, never from the string that arrived.
  it("lands on our own list whatever view arrived", async () => {
    state.actor = wizard;

    await expect(
      submitCampaignReviewAction(
        { tab: "//evil.example", page: -3, per: 999 },
        { status: "idle" },
        form({ rating: "5", body: "" }),
      ),
    ).rejects.toThrow(/^redirect:\/account\/volunteer\/claims$/);
  });
});

describe("submitFamilyReviewAction", () => {
  const APPLICATION_ID = "0f1e2d3c-4b5a-4968-8776-655443322110";
  const held = {
    application: { id: APPLICATION_ID, parentId: "p1", campaignId: "c1" },
    claim: { volunteerId: "v1", releasedAt: null },
    campaignActive: true,
  };

  function submitFamily(
    fields: Record<string, string> = { rating: "5", body: "" },
    applicationId = APPLICATION_ID,
  ) {
    return submitFamilyReviewAction(
      applicationId,
      view,
      { status: "idle" },
      form(fields),
    );
  }

  // The client names the application; the family and the campaign are read
  // from it on the server.
  it("writes the review about the child's parent, in the application's campaign", async () => {
    state.actor = wizard;
    state.context = held;

    await expect(
      submitFamily({ rating: "3", body: "Довго не відповідали." }),
    ).rejects.toThrow(
      "redirect:/account/volunteer/claims?tab=active&page=2&per=20",
    );

    expect(state.familyLookups).toEqual([["v1", "p1", "c1"]]);
    expect(state.inserts).toEqual([
      {
        userId: "v1",
        parentId: "p1",
        campaignId: "c1",
        rating: 3,
        body: "Довго не відповідали.",
      },
    ]);
    expect(state.audit).toEqual([
      { action: "review.family_created", targetId: "r1" },
    ]);
  });

  it("refuses a child this Чарівник does not hold", async () => {
    state.actor = wizard;
    for (const claim of [
      null,
      { volunteerId: "v2", releasedAt: null },
      { volunteerId: "v1", releasedAt: new Date("2026-11-20T10:00:00Z") },
    ]) {
      state.context = { ...held, claim };
      expect(await submitFamily()).toEqual({
        status: "blocked",
        reason: "no_claim",
      });
    }
    expect(state.inserts).toEqual([]);
    expect(state.audit).toEqual([]);
  });

  it("refuses a child from a campaign that is no longer running", async () => {
    state.actor = wizard;
    state.context = { ...held, campaignActive: false };

    expect(await submitFamily()).toEqual({
      status: "blocked",
      reason: "no_claim",
    });
    expect(state.inserts).toEqual([]);
  });

  it("refuses an application that does not exist, and an id that is not one", async () => {
    state.actor = wizard;

    expect(await submitFamily()).toEqual({
      status: "blocked",
      reason: "no_claim",
    });
    state.context = held;
    expect(await submitFamily(undefined, "not-a-uuid")).toEqual({
      status: "blocked",
      reason: "no_claim",
    });
    expect(state.inserts).toEqual([]);
  });

  it("refuses a second review of the same family", async () => {
    state.actor = wizard;
    state.context = held;
    state.familyReviewed = true;

    expect(await submitFamily()).toEqual({
      status: "blocked",
      reason: "already_reviewed",
    });
    expect(state.inserts).toEqual([]);
  });

  it("reports a review the index refused, and logs nothing", async () => {
    state.actor = wizard;
    state.context = held;
    state.created = null;

    expect(await submitFamily()).toEqual({
      status: "blocked",
      reason: "already_reviewed",
    });
    expect(state.audit).toEqual([]);
  });

  it("sends anyone who is not a signed-in user to sign in", async () => {
    state.context = held;
    for (const actor of [
      null,
      { kind: "admin", id: "a1", email: "admin@example.com" },
      { kind: "banned", id: "v1" },
    ]) {
      state.actor = actor;
      await expect(submitFamily()).rejects.toThrow("redirect:/login");
    }
    expect(state.inserts).toEqual([]);
  });

  it("asks for a rating before writing anything", async () => {
    state.actor = wizard;
    state.context = held;

    expect(await submitFamily({ rating: "", body: "…" })).toEqual({
      status: "invalid",
    });
    expect(state.inserts).toEqual([]);
  });
});
