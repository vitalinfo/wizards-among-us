// @vitest-environment node
import { decodeJwt } from "jose";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ModerationReview } from "@/features/reviews/queries";
import type { Actor } from "@/lib/actor";

vi.mock("next-intl/server", async () =>
  (await import("@/test/serverIntl")).serverIntl(),
);

// The session, the campaign list, the rows and the audit insert are database
// work. Under test: who may download, what is refused, and that the filter in
// the url is the one the query receives. The CSV itself is built for real.
const session = vi.hoisted(() => ({ actor: null as Actor | null }));
vi.mock("@/lib/auth/session", () => ({
  getSessionActor: async () => session.actor,
}));

const ACTIVE = "aaaaaaaa-0000-4000-8000-000000000001";
const PERSON = "d75c6aa0-d3c3-468b-bffa-6ca82a25a1da";
const APPLICATION = "0f1e2d3c-4b5a-4968-8776-655443322110";
const FILE = "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d";
vi.mock("@/features/campaigns/adminQueries", () => ({
  listCampaigns: async () => [
    { id: ACTIVE, title: "Святий Миколай 2026", status: "active" },
  ],
}));

const listReviewsForExport = vi.hoisted(() => vi.fn());
vi.mock("@/features/reviews/queries", () => ({ listReviewsForExport }));

const recordAuditLog = vi.hoisted(() => vi.fn());
vi.mock("@/features/audit/log", () => ({ recordAuditLog }));

import messages from "../../../../../../messages/uk.json";
import { GET } from "../route";

const columns = messages.admin.reviews.export.columns;
const admin: Actor = { kind: "admin", id: "admin-1", email: "a@example.test" };
const volunteer: Actor = {
  kind: "user",
  id: "user-1",
  username: "petro",
  firstName: "Петро",
  roles: ["volunteer"],
};

function review(overrides: Partial<ModerationReview>): ModerationReview {
  return {
    id: "r1",
    rating: 5,
    body: "Дякуємо!",
    isPublished: true,
    inGallery: false,
    createdAt: new Date("2026-11-01T10:00:00Z"),
    authorId: PERSON,
    authorFirstName: "Олена",
    authorUsername: "olena",
    entityType: "application",
    campaignTitle: "Святий Миколай 2026",
    familyId: null,
    familyFirstName: null,
    familyUsername: null,
    applicationId: APPLICATION,
    childName: "Марко",
    socialMediaConsent: true,
    confirmationPhoto: { id: FILE, version: 1 },
    ...overrides,
  };
}

function download(search: string) {
  return new NextRequest(
    `http://dyno.internal/admin/reviews/export?${search}`,
    {
      headers: {
        host: "wizards-among-us.pp.ua",
        "x-forwarded-proto": "https",
      },
    },
  );
}

beforeEach(() => {
  vi.stubEnv("FILE_LINK_SECRET", "test-file-link-secret-0123456789abcdef");
  session.actor = admin;
  listReviewsForExport.mockReset().mockResolvedValue([review({})]);
  recordAuditLog.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /admin/reviews/export", () => {
  it.each([
    ["nobody", null],
    ["a volunteer", volunteer],
  ])("answers 404 to %s, before reading anything", async (_, actor) => {
    session.actor = actor;

    const response = await GET(download(`campaign=${ACTIVE}`));

    expect(response.status).toBe(404);
    expect(listReviewsForExport).not.toHaveBeenCalled();
    expect(recordAuditLog).not.toHaveBeenCalled();
  });

  it.each([
    ["no campaign", "status=published"],
    ["a campaign that does not exist", `campaign=${PERSON}`],
  ])("refuses %s", async (_, search) => {
    const response = await GET(download(search));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "campaign_required" });
    expect(listReviewsForExport).not.toHaveBeenCalled();
    expect(recordAuditLog).not.toHaveBeenCalled();
  });

  it("exports the filtered list and logs it against the campaign", async () => {
    const response = await GET(
      download(`campaign=${ACTIVE}&status=published&about=${PERSON}&page=3`),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "text/csv; charset=utf-8",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(listReviewsForExport).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: ACTIVE,
        status: "published",
        aboutId: PERSON,
        authorId: null,
      }),
    );
    expect(recordAuditLog).toHaveBeenCalledWith({
      actor: admin,
      action: "campaign.reviews_exported",
      targetType: "campaign",
      targetId: ACTIVE,
    });

    const body = await response.text();
    expect(body).toContain(columns.confirmationPhoto);
    expect(body).toContain("Дякуємо!");
    // A signed link on the public origin, not the dyno's address the request
    // arrived on — for the confirmation photo, issued by this admin.
    const token = body.match(
      /https:\/\/wizards-among-us\.pp\.ua\/photos\/([\w-]+\.[\w-]+\.[\w-]+)/,
    )?.[1];
    expect(token).toBeDefined();
    expect(decodeJwt(token!)).toMatchObject({
      sub: FILE,
      app: APPLICATION,
      kind: "confirmation",
      adm: "admin-1",
    });
  });

  // No photo, no application (a Чарівник's review): no link, nothing signed.
  it("leaves the photo cell empty when there is no confirmation photo", async () => {
    listReviewsForExport.mockResolvedValue([
      review({
        entityType: "campaign",
        applicationId: null,
        childName: null,
        socialMediaConsent: null,
        confirmationPhoto: null,
      }),
    ]);

    const response = await GET(download(`campaign=${ACTIVE}`));

    expect(await response.text()).not.toContain("/photos/");
  });
});
