import { isUuid } from "@/lib/uuid";

// The moderation list's filters, carried in the url (?status=, ?gallery=,
// ?kind=, ?rating=, ?campaign=, ?author=, ?about=), so a filtered list is a shareable
// link and the filter form needs no client JavaScript.
//
// Status: whether a review is on the public «Відгуки» page.
export const REVIEW_STATUS_FILTERS = ["all", "published", "hidden"] as const;
export type ReviewStatusFilter = (typeof REVIEW_STATUS_FILTERS)[number];

// Gallery: what an admin curating the gallery needs to find — the photos that
// are in it, and the ones that could be (consent and a photo, not yet in).
// "Not in the gallery" on its own would be mostly families who never
// consented, which is a list nobody can act on.
export const REVIEW_GALLERY_FILTERS = ["all", "in", "eligible"] as const;
export type ReviewGalleryFilter = (typeof REVIEW_GALLERY_FILTERS)[number];

// Kind: who wrote it about what — a family about their application, or a
// Чарівник about the campaign or about a family. The values are the review's
// entity_type.
export const REVIEW_KIND_FILTERS = [
  "all",
  "application",
  "campaign",
  "user",
] as const;
export type ReviewKindFilter = (typeof REVIEW_KIND_FILTERS)[number];

// Rating: exactly this many stars, or null for any. The same 1–5 the review
// form accepts (validation.ts).
export const REVIEW_RATING_FILTERS = [5, 4, 3, 2, 1] as const;
export type ReviewRatingFilter = (typeof REVIEW_RATING_FILTERS)[number];

export type ReviewListFilter = {
  status: ReviewStatusFilter;
  gallery: ReviewGalleryFilter;
  kind: ReviewKindFilter;
  rating: ReviewRatingFilter | null;
  // One campaign's reviews, or null for every campaign. The export needs one.
  campaignId: string | null;
  // One person, from the links on /admin/users/[id]: the reviews they WROTE…
  authorId: string | null;
  // …and the reviews ABOUT them — a Чарівник's review of their family, and a
  // family's review of a child they hold (see aboutUserWhere).
  aboutId: string | null;
};

export const ALL_REVIEWS: ReviewListFilter = {
  status: "all",
  gallery: "all",
  kind: "all",
  rating: null,
  campaignId: null,
  authorId: null,
  aboutId: null,
};

// Anything unrecognised — a typo, a stale link — reads as «all» rather than
// as an empty list that looks like there are no reviews.
export function parseReviewStatusFilter(value: unknown): ReviewStatusFilter {
  return REVIEW_STATUS_FILTERS.find((status) => status === value) ?? "all";
}

export function parseReviewGalleryFilter(value: unknown): ReviewGalleryFilter {
  return REVIEW_GALLERY_FILTERS.find((gallery) => gallery === value) ?? "all";
}

export function parseReviewKindFilter(value: unknown): ReviewKindFilter {
  return REVIEW_KIND_FILTERS.find((kind) => kind === value) ?? "all";
}

// A string from the url ("4"), or a number from what the actions get bound.
export function parseReviewRatingFilter(
  value: unknown,
): ReviewRatingFilter | null {
  if (typeof value !== "string" && typeof value !== "number") {
    return null;
  }
  return (
    REVIEW_RATING_FILTERS.find((rating) => String(rating) === String(value)) ??
    null
  );
}

// An id from the url, or null. Checked here because Postgres answers a
// malformed uuid with an error, not an empty list.
// Trimmed: the person fields are typed or pasted into the form.
function parseId(value: unknown): string | null {
  const id = typeof value === "string" ? value.trim() : "";
  return isUuid(id) ? id : null;
}

// Takes `unknown` because it also re-parses what the actions get bound from
// the client.
export function parseReviewListFilter(value: unknown): ReviewListFilter {
  const raw =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return {
    status: parseReviewStatusFilter(raw.status),
    gallery: parseReviewGalleryFilter(raw.gallery),
    kind: parseReviewKindFilter(raw.kind),
    rating: parseReviewRatingFilter(raw.rating),
    campaignId: parseId(raw.campaign),
    authorId: parseId(raw.author),
    aboutId: parseId(raw.about),
  };
}

export function isNarrowed(filter: ReviewListFilter): boolean {
  return (
    filter.status !== "all" ||
    filter.gallery !== "all" ||
    filter.kind !== "all" ||
    filter.rating !== null ||
    filter.campaignId !== null ||
    filter.authorId !== null ||
    filter.aboutId !== null
  );
}

// The same 50 as the other admin lists (Vital).
export const REVIEWS_PAGE_SIZE = 50;

// Anything unparseable is page 1 rather than an error — a bad page number
// must never be able to blank the list. Past the last page is clamped by the
// page once it knows the total.
export function parseReviewsPage(value: unknown): number {
  // A repeated ?page= arrives as an array; Number(["2"]) is 2, which is luck,
  // not parsing.
  if (typeof value !== "string" && typeof value !== "number") {
    return 1;
  }
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

export function reviewsPageCount(total: number): number {
  // Always at least one page, so an empty result still renders coherently.
  return Math.max(1, Math.ceil(total / REVIEWS_PAGE_SIZE));
}

// Omits what is default, so the plain url stays clean and older links keep
// working.
export function reviewsHref(filter: ReviewListFilter, page = 1): string {
  const search = reviewsSearch(filter, page);
  return search === "" ? "/admin/reviews" : `/admin/reviews?${search}`;
}

// The same query string for the export route, so the file is the list on
// screen (every page of it).
export function reviewsExportHref(filter: ReviewListFilter): string {
  return `/admin/reviews/export?${reviewsSearch(filter, 1)}`;
}

function reviewsSearch(filter: ReviewListFilter, page: number): string {
  const params = new URLSearchParams();
  if (filter.status !== "all") {
    params.set("status", filter.status);
  }
  if (filter.gallery !== "all") {
    params.set("gallery", filter.gallery);
  }
  if (filter.kind !== "all") {
    params.set("kind", filter.kind);
  }
  if (filter.rating !== null) {
    params.set("rating", String(filter.rating));
  }
  if (filter.campaignId) {
    params.set("campaign", filter.campaignId);
  }
  if (filter.authorId) {
    params.set("author", filter.authorId);
  }
  if (filter.aboutId) {
    params.set("about", filter.aboutId);
  }
  if (page > 1) {
    params.set("page", String(page));
  }
  return params.toString();
}

// The two links on a person's admin page: everything they wrote, and
// everything written about them — every kind, every campaign.
export function userReviewsHref(scope: "author" | "about", userId: string) {
  return reviewsHref({
    ...ALL_REVIEWS,
    authorId: scope === "author" ? userId : null,
    aboutId: scope === "about" ? userId : null,
  });
}
