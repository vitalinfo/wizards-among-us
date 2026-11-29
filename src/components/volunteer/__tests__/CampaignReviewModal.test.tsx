import { NextIntlClientProvider } from "next-intl";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ReviewActionState } from "@/features/reviews/formState";

vi.mock("next-intl/server", async () =>
  (await import("@/test/serverIntl")).serverIntl(),
);
const action = vi.hoisted(() => ({
  calls: [] as Array<{ view: unknown; rating: unknown; body: unknown }>,
  result: { status: "idle" } as ReviewActionState,
}));
vi.mock("@/app/account/(shell)/volunteer/review/actions", () => ({
  submitCampaignReviewAction: async (
    view: unknown,
    _prev: ReviewActionState,
    formData: FormData,
  ) => {
    action.calls.push({
      view,
      rating: formData.get("rating"),
      body: formData.get("body"),
    });
    return action.result;
  },
}));

import messages from "../../../../messages/uk.json";
import { locale } from "@/i18n/config";
import { axe } from "@/test/axe";

import { CampaignReviewModal } from "../CampaignReviewModal";

const t = messages.volunteer.review;
const view = { tab: "active", page: 2, per: 10 } as const;

async function renderModal() {
  const ui = await CampaignReviewModal({ view });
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

describe("CampaignReviewModal", () => {
  it("asks for a rating in words, with the words optional", async () => {
    const { container } = await renderModal();

    const dialog = screen.getByRole("dialog", { name: t.title });
    expect(dialog).toHaveAccessibleDescription(t.intro);
    const group = within(dialog).getByRole("group", { name: t.ratingLegend });
    for (const label of Object.values(t.ratings)) {
      expect(within(group).getByRole("radio", { name: label })).toBeRequired();
    }
    const body = within(dialog).getByRole("textbox", { name: t.bodyLabel });
    expect(body).not.toBeRequired();
    // Says before they write that the words may be published, and how.
    expect(body).toHaveAttribute("placeholder", t.bodyHint);
    // × goes back to the same view of the list.
    expect(
      screen.getByRole("link", { name: messages.common.close }),
    ).toHaveAttribute("href", "/account/volunteer/claims?tab=active&page=2");
    expect(await axe(container)).toHaveNoViolations();
  });

  it("sends the rating and the words with the list's view", async () => {
    const user = userEvent.setup();
    await renderModal();

    await user.click(screen.getByRole("radio", { name: t.ratings[4] }));
    await user.type(
      screen.getByRole("textbox", { name: t.bodyLabel }),
      "Було тепло.",
    );
    await user.click(screen.getByRole("button", { name: t.submit }));

    expect(action.calls).toEqual([{ view, rating: "4", body: "Було тепло." }]);
  });

  it("says why the server refused, in the Чарівник's words", async () => {
    const user = userEvent.setup();
    action.result = { status: "blocked", reason: "already_reviewed" };
    await renderModal();

    await user.click(screen.getByRole("radio", { name: t.ratings[5] }));
    await user.click(screen.getByRole("button", { name: t.submit }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      t.errors.already_reviewed,
    );
  });

  // Every reason the action can give has a sentence.
  it("has copy for each refusal", () => {
    expect(Object.keys(t.errors).sort()).toEqual(
      ["already_reviewed", "invalid", "no_claim"].sort(),
    );
  });
});
