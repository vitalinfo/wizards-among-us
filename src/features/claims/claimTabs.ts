import {
  DEFAULT_PAGE_SIZE,
  parsePageSize,
  type PageSize,
} from "@/lib/pageSize";

import type { ClaimTab } from "./queries";

// The url grammar for «Мої підопічні» — the tab, the page and the page size,
// so every view is addressable and the browser's back button returns to the
// one you were on.
// Same approach as the browse filters and the moderation queue.

export const CLAIM_TABS = [
  "all",
  "active",
  "completed",
] as const satisfies readonly ClaimTab[];

export type ClaimsQuery = { tab: ClaimTab; page: number; per: PageSize };

export function parseClaimsQuery(params: {
  tab?: string;
  page?: string;
  per?: string;
}): ClaimsQuery {
  const page = Number(params.page);
  return {
    // An unknown tab falls back to «Всі» rather than erroring: a hand-edited
    // url must never blank the list.
    tab: (CLAIM_TABS as readonly string[]).includes(params.tab ?? "")
      ? (params.tab as ClaimTab)
      : "all",
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    per: parsePageSize(params.per),
  };
}

export function claimsHref(query: Partial<ClaimsQuery> = {}): string {
  const params = new URLSearchParams();
  if (query.tab && query.tab !== "all") {
    params.set("tab", query.tab);
  }
  // Changing TAB resets to page 1 — a narrower tab may not have the page you
  // were on. The caller says which it means by passing one or the other.
  if (query.page && query.page > 1) {
    params.set("page", String(query.page));
  }
  // Kept on every link, tabs included, so a chosen size is not undone by the
  // next click.
  if (query.per && query.per !== DEFAULT_PAGE_SIZE) {
    params.set("per", String(query.per));
  }
  const qs = params.toString();
  return `/account/volunteer/claims${qs ? `?${qs}` : ""}`;
}

// The confirmation for the optional «Опрацьовано» mark, drawn over the list:
// `process` sets it, `unprocess` takes it off. Page state rather than client
// script (see ui/Modal) — the control that opens one is a link to this.
export const CLAIM_DIALOGS = ["process", "unprocess"] as const;
export type ClaimDialog = (typeof CLAIM_DIALOGS)[number];

export function claimDialogHref(
  query: ClaimsQuery,
  dialog: ClaimDialog,
  applicationId: string,
): string {
  const list = claimsHref(query);
  const params = new URLSearchParams({ dialog, id: applicationId });
  return `${list}${list.includes("?") ? "&" : "?"}${params.toString()}`;
}

// The Чарівник's review of the campaign, opened from the card above the list.
// The same page state, but about no one child, so it carries no id.
const REVIEW_DIALOG = "review";

export function claimsReviewHref(query: ClaimsQuery): string {
  const list = claimsHref(query);
  return `${list}${list.includes("?") ? "&" : "?"}dialog=${REVIEW_DIALOG}`;
}

export function isClaimsReviewDialog(params: { dialog?: string }): boolean {
  return params.dialog === REVIEW_DIALOG;
}

// The Чарівник's review of one child's family, opened from that child's row.
// The id is the APPLICATION's — the row that was clicked; whose family it is
// is worked out on the server, never carried in the url.
const FAMILY_REVIEW_DIALOG = "family-review";

export function claimsFamilyReviewHref(
  query: ClaimsQuery,
  applicationId: string,
): string {
  const list = claimsHref(query);
  const params = new URLSearchParams({
    dialog: FAMILY_REVIEW_DIALOG,
    id: applicationId,
  });
  return `${list}${list.includes("?") ? "&" : "?"}${params.toString()}`;
}

// The application the family review is asked for, if the url asks for one.
export function parseFamilyReviewDialog(params: {
  dialog?: string;
  id?: string;
}): string | null {
  return params.dialog === FAMILY_REVIEW_DIALOG && params.id ? params.id : null;
}

// Which dialog the url asks for, if any. Unknown values open nothing.
export function parseClaimDialog(params: {
  dialog?: string;
  id?: string;
}): { dialog: ClaimDialog; id: string } | null {
  return params.id &&
    (CLAIM_DIALOGS as readonly string[]).includes(params.dialog ?? "")
    ? { dialog: params.dialog as ClaimDialog, id: params.id }
    : null;
}
