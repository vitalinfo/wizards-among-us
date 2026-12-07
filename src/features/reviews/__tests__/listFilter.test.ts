import { describe, expect, it } from "vitest";

import {
  ALL_REVIEWS,
  isNarrowed,
  parseReviewGalleryFilter,
  parseReviewKindFilter,
  parseReviewListFilter,
  parseReviewRatingFilter,
  parseReviewsPage,
  parseReviewStatusFilter,
  reviewsExportHref,
  reviewsHref,
  reviewsPageCount,
  userReviewsHref,
} from "../listFilter";

const CAMPAIGN_ID = "3c2b1a09-8f7e-4d6c-9b5a-493827160514";
const PERSON_ID = "d75c6aa0-d3c3-468b-bffa-6ca82a25a1da";

describe("parseReviewStatusFilter", () => {
  it("accepts each status", () => {
    expect(parseReviewStatusFilter("all")).toBe("all");
    expect(parseReviewStatusFilter("published")).toBe("published");
    expect(parseReviewStatusFilter("hidden")).toBe("hidden");
  });

  // A stale or mistyped link shows everything rather than an empty list.
  it("reads anything else as all", () => {
    expect(parseReviewStatusFilter(undefined)).toBe("all");
    expect(parseReviewStatusFilter("")).toBe("all");
    expect(parseReviewStatusFilter("Published")).toBe("all");
    expect(parseReviewStatusFilter(["published"])).toBe("all");
  });
});

describe("parseReviewGalleryFilter", () => {
  it("accepts each gallery filter", () => {
    expect(parseReviewGalleryFilter("all")).toBe("all");
    expect(parseReviewGalleryFilter("in")).toBe("in");
    expect(parseReviewGalleryFilter("eligible")).toBe("eligible");
  });

  it("reads anything else as all", () => {
    expect(parseReviewGalleryFilter(undefined)).toBe("all");
    expect(parseReviewGalleryFilter("out")).toBe("all");
    expect(parseReviewGalleryFilter(["in"])).toBe("all");
  });
});

describe("parseReviewKindFilter", () => {
  it("accepts a review from a family and one from a Чарівник", () => {
    expect(parseReviewKindFilter("all")).toBe("all");
    expect(parseReviewKindFilter("application")).toBe("application");
    expect(parseReviewKindFilter("campaign")).toBe("campaign");
    expect(parseReviewKindFilter("user")).toBe("user");
  });

  it("reads anything else as all", () => {
    expect(parseReviewKindFilter(undefined)).toBe("all");
    expect(parseReviewKindFilter("wizard")).toBe("all");
    expect(parseReviewKindFilter(["campaign"])).toBe("all");
  });
});

describe("parseReviewRatingFilter", () => {
  it("accepts one to five stars, from the url or from a bound filter", () => {
    expect(parseReviewRatingFilter("1")).toBe(1);
    expect(parseReviewRatingFilter("5")).toBe(5);
    expect(parseReviewRatingFilter(3)).toBe(3);
  });

  it("reads anything else as any rating", () => {
    for (const value of [
      undefined,
      null,
      "",
      "all",
      "0",
      "6",
      "4.5",
      " 4",
      ["4"],
    ]) {
      expect(parseReviewRatingFilter(value)).toBeNull();
    }
  });
});

describe("parseReviewListFilter", () => {
  it("reads every filter from the search params", () => {
    expect(
      parseReviewListFilter({
        status: "hidden",
        gallery: "eligible",
        kind: "campaign",
        rating: "2",
      }),
    ).toEqual({
      ...ALL_REVIEWS,
      status: "hidden",
      gallery: "eligible",
      kind: "campaign",
      rating: 2,
    });
  });

  it("reads the campaign and the two person filters as ids", () => {
    expect(
      parseReviewListFilter({
        campaign: CAMPAIGN_ID,
        author: PERSON_ID,
        about: PERSON_ID,
      }),
    ).toEqual({
      ...ALL_REVIEWS,
      campaignId: CAMPAIGN_ID,
      authorId: PERSON_ID,
      aboutId: PERSON_ID,
    });
  });

  // Pasted into the form, often with a space either side.
  it("trims a pasted id", () => {
    expect(parseReviewListFilter({ author: ` ${PERSON_ID}\n` }).authorId).toBe(
      PERSON_ID,
    );
  });

  // Postgres answers a malformed uuid with an error, not an empty list.
  it("drops anything that is not an id", () => {
    expect(
      parseReviewListFilter({
        campaign: "all",
        author: "1 or 1=1",
        about: [PERSON_ID],
      }),
    ).toEqual(ALL_REVIEWS);
  });

  // The actions re-parse what the client bound, so anything at all may arrive.
  it("reads a missing or malformed value as no filter", () => {
    for (const value of [undefined, null, "published", 3, []]) {
      expect(parseReviewListFilter(value)).toEqual(ALL_REVIEWS);
    }
    expect(parseReviewListFilter({ status: "nope", gallery: 1 })).toEqual(
      ALL_REVIEWS,
    );
  });
});

describe("isNarrowed", () => {
  it("is false only when every filter is all", () => {
    expect(isNarrowed(ALL_REVIEWS)).toBe(false);
    expect(isNarrowed({ ...ALL_REVIEWS, kind: "campaign" })).toBe(true);
    expect(
      isNarrowed({ ...ALL_REVIEWS, status: "published", gallery: "all" }),
    ).toBe(true);
    expect(isNarrowed({ ...ALL_REVIEWS, status: "all", gallery: "in" })).toBe(
      true,
    );
    expect(isNarrowed({ ...ALL_REVIEWS, rating: 1 })).toBe(true);
    expect(isNarrowed({ ...ALL_REVIEWS, campaignId: CAMPAIGN_ID })).toBe(true);
    expect(isNarrowed({ ...ALL_REVIEWS, authorId: PERSON_ID })).toBe(true);
    expect(isNarrowed({ ...ALL_REVIEWS, aboutId: PERSON_ID })).toBe(true);
  });
});

describe("reviewsHref", () => {
  it("leaves the defaults out of the url", () => {
    expect(reviewsHref(ALL_REVIEWS)).toBe("/admin/reviews");
  });

  it("carries a narrowed status and gallery filter", () => {
    expect(
      reviewsHref({ ...ALL_REVIEWS, status: "hidden", gallery: "all" }),
    ).toBe("/admin/reviews?status=hidden");
    expect(
      reviewsHref({ ...ALL_REVIEWS, status: "all", gallery: "eligible" }),
    ).toBe("/admin/reviews?gallery=eligible");
    expect(reviewsHref({ ...ALL_REVIEWS, kind: "campaign" }, 2)).toBe(
      "/admin/reviews?kind=campaign&page=2",
    );
    expect(reviewsHref({ ...ALL_REVIEWS, kind: "campaign", rating: 5 })).toBe(
      "/admin/reviews?kind=campaign&rating=5",
    );
  });

  it("carries a page past the first, with or without filters", () => {
    expect(reviewsHref(ALL_REVIEWS, 1)).toBe("/admin/reviews");
    expect(reviewsHref(ALL_REVIEWS, 2)).toBe("/admin/reviews?page=2");
    expect(
      reviewsHref({ ...ALL_REVIEWS, status: "published", gallery: "in" }, 3),
    ).toBe("/admin/reviews?status=published&gallery=in&page=3");
  });

  // The actions redirect through both: whatever the client bound, it lands
  // on our own list.
  it("never leaves the reviews list for an unexpected value", () => {
    expect(
      reviewsHref(
        parseReviewListFilter({
          status: "//evil.example",
          gallery: "?x=1",
        }),
      ),
    ).toBe("/admin/reviews");
  });
});

describe("reviewsExportHref", () => {
  // The list on screen, every page of it: the page number never rides along.
  it("carries the applied filter to the export route", () => {
    expect(
      reviewsExportHref({
        ...ALL_REVIEWS,
        status: "published",
        rating: 3,
        campaignId: CAMPAIGN_ID,
        aboutId: PERSON_ID,
      }),
    ).toBe(
      `/admin/reviews/export?status=published&rating=3&campaign=${CAMPAIGN_ID}&about=${PERSON_ID}`,
    );
  });
});

describe("userReviewsHref", () => {
  it("links to the reviews a person wrote, and the ones about them", () => {
    expect(userReviewsHref("author", PERSON_ID)).toBe(
      `/admin/reviews?author=${PERSON_ID}`,
    );
    expect(userReviewsHref("about", PERSON_ID)).toBe(
      `/admin/reviews?about=${PERSON_ID}`,
    );
  });
});

describe("parseReviewsPage", () => {
  it("accepts a positive whole number", () => {
    expect(parseReviewsPage("1")).toBe(1);
    expect(parseReviewsPage("7")).toBe(7);
    expect(parseReviewsPage(4)).toBe(4);
  });

  // A bad page number must never be able to blank the list.
  it("reads anything else as the first page", () => {
    for (const value of [undefined, "", "0", "-2", "1.5", "two", ["2"], NaN]) {
      expect(parseReviewsPage(value)).toBe(1);
    }
  });
});

describe("reviewsPageCount", () => {
  it("is at least one page, even with nothing to show", () => {
    expect(reviewsPageCount(0)).toBe(1);
  });

  it("rounds a partial page up", () => {
    expect(reviewsPageCount(50)).toBe(1);
    expect(reviewsPageCount(51)).toBe(2);
    expect(reviewsPageCount(120)).toBe(3);
  });
});
