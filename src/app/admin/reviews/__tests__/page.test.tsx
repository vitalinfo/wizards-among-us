import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { listReviewsForModeration } from "@/features/reviews/queries";
import { axe } from "@/test/axe";

type ReviewRow = Awaited<ReturnType<typeof listReviewsForModeration>>[number];

vi.mock("next-intl/server", async () =>
  (await import("@/test/serverIntl")).serverIntl(),
);
// The session and the queue are database reads; what is under test is how
// the page draws them.
vi.mock("@/lib/auth/session", () => ({
  getSessionActor: async () => ({
    kind: "admin",
    id: "a1",
    email: "admin@example.com",
  }),
}));
const data = vi.hoisted(() => ({
  rows: [] as ReviewRow[],
  // The filter's total; null means "just the rows on this page".
  total: null as number | null,
  filter: undefined as Record<string, unknown> | undefined,
  slice: undefined as { limit: number; offset: number } | undefined,
}));
vi.mock("@/features/reviews/queries", () => ({
  countReviewsForModeration: async () => data.total ?? data.rows.length,
  listReviewsForModeration: async (
    filter: Record<string, unknown>,
    slice: { limit: number; offset: number },
  ) => {
    data.filter = filter;
    data.slice = slice;
    return data.rows;
  },
}));
const CAMPAIGN_ID = "3c2b1a09-8f7e-4d6c-9b5a-493827160514";
vi.mock("@/features/campaigns/adminQueries", () => ({
  listCampaigns: async () => [
    { id: CAMPAIGN_ID, title: "Святий Миколай 2026", status: "active" },
  ],
}));
// The person a ?author= / ?about= names, so the page can say whose list it is.
vi.mock("@/features/users/adminQueries", () => ({
  getUserForAdmin: async (id: string) => ({
    id,
    firstName: "Олена",
    lastName: "Коваль",
  }),
}));
// The turn buttons refresh the page after a turn; the redirect stays real.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: () => {} }),
}));
// AdminNav is async (RTL cannot render it nested).
vi.mock("@/components/admin/AdminNav", () => ({ AdminNav: () => null }));
// Pager is async too, and has its own spec. This stand-in draws what the page
// hands it, so what is under test is the page's arithmetic and its urls.
vi.mock("@/components/ui/Pager", () => ({
  Pager: (props: {
    label: string;
    page: number;
    pageCount: number;
    total: number;
    from: number;
    to: number;
    hrefFor: (page: number) => string;
  }) => (
    <nav aria-label={props.label}>
      <p>{`${props.from}–${props.to} / ${props.total}, ${props.page} / ${props.pageCount}`}</p>
      {props.page > 1 ? <a href={props.hrefFor(props.page - 1)}>prev</a> : null}
      {props.page < props.pageCount ? (
        <a href={props.hrefFor(props.page + 1)}>next</a>
      ) : null}
    </nav>
  ),
}));
vi.mock("../actions", () => ({
  setReviewPublishedAction: async () => {},
  setReviewInGalleryAction: async () => {},
}));

import messages from "../../../../../messages/uk.json";

import AdminReviewsPage from "../page";

const t = messages.admin.reviews;
const USER_ID = "d75c6aa0-d3c3-468b-bffa-6ca82a25a1da";
const APPLICATION_ID = "0f1e2d3c-4b5a-4968-8776-655443322110";
const FAMILY_ID = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const FILE_ID = "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d";

function review(overrides: Partial<ReviewRow>): ReviewRow {
  return {
    id: "r1",
    rating: 5,
    body: "Дякуємо!",
    isPublished: false,
    inGallery: false,
    createdAt: new Date("2026-11-01T10:00:00Z"),
    authorId: USER_ID,
    authorFirstName: "Олена",
    authorUsername: "olena",
    entityType: "application",
    campaignTitle: "Святий Миколай 2026",
    familyId: null,
    familyFirstName: null,
    familyUsername: null,
    applicationId: APPLICATION_ID,
    childName: "Марко",
    socialMediaConsent: true,
    confirmationPhoto: null,
    ...overrides,
  };
}

async function renderPage(
  rows: ReviewRow[],
  status?: string,
  {
    page,
    gallery,
    kind,
    rating,
    campaign,
    author,
    about,
    total = null,
  }: {
    page?: string;
    gallery?: string;
    kind?: string;
    rating?: string;
    campaign?: string;
    author?: string;
    about?: string;
    total?: number | null;
  } = {},
) {
  data.rows = rows;
  data.total = total;
  const ui = await AdminReviewsPage({
    searchParams: Promise.resolve({
      status,
      gallery,
      kind,
      rating,
      campaign,
      author,
      about,
      page,
    }),
  });
  // The photo's lightbox is a client component inside the server tree.
  return render(
    <NextIntlClientProvider locale="uk" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

// jsdom implements <dialog> but not the modal behaviour.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AdminReviewsPage", () => {
  it("shows the empty state", async () => {
    await renderPage([]);
    expect(screen.getByText(t.empty)).toBeInTheDocument();
  });

  it("lists every review by default", async () => {
    await renderPage([review({})]);

    expect(data.filter?.status).toBe("all");
    expect(screen.getByLabelText(t.filter.status)).toHaveValue("all");
  });

  // Stars, as on the claim card and the application page — one image to
  // assistive tech, named by the rating.
  it("shows the rating as stars", async () => {
    await renderPage([review({ rating: 3 })]);

    expect(
      screen.getByRole("img", { name: t.rating.replace("{rating}", "3") }),
    ).toBeInTheDocument();
  });

  it("narrows the list to the status in the url", async () => {
    await renderPage([review({ isPublished: true })], "published");

    expect(data.filter?.status).toBe("published");
    expect(screen.getByLabelText(t.filter.status)).toHaveValue("published");
  });

  it("narrows the list to the gallery filter in the url, alongside the status", async () => {
    await renderPage([review({})], "published", { gallery: "eligible" });

    expect(data.filter).toEqual({
      status: "published",
      gallery: "eligible",
      kind: "all",
      rating: null,
      campaignId: null,
      authorId: null,
      aboutId: null,
    });
    expect(screen.getByLabelText(t.filter.gallery.label)).toHaveValue(
      "eligible",
    );
  });

  it("keeps the gallery filter in the pager's links", async () => {
    await renderPage([review({})], undefined, {
      gallery: "in",
      page: "2",
      total: 120,
    });

    const pager = screen.getByRole("navigation", { name: t.pager.label });
    expect(within(pager).getByRole("link", { name: "next" })).toHaveAttribute(
      "href",
      "/admin/reviews?gallery=in&page=3",
    );
  });

  it("says the filter matched nothing when only the gallery filter narrows", async () => {
    await renderPage([], undefined, { gallery: "in" });

    expect(screen.getByText(t.emptyFiltered)).toBeInTheDocument();
    expect(screen.queryByText(t.empty)).not.toBeInTheDocument();
  });

  it("reads an unknown status as all", async () => {
    await renderPage([review({})], "deleted");

    expect(data.filter?.status).toBe("all");
  });

  it("asks for the first page by default", async () => {
    await renderPage([review({})]);

    expect(data.slice).toEqual({ limit: 50, offset: 0 });
    const pager = screen.getByRole("navigation", { name: t.pager.label });
    expect(pager).toHaveTextContent("1–1 / 1, 1 / 1");
  });

  it("reads the page from the url and keeps the filter in the pager's links", async () => {
    await renderPage([review({})], "hidden", { page: "2", total: 120 });

    expect(data.filter?.status).toBe("hidden");
    expect(data.slice).toEqual({ limit: 50, offset: 50 });
    const pager = screen.getByRole("navigation", { name: t.pager.label });
    expect(pager).toHaveTextContent("51–51 / 120, 2 / 3");
    expect(within(pager).getByRole("link", { name: "prev" })).toHaveAttribute(
      "href",
      "/admin/reviews?status=hidden",
    );
    expect(within(pager).getByRole("link", { name: "next" })).toHaveAttribute(
      "href",
      "/admin/reviews?status=hidden&page=3",
    );
  });

  // A stale link, or publishing the last review on a filtered page, must not
  // land on an empty slice that reads as "no reviews".
  it("clamps a page past the end to the last page", async () => {
    await renderPage([review({})], undefined, { page: "9", total: 75 });

    expect(data.slice).toEqual({ limit: 50, offset: 50 });
  });

  it("reads a nonsense page as the first", async () => {
    await renderPage([review({})], undefined, { page: "-3", total: 120 });

    expect(data.slice).toEqual({ limit: 50, offset: 0 });
  });

  // «No reviews yet» over a filtered list would read as if there were none.
  it("says the filter matched nothing, not that there are no reviews", async () => {
    await renderPage([], "hidden");

    expect(screen.getByText(t.emptyFiltered)).toBeInTheDocument();
    expect(screen.queryByText(t.empty)).not.toBeInTheDocument();
  });

  it("links the author to their user page and the child to the application", async () => {
    const { container } = await renderPage([review({})]);

    const item = screen.getByRole("listitem");
    expect(within(item).getByRole("link", { name: "Олена" })).toHaveAttribute(
      "href",
      `/admin/users/${USER_ID}`,
    );
    expect(within(item).getByRole("link", { name: "Марко" })).toHaveAttribute(
      "href",
      `/admin/applications/${APPLICATION_ID}`,
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  // A Чарівник's review of the campaign has no child to name: the byline says
  // whose words these are and which campaign, and offers no gallery button.
  it("names the campaign for a Чарівник's overall review", async () => {
    const { container } = await renderPage([
      review({
        entityType: "campaign",
        applicationId: null,
        childName: null,
        socialMediaConsent: null,
      }),
    ]);

    const item = screen.getByRole("listitem");
    expect(item).toHaveTextContent(
      "Чарівник про ініціативу «Святий Миколай 2026»",
    );
    expect(item).not.toHaveTextContent("дитина");
    // Only the author is a link.
    expect(within(item).getAllByRole("link")).toHaveLength(1);
    expect(
      within(item).getByRole("button", { name: t.publishCta }),
    ).toBeInTheDocument();
    expect(
      within(item).queryByRole("button", { name: t.addToGalleryCta }),
    ).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  // A Чарівник's review of a family is for admins only: the row names the
  // family, says by text that it is not public, and has nothing to publish.
  it("names the family for a Чарівник's review of one, and offers no publishing", async () => {
    const { container } = await renderPage([
      review({
        entityType: "user",
        applicationId: null,
        childName: null,
        socialMediaConsent: null,
        familyId: FAMILY_ID,
        familyFirstName: "Петро",
      }),
    ]);

    const item = screen.getByRole("listitem");
    expect(item).toHaveTextContent("Чарівник про родину Петро");
    expect(within(item).getByRole("link", { name: "Петро" })).toHaveAttribute(
      "href",
      `/admin/users/${FAMILY_ID}`,
    );
    expect(within(item).getByText(t.private)).toBeInTheDocument();
    expect(within(item).queryByText(t.hidden)).toBeNull();
    expect(within(item).queryByRole("button")).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("narrows the list to the kind in the url, and keeps it in the pager", async () => {
    await renderPage([review({ entityType: "campaign" })], undefined, {
      kind: "campaign",
      total: 60,
    });

    expect(data.filter?.kind).toBe("campaign");
    expect(screen.getByLabelText(t.filter.kind.label)).toHaveValue("campaign");
    expect(screen.getByRole("link", { name: "next" })).toHaveAttribute(
      "href",
      "/admin/reviews?kind=campaign&page=2",
    );
  });

  it("narrows the list to the rating in the url, and keeps it in the pager", async () => {
    await renderPage([review({ rating: 2 })], undefined, {
      rating: "2",
      total: 60,
    });

    expect(data.filter?.rating).toBe(2);
    expect(screen.getByLabelText(t.filter.rating.label)).toHaveValue("2");
    expect(screen.getByRole("link", { name: "next" })).toHaveAttribute(
      "href",
      "/admin/reviews?rating=2&page=2",
    );
  });

  it("falls back to the @username, and leaves an unlinked review's child as plain text", async () => {
    await renderPage([
      review({
        authorFirstName: null,
        applicationId: null,
        childName: null,
      }),
    ]);

    const item = screen.getByRole("listitem");
    expect(within(item).getByRole("link", { name: "@olena" })).toHaveAttribute(
      "href",
      `/admin/users/${USER_ID}`,
    );
    // Only the author is a link; the missing application has nowhere to go.
    expect(within(item).getAllByRole("link")).toHaveLength(1);
    expect(item).toHaveTextContent("дитина: —");
  });

  it("shows the family's gift photo as a thumbnail linked through the authorized route", async () => {
    const { container } = await renderPage([
      review({ confirmationPhoto: { id: FILE_ID, version: 1700000000000 } }),
    ]);

    const title = t.photoTitle.replace("{child}", "Марко");
    const thumbnail = screen.getByRole("link", {
      name: messages.common.lightbox.open.replace("{title}", title),
    });
    // Through the authorized, audit-logged route — never a storage URL.
    expect(thumbnail).toHaveAttribute(
      "href",
      `/api/applications/${APPLICATION_ID}/files/${FILE_ID}?v=1700000000000`,
    );

    // The overlay's photo carries the description; the thumbnail inside the
    // named link stays decorative so it isn't read twice.
    expect(
      screen.getByRole("img", { name: t.photoAlt, hidden: true }),
    ).toHaveAttribute("src", thumbnail.getAttribute("href"));
    expect(await axe(container)).toHaveNoViolations();
  });

  it("shows no thumbnail when the family has not added a gift photo", async () => {
    await renderPage([review({ confirmationPhoto: null })]);

    // By the photo's name: the rating's stars are an img too.
    expect(
      screen.queryByRole("img", { name: t.photoAlt, hidden: true }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Фото з подарунком/ }),
    ).not.toBeInTheDocument();
  });

  it("lets the admin turn the gift photo", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ ok: true }));
    await renderPage([
      review({ confirmationPhoto: { id: FILE_ID, version: 1700000000000 } }),
    ]);

    await user.click(screen.getByRole("link", { name: /Фото з подарунком/ }));
    const dialog = screen.getByRole("dialog", {
      name: t.photoTitle.replace("{child}", "Марко"),
    });
    await user.click(
      within(dialog).getByRole("button", {
        name: messages.common.lightbox.rotateRight,
      }),
    );

    // This photo's own endpoint, without the cache-busting version.
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/applications/${APPLICATION_ID}/files/${FILE_ID}/rotate`,
      expect.objectContaining({ method: "POST" }),
    );
  });

  describe("gallery", () => {
    const photo = { id: FILE_ID, version: 1700000000000 };

    it("offers to add a consented review's photo to the gallery", async () => {
      const { container } = await renderPage([
        review({ confirmationPhoto: photo }),
      ]);

      expect(
        screen.getByRole("button", { name: t.addToGalleryCta }),
      ).toBeInTheDocument();
      expect(
        within(screen.getByRole("listitem")).queryByText(t.inGallery),
      ).not.toBeInTheDocument();
      expect(await axe(container)).toHaveNoViolations();
    });

    // null is "never answered" — not a yes.
    it.each([false, null])(
      "does not offer it when the consent is %s",
      async (socialMediaConsent) => {
        await renderPage([
          review({ confirmationPhoto: photo, socialMediaConsent }),
        ]);

        expect(
          screen.queryByRole("button", { name: t.addToGalleryCta }),
        ).not.toBeInTheDocument();
      },
    );

    it("does not offer it without a gift photo", async () => {
      await renderPage([review({ confirmationPhoto: null })]);

      expect(
        screen.queryByRole("button", { name: t.addToGalleryCta }),
      ).not.toBeInTheDocument();
    });

    it("says by text that the photo is in the gallery, and offers to remove it", async () => {
      await renderPage([review({ confirmationPhoto: photo, inGallery: true })]);

      // Scoped to the review: the filter's option reads the same.
      expect(
        within(screen.getByRole("listitem")).getByText(t.inGallery),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: t.removeFromGalleryCta }),
      ).toBeInTheDocument();
    });

    // A family that withdrew consent after the photo went in: the photo must
    // still be removable.
    it("still offers removal once the family is no longer eligible", async () => {
      await renderPage([
        review({
          confirmationPhoto: photo,
          inGallery: true,
          socialMediaConsent: false,
        }),
      ]);

      expect(
        screen.getByRole("button", { name: t.removeFromGalleryCta }),
      ).toBeInTheDocument();
    });
  });

  it("narrows the list to one campaign, and offers its export", async () => {
    await renderPage([review({})], undefined, {
      campaign: CAMPAIGN_ID,
      kind: "application",
    });

    expect(data.filter?.campaignId).toBe(CAMPAIGN_ID);
    expect(screen.getByLabelText(t.filter.campaign)).toHaveValue(CAMPAIGN_ID);
    // The applied filter, every page of it.
    expect(screen.getByRole("link", { name: t.export.cta })).toHaveAttribute(
      "href",
      `/admin/reviews/export?kind=application&campaign=${CAMPAIGN_ID}`,
    );
  });

  // The route refuses «Усі кампанії», so the page offers no link to it.
  it("offers no export across every campaign", async () => {
    await renderPage([review({})]);

    expect(screen.queryByRole("link", { name: t.export.cta })).toBeNull();
  });

  it("reads a campaign it does not know as every campaign", async () => {
    await renderPage([review({})], undefined, {
      campaign: "0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a",
    });

    expect(data.filter?.campaignId).toBeNull();
    expect(screen.getByLabelText(t.filter.campaign)).toHaveValue("all");
  });

  // The person filters arrive from /admin/users/[id] as a bare id, so the page
  // names whose list it is.
  it("narrows the list to the reviews one person wrote, and says so", async () => {
    const { container } = await renderPage([review({})], undefined, {
      author: USER_ID,
    });

    expect(data.filter?.authorId).toBe(USER_ID);
    expect(
      screen.getByText(t.filter.byAuthor.replace("{name}", "Олена Коваль")),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(t.filter.authorId)).toHaveValue(USER_ID);
    expect(await axe(container)).toHaveNoViolations();
  });

  it("narrows the list to the reviews about one person, and says so", async () => {
    await renderPage([review({})], undefined, { about: FAMILY_ID });

    expect(data.filter?.aboutId).toBe(FAMILY_ID);
    expect(
      screen.getByText(t.filter.aboutUser.replace("{name}", "Олена Коваль")),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t.filter.reset })).toHaveAttribute(
      "href",
      "/admin/reviews",
    );
  });
});
