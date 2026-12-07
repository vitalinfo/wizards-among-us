import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { StateEvent } from "@/features/campaigns/analytics";
import type { ChildGender, UkraineRegion } from "@/db/enums";
import type { Count } from "@/features/campaigns/breakdowns";
import { axe } from "@/test/axe";

vi.mock("next-intl/server", async () =>
  (await import("@/test/serverIntl")).serverIntl(),
);
const data = vi.hoisted(() => ({
  actor: { kind: "admin", id: "a1", email: "admin@example.com" } as unknown,
  campaign: { status: "archived", archivedAt: null } as {
    status: "draft" | "active" | "archived";
    archivedAt: Date | null;
  },
  events: [] as StateEvent[],
  byRegion: [] as Count<UkraineRegion>[],
  byAge: [] as Count<number>[],
  byGender: [] as Count<ChildGender>[],
}));
vi.mock("@/lib/auth/session", () => ({
  getSessionActor: async () => data.actor,
}));
// The campaign and the events are database reads; what is under test is how
// the page draws them.
vi.mock("@/features/campaigns/adminQueries", () => ({
  getAdminCampaign: async (id: string) => ({
    id,
    title: "Святий Миколай 2026",
    ...data.campaign,
  }),
}));
vi.mock("@/features/campaigns/analyticsQueries", () => ({
  listCampaignStateEvents: async () => data.events,
  countCampaignApplicationsByRegion: async () => data.byRegion,
  countCampaignApplicationsByAge: async () => data.byAge,
  countCampaignApplicationsByGender: async () => data.byGender,
}));
vi.mock("@/components/admin/AdminNav", () => ({ AdminNav: () => null }));
const redirect = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
);
vi.mock("next/navigation", () => ({
  redirect,
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import messages from "../../../../../../../messages/uk.json";

import CampaignAnalyticsPage from "../page";

const t = messages.admin.campaigns.analytics;
const ID = "d75c6aa0-d3c3-468b-bffa-6ca82a25a1da";

async function renderPage(campaignId = ID) {
  const ui = await CampaignAnalyticsPage({
    params: Promise.resolve({ campaignId }),
  });
  return render(<>{ui}</>);
}

beforeEach(() => {
  data.actor = { kind: "admin", id: "a1", email: "admin@example.com" };
  data.campaign = { status: "archived", archivedAt: null };
  data.events = [];
  data.byRegion = [];
  data.byAge = [];
  data.byGender = [];
});

describe("the campaign analytics page", () => {
  it("shows the running counts at the end of each day, quiet days included", async () => {
    data.events = [
      { applicationId: "a", day: "2026-11-01", state: "waiting" },
      { applicationId: "b", day: "2026-11-01", state: "waiting" },
      { applicationId: "c", day: "2026-11-01", state: "other" },
      { applicationId: "a", day: "2026-11-03", state: "claimed" },
      { applicationId: "c", day: "2026-11-03", state: "rejected" },
      { applicationId: "b", day: "2026-11-03", state: "claimed" },
      { applicationId: "b", day: "2026-11-03", state: "fulfilled" },
    ];
    const { container } = await renderPage();

    const table = screen.getByRole("table", { name: t.tableCaption });
    for (const header of [
      t.day,
      t.series.waiting,
      t.series.claimed,
      t.series.fulfilled,
      t.series.rejected,
    ]) {
      expect(
        within(table).getByRole("columnheader", { name: header }),
      ).toBeInTheDocument();
    }

    const first = within(table).getByRole("row", { name: /01\.11\.2026/ });
    expect(
      within(first)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["2", "0", "0", "0"]);
    const quiet = within(table).getByRole("row", { name: /02\.11\.2026/ });
    expect(
      within(quiet)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["2", "0", "0", "0"]);
    // «Взяті» counts the fulfilled child too.
    const last = within(table).getByRole("row", { name: /03\.11\.2026/ });
    expect(
      within(last)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["0", "2", "1", "1"]);

    expect(
      screen.getByRole("img", { name: t.chartDescription }),
    ).toBeInTheDocument();
    // The legend names the lines in text, so no line is told apart by
    // colour alone.
    const figure = screen.getAllByRole("figure")[0]; // the day chart is first
    expect(within(figure).getByText(t.chartTitle)).toBeInTheDocument();
    expect(
      within(figure)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      t.series.waiting,
      t.series.claimed,
      t.series.fulfilled,
      t.series.rejected,
    ]);

    expect(await axe(container)).toHaveNoViolations();
  });

  it("runs an archived campaign on to the day it was archived, in Kyiv", async () => {
    // 22:30 UTC on 4 Dec is already 5 Dec in Kyiv.
    data.campaign = {
      status: "archived",
      archivedAt: new Date("2026-12-04T22:30:00Z"),
    };
    data.events = [{ applicationId: "a", day: "2026-12-01", state: "claimed" }];
    await renderPage();

    const table = screen.getByRole("table", { name: t.tableCaption });
    const last = within(table).getByRole("row", { name: /05\.12\.2026/ });
    expect(
      within(last)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["0", "1", "0", "0"]);
    expect(
      within(table).queryByRole("row", { name: /06\.12\.2026/ }),
    ).not.toBeInTheDocument();
  });

  it("splits the campaign's applications by the region the family left", async () => {
    data.events = [{ applicationId: "a", day: "2026-11-01", state: "waiting" }];
    data.byRegion = [
      { value: "donetsk", count: 3 },
      { value: "kharkiv", count: 1 },
    ];
    const { container } = await renderPage();

    const figure = screen.getByRole("figure", {
      name: t.regionsTitle,
    });
    const items = within(figure).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent(`${messages.regions.donetsk}3`);
    expect(items[1]).toHaveTextContent(`${messages.regions.kharkiv}1`);
    // The regions the form offers stay on the chart at zero.
    expect(
      within(figure).getByText(messages.regions.crimea).closest("li"),
    ).toHaveTextContent(`${messages.regions.crimea}0`);

    expect(await axe(container)).toHaveNoViolations();
  });

  it("splits the campaign's applications by the child's age and sex", async () => {
    data.events = [{ applicationId: "a", day: "2026-11-01", state: "waiting" }];
    data.byAge = [
      { value: 1, count: 2 },
      { value: 5, count: 1 },
    ];
    data.byGender = [{ value: "girl", count: 3 }];
    const { container } = await renderPage();

    const age = screen.getByRole("figure", { name: t.ageTitle });
    const ages = within(age).getAllByRole("listitem");
    // Every year the form accepts, youngest first, in Ukrainian plurals.
    expect(ages).toHaveLength(18);
    expect(ages[0]).toHaveTextContent("0 років0");
    expect(ages[1]).toHaveTextContent("1 рік2");
    expect(ages[2]).toHaveTextContent("2 роки0");
    expect(ages[5]).toHaveTextContent("5 років1");

    const gender = screen.getByRole("figure", { name: t.genderTitle });
    expect(
      within(gender)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([`${messages.genders.boy}0`, `${messages.genders.girl}3`]);

    expect(await axe(container)).toHaveNoViolations();
  });

  it("says so when the campaign has no applications yet", async () => {
    await renderPage();

    expect(screen.getByText(t.empty)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("sends anyone who is not an admin to the admin login", async () => {
    data.actor = { kind: "user", id: "u1", roles: ["volunteer"] };

    await expect(renderPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/admin/login");
  });

  it("is a 404 for an id that is not a uuid", async () => {
    await expect(renderPage("index.php")).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
