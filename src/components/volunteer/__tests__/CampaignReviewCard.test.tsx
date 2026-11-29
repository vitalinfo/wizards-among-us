import { NextIntlClientProvider } from "next-intl";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import messages from "../../../../messages/uk.json";
import { axe } from "@/test/axe";

import { CampaignReviewCard } from "../CampaignReviewCard";

const t = messages.volunteer.claims.feedback;

describe("CampaignReviewCard", () => {
  it("invites the review with a link to the dialog", async () => {
    const { container } = render(
      <NextIntlClientProvider locale="uk" messages={messages}>
        <CampaignReviewCard href="/account/volunteer/claims?dialog=review" />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("region", { name: t.title })).toHaveTextContent(
      t.body,
    );
    expect(screen.getByRole("link", { name: t.cta })).toHaveAttribute(
      "href",
      "/account/volunteer/claims?dialog=review",
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
