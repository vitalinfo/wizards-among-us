import { NextIntlClientProvider } from "next-intl";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ReviewActionState } from "@/features/reviews/formState";

vi.mock("next-intl/server", async () =>
  (await import("@/test/serverIntl")).serverIntl(),
);
const action = vi.hoisted(() => ({
  calls: [] as Array<{
    applicationId: unknown;
    view: unknown;
    rating: unknown;
  }>,
  result: { status: "idle" } as ReviewActionState,
}));
vi.mock("@/app/account/(shell)/volunteer/review/actions", () => ({
  submitFamilyReviewAction: async (
    applicationId: unknown,
    view: unknown,
    _prev: ReviewActionState,
    formData: FormData,
  ) => {
    action.calls.push({ applicationId, view, rating: formData.get("rating") });
    return action.result;
  },
}));

import messages from "../../../../messages/uk.json";
import { locale } from "@/i18n/config";
import { axe } from "@/test/axe";

import { FamilyReviewModal } from "../FamilyReviewModal";

const t = messages.volunteer.familyReview;
const view = { tab: "completed", page: 1, per: 10 } as const;

async function renderModal() {
  const ui = await FamilyReviewModal({
    applicationId: "a1",
    childName: "Софійка",
    view,
  });
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  action.calls = [];
  action.result = { status: "idle" };
});

describe("FamilyReviewModal", () => {
  // Who reads it is said before anything is written: the team, not the family.
  it("names the child's family and says the review is not public", async () => {
    const { container } = await renderModal();

    const dialog = screen.getByRole("dialog", { name: t.title });
    expect(dialog).toHaveAccessibleDescription(
      t.intro.replace("{name}", "Софійка"),
    );
    const group = within(dialog).getByRole("group", { name: t.ratingLegend });
    for (const label of Object.values(t.ratings)) {
      expect(within(group).getByRole("radio", { name: label })).toBeRequired();
    }
    const body = within(dialog).getByRole("textbox", { name: t.bodyLabel });
    expect(body).not.toBeRequired();
    expect(body).toHaveAttribute("placeholder", t.bodyHint);
    expect(
      screen.getByRole("link", { name: messages.common.close }),
    ).toHaveAttribute("href", "/account/volunteer/claims?tab=completed");
    expect(await axe(container)).toHaveNoViolations();
  });

  it("sends the rating for the row it was opened from", async () => {
    const user = userEvent.setup();
    await renderModal();

    await user.click(screen.getByRole("radio", { name: t.ratings[2] }));
    await user.click(screen.getByRole("button", { name: t.submit }));

    expect(action.calls).toEqual([{ applicationId: "a1", view, rating: "2" }]);
  });

  it("says why the server refused", async () => {
    const user = userEvent.setup();
    action.result = { status: "blocked", reason: "no_claim" };
    await renderModal();

    await user.click(screen.getByRole("radio", { name: t.ratings[5] }));
    await user.click(screen.getByRole("button", { name: t.submit }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      t.errors.no_claim,
    );
  });

  it("has copy for each refusal", () => {
    expect(Object.keys(t.errors).sort()).toEqual(
      ["already_reviewed", "invalid", "no_claim"].sort(),
    );
  });
});
