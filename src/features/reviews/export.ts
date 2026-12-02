import type { ReviewEntityType } from "@/db/enums";
import { csvTime, toCsv } from "@/features/applications/csv";

import type { ModerationReview } from "./queries";

// The reviews list, under its filter, as a CSV — one campaign at a time (the
// route refuses «Усі кампанії»), audit-logged, and no files inside it. The
// family's photo with the gift goes in as a signed LINK, as the applications
// export does it (features/applications/fileLinks.ts): it opens without a
// session for 30 days, and every open is logged as
// `application.file_viewed_via_link:confirmation` against the exporting admin.
//
// These codes are the column KEYS; the headings are Ukrainian, from
// admin.reviews.export.columns.
export const REVIEWS_EXPORT_COLUMNS = [
  "createdAt",
  "kind",
  "rating",
  "body",
  "author",
  "child",
  "family",
  "status",
  "inGallery",
  "socialMediaConsent",
  "confirmationPhoto",
] as const;

export type ReviewsExportColumn = (typeof REVIEWS_EXPORT_COLUMNS)[number];

export type ReviewsExportRow = Pick<
  ModerationReview,
  | "createdAt"
  | "entityType"
  | "rating"
  | "body"
  | "authorFirstName"
  | "authorUsername"
  | "childName"
  | "familyFirstName"
  | "familyUsername"
  | "isPublished"
  | "inGallery"
  | "socialMediaConsent"
  | "applicationId"
  | "confirmationPhoto"
>;

export function reviewsExportCsv(
  rows: readonly ReviewsExportRow[],
  deps: {
    heading: (column: ReviewsExportColumn) => string;
    kindLabel: (kind: ReviewEntityType) => string;
    // In the words of the list's badge: a review of a family is private.
    statusLabel: (status: "published" | "hidden" | "private") => string;
    yesNo: (value: boolean) => string;
    // An absolute url: the file is opened outside the app.
    photoUrl: (applicationId: string, fileId: string) => string;
  },
): string {
  const body = rows.map((row) => {
    // As the list writes a person: the first name, else the handle.
    const author =
      row.authorFirstName ??
      (row.authorUsername ? `@${row.authorUsername}` : null);
    const family =
      row.familyFirstName ??
      (row.familyUsername ? `@${row.familyUsername}` : null);
    const values: Record<ReviewsExportColumn, unknown> = {
      createdAt: csvTime(row.createdAt),
      kind: deps.kindLabel(row.entityType),
      rating: row.rating,
      body: row.body,
      author,
      child: row.childName,
      family,
      status: deps.statusLabel(
        row.entityType === "user"
          ? "private"
          : row.isPublished
            ? "published"
            : "hidden",
      ),
      inGallery: deps.yesNo(row.inGallery),
      // Only a family's review has an application to have answered it; an
      // unanswered consent stays empty rather than reading «ні».
      socialMediaConsent:
        row.socialMediaConsent === null || row.socialMediaConsent === undefined
          ? null
          : deps.yesNo(row.socialMediaConsent),
      confirmationPhoto:
        row.applicationId && row.confirmationPhoto
          ? deps.photoUrl(row.applicationId, row.confirmationPhoto.id)
          : null,
    };
    // Built from the column list, so a value cannot land under another
    // column's heading.
    return REVIEWS_EXPORT_COLUMNS.map((column) => values[column]);
  });

  return toCsv(REVIEWS_EXPORT_COLUMNS.map(deps.heading), body);
}
