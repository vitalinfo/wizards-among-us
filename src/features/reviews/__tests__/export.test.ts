import { describe, expect, it } from "vitest";

import messages from "../../../../messages/uk.json";
import {
  REVIEWS_EXPORT_COLUMNS,
  reviewsExportCsv,
  type ReviewsExportRow,
} from "../export";

const t = messages.admin.reviews;

function row(overrides: Partial<ReviewsExportRow>): ReviewsExportRow {
  return {
    createdAt: new Date("2026-11-01T10:00:00Z"),
    entityType: "application",
    rating: 5,
    body: "Дякуємо!",
    authorFirstName: "Олена",
    authorUsername: "olena",
    childName: "Марко",
    familyFirstName: null,
    familyUsername: null,
    isPublished: true,
    inGallery: false,
    socialMediaConsent: true,
    applicationId: "app-1",
    confirmationPhoto: { id: "file-1", version: 1 },
    ...overrides,
  };
}

const deps = {
  heading: (column: (typeof REVIEWS_EXPORT_COLUMNS)[number]) =>
    t.export.columns[column],
  kindLabel: (kind: "application" | "campaign" | "user") =>
    t.export.kinds[kind],
  statusLabel: (status: "published" | "hidden" | "private") => t[status],
  yesNo: (value: boolean) => (value ? "Так" : "Ні"),
  photoUrl: (applicationId: string, fileId: string) =>
    `https://example.test/photos/${applicationId}.${fileId}`,
};

// A cell per column, parsed back without the quoting rules (no value below
// carries a comma, a quote or a newline).
function cells(csv: string): string[][] {
  return csv
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(","));
}

describe("reviewsExportCsv", () => {
  it("writes the headings in Ukrainian, in column order", () => {
    const [heading] = cells(reviewsExportCsv([], deps));
    expect(heading).toEqual(
      REVIEWS_EXPORT_COLUMNS.map((column) => t.export.columns[column]),
    );
  });

  it("writes a family's review with its photo link", () => {
    const [, values] = cells(reviewsExportCsv([row({})], deps));
    const byColumn = Object.fromEntries(
      REVIEWS_EXPORT_COLUMNS.map((column, i) => [column, values[i]]),
    );

    expect(byColumn).toEqual({
      createdAt: "2026-11-01 12:00:00",
      kind: t.export.kinds.application,
      rating: "5",
      body: "Дякуємо!",
      author: "Олена",
      child: "Марко",
      family: "",
      status: t.published,
      inGallery: "Ні",
      socialMediaConsent: "Так",
      confirmationPhoto: "https://example.test/photos/app-1.file-1",
    });
  });

  // As the list's badge: a review of a family is private, never "hidden".
  it("writes a Чарівник's review of a family as private, with no photo", () => {
    const [, values] = cells(
      reviewsExportCsv(
        [
          row({
            entityType: "user",
            isPublished: false,
            authorFirstName: null,
            familyUsername: "petro",
            childName: null,
            applicationId: null,
            socialMediaConsent: null,
            confirmationPhoto: null,
          }),
        ],
        deps,
      ),
    );
    const byColumn = Object.fromEntries(
      REVIEWS_EXPORT_COLUMNS.map((column, i) => [column, values[i]]),
    );

    expect(byColumn).toMatchObject({
      kind: t.export.kinds.user,
      // The handle, behind the formula guard's apostrophe.
      author: "'@olena",
      family: "'@petro",
      status: t.private,
      // Unanswered stays empty rather than reading «ні».
      socialMediaConsent: "",
      confirmationPhoto: "",
    });
  });
});
