import { describe, expect, it } from "vitest";

import { PURGE_USAGE, parsePurgeArgs, purgeBlocker } from "../purge";

const CAMPAIGN = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";

describe("parsePurgeArgs", () => {
  it("reads a dry run", () => {
    expect(parsePurgeArgs([CAMPAIGN, "draft"])).toEqual({
      campaignId: CAMPAIGN,
      status: "draft",
      apply: false,
      adminEmail: undefined,
    });
  });

  it("reads an apply with its admin, flags in any order", () => {
    expect(
      parsePurgeArgs([
        "--admin",
        "a@example.com",
        CAMPAIGN,
        "rejected",
        "--apply",
      ]),
    ).toEqual({
      campaignId: CAMPAIGN,
      status: "rejected",
      apply: true,
      adminEmail: "a@example.com",
    });
  });

  // Only statuses nobody is acting on.
  it.each(["submitted", "approved", "claimed", "processed", "fulfilled"])(
    "refuses %s",
    (status) => {
      expect(() => parsePurgeArgs([CAMPAIGN, status])).toThrow(PURGE_USAGE);
    },
  );

  it.each([
    [[]],
    [[CAMPAIGN]],
    [["not-a-uuid", "draft"]],
    [["draft", CAMPAIGN]],
    [[CAMPAIGN, "draft", "extra"]],
    [[CAMPAIGN, "draft", "--aply"]],
  ])("refuses %j", (argv) => {
    expect(() => parsePurgeArgs(argv)).toThrow(PURGE_USAGE);
  });

  it("refuses an apply that names no admin", () => {
    expect(() => parsePurgeArgs([CAMPAIGN, "draft", "--apply"])).toThrow(
      /--admin/,
    );
    expect(() =>
      parsePurgeArgs([CAMPAIGN, "draft", "--admin", "--apply"]),
    ).toThrow(/--admin/);
  });
});

describe("purgeBlocker", () => {
  it("lets through an application with no claim and no reviews", () => {
    expect(purgeBlocker({ claim: null, reviewCount: 0 })).toBeNull();
  });

  // Approved, released, reopened, rejected: the claim row is history.
  it("lets through a released claim", () => {
    expect(
      purgeBlocker({ claim: { releasedAt: new Date() }, reviewCount: 0 }),
    ).toBeNull();
  });

  it("refuses an active claim", () => {
    expect(purgeBlocker({ claim: { releasedAt: null }, reviewCount: 0 })).toBe(
      "active_claim",
    );
  });

  it("refuses an application someone reviewed", () => {
    expect(purgeBlocker({ claim: null, reviewCount: 1 })).toBe("has_reviews");
  });
});
