import { useTranslations } from "next-intl";
import Link from "next/link";

import { ChevronRightIcon } from "@/components/icons";
import { buttonVariants } from "@/components/ui/buttonStyles";
import {
  ALL_REVIEWS,
  isNarrowed,
  REVIEW_GALLERY_FILTERS,
  REVIEW_KIND_FILTERS,
  REVIEW_RATING_FILTERS,
  REVIEW_STATUS_FILTERS,
  type ReviewListFilter,
  reviewsExportHref,
  reviewsHref,
} from "@/features/reviews/listFilter";
import { UUID_INPUT_PATTERN } from "@/lib/uuid";

const FIELD =
  "border-border bg-surface focus-visible:outline-ring rounded-md border py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2";

// A plain GET form, like the moderation and audit filters: the browser builds
// the query string the page already parses, so filtering needs no client
// JavaScript and every filtered list stays a shareable url.
//
// Not async (useTranslations, not getTranslations) so the page that nests it
// stays renderable in a test — React cannot await a component mid-tree.
export function ReviewFilterForm({
  filter,
  campaigns,
}: {
  filter: ReviewListFilter;
  // Newest first, as listCampaigns returns them.
  campaigns: readonly { id: string; title: string; status: string }[];
}) {
  const t = useTranslations("admin.reviews.filter");
  const tExport = useTranslations("admin.reviews.export");
  const people = [
    { name: "author", label: t("authorId"), value: filter.authorId },
    { name: "about", label: t("aboutId"), value: filter.aboutId },
  ];
  const selects = [
    {
      name: "campaign",
      label: t("campaign"),
      value: filter.campaignId ?? "all",
      options: [
        { value: "all", label: t("allCampaigns") },
        ...campaigns.map((campaign) => ({
          value: campaign.id,
          label:
            campaign.status === "active"
              ? t("activeCampaign", { title: campaign.title })
              : campaign.title,
        })),
      ],
    },
    {
      name: "status",
      label: t("status"),
      value: filter.status,
      options: REVIEW_STATUS_FILTERS.map((value) => ({
        value,
        label: t(value),
      })),
    },
    {
      name: "gallery",
      label: t("gallery.label"),
      value: filter.gallery,
      options: REVIEW_GALLERY_FILTERS.map((value) => ({
        value,
        label: t(`gallery.${value}`),
      })),
    },
    {
      name: "kind",
      label: t("kind.label"),
      value: filter.kind,
      options: REVIEW_KIND_FILTERS.map((value) => ({
        value,
        label: t(`kind.${value}`),
      })),
    },
    {
      name: "rating",
      label: t("rating.label"),
      value: filter.rating === null ? "all" : String(filter.rating),
      options: [
        { value: "all", label: t("rating.all") },
        ...REVIEW_RATING_FILTERS.map((rating) => ({
          value: String(rating),
          label: t("rating.value", { rating }),
        })),
      ],
    },
  ];

  return (
    // Keyed by the applied filters: the selects are uncontrolled, and «Скинути»
    // is a client-side navigation that re-renders this tree in place, so
    // without a remount the old value would stay on screen.
    <form
      key={reviewsHref(filter)}
      method="get"
      action="/admin/reviews"
      aria-label={t("legend")}
      // Two columns: the selects pair up, and each person field is one uuid
      // wide beside the other. Four across left a campaign's title and «Від
      // Чарівників про ініціативу» a few characters each. On a phone the
      // selects still pair up, but an id takes a row of its own — beside
      // anything else a uuid shows four characters.
      className="border-border bg-surface-muted grid grid-cols-2 items-end gap-3 rounded-lg border p-4"
    >
      {selects.map((select) => (
        <div key={select.name} className="flex min-w-0 flex-col gap-1">
          <label htmlFor={select.name} className="text-xs font-medium">
            {select.label}
          </label>
          {/* appearance-none plus our own chevron, as in the other filters:
              the platform's arrow lands against the border on macOS. */}
          <div className="relative">
            <select
              id={select.name}
              name={select.name}
              defaultValue={select.value}
              className={`${FIELD} w-full appearance-none truncate pr-9 pl-3`}
            >
              {select.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronRightIcon
              aria-hidden="true"
              className="text-muted-foreground pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 rotate-90"
            />
          </div>
        </div>
      ))}

      {/* Also set by the two links on a person's admin page, so narrowing
          the status of one person's reviews stays inside that person's. */}
      {people.map((person) => (
        <div
          key={person.name}
          className="col-span-2 flex min-w-0 flex-col gap-1 sm:col-span-1"
        >
          <label htmlFor={person.name} className="text-xs font-medium">
            {person.label}
          </label>
          <input
            type="text"
            id={person.name}
            name={person.name}
            defaultValue={person.value ?? ""}
            pattern={UUID_INPUT_PATTERN}
            autoComplete="off"
            spellCheck={false}
            className={`${FIELD} w-full min-w-0 px-3 font-mono`}
          />
        </div>
      ))}

      <div className="col-span-2 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          className="bg-primary text-primary-foreground focus-visible:outline-ring rounded-md px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {t("apply")}
        </button>

        {/* Only once something is actually narrowed — a reset that resets
            nothing is noise on every page load. */}
        {isNarrowed(filter) ? (
          <Link
            href={reviewsHref(ALL_REVIEWS)}
            className={`${buttonVariants.outline} focus-visible:outline-ring rounded-md px-4 py-[calc(0.5rem-1.5px)] text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2`}
          >
            {t("reset")}
          </Link>
        ) : null}

        {/* The APPLIED filter, not what is half-chosen in the form. Only for
            one campaign, as the applications export — the route refuses
            «Усі кампанії». A plain <a>: the route answers with an attachment,
            so the browser saves it and stays here. Pushed to the row's right
            edge, as on the applications list: it acts on the applied filter,
            not on this form, so it stands apart from the two buttons that do. */}
        {filter.campaignId ? (
          <a
            href={reviewsExportHref(filter)}
            className={`${buttonVariants.outline} focus-visible:outline-ring ml-auto rounded-md px-4 py-[calc(0.5rem-1.5px)] text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2`}
          >
            {tExport("cta")}
          </a>
        ) : null}
      </div>
    </form>
  );
}
