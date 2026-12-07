import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import messages from "../../../../messages/uk.json";
import {
  ALL_REVIEWS,
  type ReviewListFilter,
} from "@/features/reviews/listFilter";
import { axe } from "@/test/axe";

import { ReviewFilterForm } from "../ReviewFilterForm";

const t = messages.admin.reviews.filter;
const tExport = messages.admin.reviews.export;
const ACTIVE_ID = "3c2b1a09-8f7e-4d6c-9b5a-493827160514";
const ARCHIVED_ID = "7d6c5b4a-3928-4170-8e6f-5d4c3b2a1908";
const CAMPAIGNS = [
  { id: ACTIVE_ID, title: "Святий Миколай 2026", status: "active" },
  { id: ARCHIVED_ID, title: "Святий Миколай 2025", status: "archived" },
];
const PERSON_ID = "d75c6aa0-d3c3-468b-bffa-6ca82a25a1da";

function renderForm(filter: Partial<ReviewListFilter> = {}) {
  return render(
    <NextIntlClientProvider locale="uk" messages={messages}>
      <ReviewFilterForm
        filter={{ ...ALL_REVIEWS, ...filter }}
        campaigns={CAMPAIGNS}
      />
    </NextIntlClientProvider>,
  );
}

describe("ReviewFilterForm", () => {
  // A GET form, so filtering needs no client JS and the url is shareable.
  it("is a GET form aimed at the reviews list", async () => {
    const { container } = renderForm();
    const form = screen.getByRole("form", { name: t.legend });

    expect(form).toHaveAttribute("method", "get");
    expect(form).toHaveAttribute("action", "/admin/reviews");
    expect(await axe(container)).toHaveNoViolations();
  });

  it("offers every status by name, with the applied one selected", () => {
    renderForm({ status: "hidden" });
    const select = screen.getByLabelText(t.status);

    expect(select).toHaveAttribute("name", "status");
    expect(select).toHaveValue("hidden");
    expect(
      within(select)
        .getAllByRole("option")
        .map((option) => [option.getAttribute("value"), option.textContent]),
    ).toEqual([
      ["all", t.all],
      ["published", t.published],
      ["hidden", t.hidden],
    ]);
    expect(screen.getByRole("button", { name: t.apply })).toHaveAttribute(
      "type",
      "submit",
    );
  });

  // A reset that resets nothing is noise.
  it("offers a reset only once the list is narrowed", () => {
    const { unmount } = renderForm();
    expect(screen.queryByRole("link", { name: t.reset })).toBeNull();
    unmount();

    renderForm({ status: "published" });
    expect(screen.getByRole("link", { name: t.reset })).toHaveAttribute(
      "href",
      "/admin/reviews",
    );
  });

  it("offers every gallery filter by name, with the applied one selected", () => {
    renderForm({ gallery: "eligible" });
    const select = screen.getByLabelText(t.gallery.label);

    expect(select).toHaveAttribute("name", "gallery");
    expect(select).toHaveValue("eligible");
    expect(
      within(select)
        .getAllByRole("option")
        .map((option) => [option.getAttribute("value"), option.textContent]),
    ).toEqual([
      ["all", t.gallery.all],
      ["in", t.gallery.in],
      ["eligible", t.gallery.eligible],
    ]);
  });

  it("offers every kind of review by name, with the applied one selected", () => {
    renderForm({ kind: "campaign" });
    const select = screen.getByLabelText(t.kind.label);

    expect(select).toHaveAttribute("name", "kind");
    expect(select).toHaveValue("campaign");
    expect(
      within(select)
        .getAllByRole("option")
        .map((option) => [option.getAttribute("value"), option.textContent]),
    ).toEqual([
      ["all", t.kind.all],
      ["application", t.kind.application],
      ["campaign", t.kind.campaign],
      ["user", t.kind.user],
    ]);
    expect(screen.getByRole("link", { name: t.reset })).toBeInTheDocument();
  });

  it("offers every rating by stars, with the applied one selected", () => {
    renderForm({ rating: 4 });
    const select = screen.getByLabelText(t.rating.label);

    expect(select).toHaveAttribute("name", "rating");
    expect(select).toHaveValue("4");
    expect(
      within(select)
        .getAllByRole("option")
        .map((option) => [option.getAttribute("value"), option.textContent]),
    ).toEqual([
      ["all", t.rating.all],
      ["5", "5 зірок"],
      ["4", "4 зірки"],
      ["3", "3 зірки"],
      ["2", "2 зірки"],
      ["1", "1 зірка"],
    ]);
    expect(screen.getByRole("link", { name: t.reset })).toBeInTheDocument();
  });

  it("offers a reset when only the gallery filter is narrowed", () => {
    renderForm({ gallery: "in" });
    expect(screen.getByRole("link", { name: t.reset })).toHaveAttribute(
      "href",
      "/admin/reviews",
    );
  });

  it("offers every campaign by name, the active one marked", () => {
    renderForm({ campaignId: ARCHIVED_ID });
    const select = screen.getByLabelText(t.campaign);

    expect(select).toHaveAttribute("name", "campaign");
    expect(select).toHaveValue(ARCHIVED_ID);
    expect(
      within(select)
        .getAllByRole("option")
        .map((option) => [option.getAttribute("value"), option.textContent]),
    ).toEqual([
      ["all", t.allCampaigns],
      [ACTIVE_ID, t.activeCampaign.replace("{title}", "Святий Миколай 2026")],
      [ARCHIVED_ID, "Святий Миколай 2025"],
    ]);
  });

  // One campaign at a time: across all of them the route would refuse it.
  it("offers the export only for one campaign, under the applied filter", () => {
    const { unmount } = renderForm();
    expect(screen.queryByRole("link", { name: tExport.cta })).toBeNull();
    unmount();

    renderForm({ campaignId: ACTIVE_ID, status: "published" });
    expect(screen.getByRole("link", { name: tExport.cta })).toHaveAttribute(
      "href",
      `/admin/reviews/export?status=published&campaign=${ACTIVE_ID}`,
    );
  });

  // Set by the links on a person's admin page, and editable here: a pasted id
  // narrows the list the same way.
  it("offers both person filters as labelled id fields", async () => {
    const user = userEvent.setup();
    const { container } = renderForm({ aboutId: PERSON_ID });
    const author = screen.getByLabelText(t.authorId);
    const about = screen.getByLabelText(t.aboutId);

    expect(author).toHaveAttribute("name", "author");
    expect(author).toHaveValue("");
    expect(about).toHaveAttribute("name", "about");
    expect(about).toHaveValue(PERSON_ID);
    expect(screen.getByRole("link", { name: t.reset })).toHaveAttribute(
      "href",
      "/admin/reviews",
    );

    // The browser refuses what the server would drop: not a uuid.
    await user.type(author, "not-an-id");
    expect(author).toBeInvalid();
    await user.clear(author);
    await user.type(author, ` ${PERSON_ID} `);
    expect(author).toBeValid();
    expect(await axe(container)).toHaveNoViolations();
  });
});
