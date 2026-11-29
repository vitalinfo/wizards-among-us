import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ctaVariants } from "@/components/ui/ctaStyles";
import { ListPager } from "@/components/ui/ListPager";
import { CampaignReviewCard } from "@/components/volunteer/CampaignReviewCard";
import { CampaignReviewModal } from "@/components/volunteer/CampaignReviewModal";
import { ClaimDialogModal } from "@/components/volunteer/ClaimDialogModal";
import { ClaimsTable } from "@/components/volunteer/ClaimsTable";
import { ClaimTabs } from "@/components/volunteer/ClaimTabs";
import { FamilyReviewModal } from "@/components/volunteer/FamilyReviewModal";
import { getActiveCampaignForIntake } from "@/features/campaigns/queries";
import { getApplicationForFileAccess } from "@/features/applications/queries";
import { canToggleProcessed } from "@/features/claims/authz";
import {
  claimsHref,
  claimsReviewHref,
  isClaimsReviewDialog,
  parseClaimDialog,
  parseClaimsQuery,
  parseFamilyReviewDialog,
  type ClaimDialog,
} from "@/features/claims/claimTabs";
import { countMyClaims, listMyClaims } from "@/features/claims/queries";
import {
  canLeaveCampaignReview,
  canLeaveFamilyReview,
} from "@/features/reviews/authz";
import {
  hasReviewedCampaign,
  hasReviewedFamily,
} from "@/features/reviews/queries";
import { isUser } from "@/lib/actor";
import { signedOutRedirect } from "@/lib/auth/returnPath";
import { getSessionActor } from "@/lib/auth/session";
import { pageCount as countPages } from "@/lib/pageSize";
import { isUuid } from "@/lib/uuid";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

// «Мої підопічні» (Figma 130:2506) — the children this volunteer holds.
//
// The LIST carries no sensitive data any more: name, age, campaign, state. The
// current town, the delivery details and the family's contact are behind «Дії»,
// on one child at a time, which is also where the audit entry for reading them
// is written. The old page printed all of it on every card and logged one event
// for the lot.
export default async function MyClaimsPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    page?: string;
    per?: string;
    dialog?: string;
    id?: string;
  }>;
}) {
  const actor = await getSessionActor();
  if (!isUser(actor)) {
    redirect(signedOutRedirect(actor, "/account/volunteer/claims"));
  }

  const t = await getTranslations("volunteer.claims");
  const params = await searchParams;
  const query = parseClaimsQuery(params);
  const campaign = await getActiveCampaignForIntake();

  const total = campaign
    ? await countMyClaims(actor.id, campaign.id, query.tab)
    : 0;
  // Whether this volunteer holds ANY child, whatever the tab — the same count
  // when the tab is «Всі», so it costs a second query only on the other two.
  const holdsAny =
    query.tab === "all"
      ? total > 0
      : campaign
        ? (await countMyClaims(actor.id, campaign.id, "all")) > 0
        : false;
  const { per } = query;
  const pageCount = countPages(total, per);
  const page = Math.min(query.page, pageCount);
  const rows =
    campaign && total > 0
      ? await listMyClaims(actor.id, campaign.id, {
          tab: query.tab,
          limit: per,
          offset: (page - 1) * per,
        })
      : [];

  const requested = parseClaimDialog(params);
  const dialog = requested ? await loadDialog(actor, requested) : null;
  const view = { ...query, page };

  // The review of the campaign as a whole: offered to someone who holds a
  // child and has not left it yet. The card and its dialog follow the same
  // answer, so a stale or hand-edited url opens nothing.
  const reviewOffered =
    campaign !== null &&
    canLeaveCampaignReview(actor, {
      holdsClaim: holdsAny,
      alreadyReviewed: holdsAny
        ? await hasReviewedCampaign(actor.id, campaign.id)
        : false,
    });
  // The review of one child's family, asked for from that child's row.
  const familyReviewId =
    dialog === null ? parseFamilyReviewDialog(params) : null;
  const familyReview = familyReviewId
    ? await loadFamilyReview(actor, familyReviewId)
    : null;

  const reviewOpen =
    reviewOffered &&
    dialog === null &&
    familyReview === null &&
    isClaimsReviewDialog(params);
  const dialogOpen = dialog !== null || familyReview !== null || reviewOpen;

  return (
    <>
      {/* inert while a dialog is up: Tab must not walk into the list under
          it. The header and sidebar are outside this page — InertOutside, in
          the dialog, covers those. */}
      <div className="pt-10 pb-10 lg:pt-11" inert={dialogOpen}>
        <div className="flex flex-col gap-2">
          <h1 className="text-xl leading-5 font-semibold tracking-[-0.03em]">
            {t("title")}
          </h1>
          <p className="text-muted-foreground max-w-[839px] text-base leading-5 tracking-[-0.03em]">
            {t("intro")}
          </p>
        </div>

        {reviewOffered ? (
          <CampaignReviewCard href={claimsReviewHref(view)} />
        ) : null}

        {/* No tabs for someone who holds nobody — there is nothing to filter,
          and the design draws the empty cabinet without them. They DO stay up
          when only one tab is empty: «Завершені» being empty is an answer, and
          losing the control that got you there would leave no way back to
          «Всі». */}
        {holdsAny ? (
          <div className="mt-10">
            <ClaimTabs current={query.tab} per={per} />
          </div>
        ) : null}

        {rows.length === 0 ? (
          <Empty tab={query.tab} />
        ) : (
          <>
            <div className="mt-8">
              <ClaimsTable rows={rows} query={view} />
            </div>
            <ListPager
              label={t("pager.label")}
              page={page}
              pageCount={pageCount}
              total={total}
              from={(page - 1) * per + 1}
              to={(page - 1) * per + rows.length}
              per={per}
              hrefFor={(target) =>
                claimsHref({ tab: query.tab, page: target, per })
              }
              sizeHref={(size) => claimsHref({ tab: query.tab, per: size })}
            />
          </>
        )}
      </div>

      {dialog ? (
        <ClaimDialogModal
          dialog={dialog.dialog}
          applicationId={dialog.applicationId}
          childName={dialog.childName ?? t("noName")}
          view={view}
        />
      ) : null}
      {familyReview ? (
        <FamilyReviewModal
          applicationId={familyReview.applicationId}
          childName={familyReview.childName ?? t("noName")}
          view={view}
        />
      ) : null}
      {reviewOpen ? <CampaignReviewModal view={view} /> : null}
    </>
  );
}

// The confirmation opens only when the action behind it would be allowed: the
// volunteer holds this child, and its status is the one the dialog moves from.
// Anything else — a stale or hand-edited url — opens nothing.
async function loadDialog(
  actor: Parameters<typeof canToggleProcessed>[0],
  requested: { dialog: ClaimDialog; id: string },
) {
  const context = await getApplicationForFileAccess(requested.id);
  if (
    !context ||
    !canToggleProcessed(actor, context.application, context.claim) ||
    context.application.status !==
      (requested.dialog === "process" ? "claimed" : "processed")
  ) {
    return null;
  }
  return {
    dialog: requested.dialog,
    applicationId: requested.id,
    childName: context.application.childName,
  };
}

// The family review opens only for the volunteer who holds this child now, in
// the running campaign, and has not reviewed the family yet — the same rule the
// action applies. Anything else opens nothing.
async function loadFamilyReview(
  actor: Parameters<typeof canLeaveFamilyReview>[0] & { id: string },
  applicationId: string,
) {
  const context = isUuid(applicationId)
    ? await getApplicationForFileAccess(applicationId)
    : null;
  if (
    !context ||
    !canLeaveFamilyReview(actor, context.claim, {
      campaignActive: context.campaignActive,
      alreadyReviewed: await hasReviewedFamily(
        actor.id,
        context.application.parentId,
        context.application.campaignId,
      ),
    })
  ) {
    return null;
  }
  return {
    applicationId,
    childName: context.application.childName,
  };
}

// «Ваші підопічні ще попереду» — and a different sentence when it is a TAB that
// is empty rather than the whole cabinet. A volunteer who has five completed
// children and clicks «Активні» has not been told anything about being new.
async function Empty({ tab }: { tab: "all" | "active" | "completed" }) {
  const t = await getTranslations("volunteer.claims.empty");

  return (
    <div className="flex flex-col items-center py-16 text-center lg:py-24">
      <h2 className="font-display max-w-[320px] text-[40px] leading-10 font-bold tracking-[-0.03em] lg:max-w-none lg:text-[92px] lg:leading-[94px]">
        {t.rich(tab === "all" ? "title" : `${tab}Title`, {
          em: (chunks) => <span className="text-primary">{chunks}</span>,
          br: () => <br className="hidden lg:inline" />,
        })}
      </h2>
      <p className="text-muted-foreground mt-6 max-w-[320px] text-sm leading-5 tracking-[-0.03em] lg:max-w-[678px] lg:text-base">
        {t(tab === "all" ? "body" : `${tab}Body`)}
      </p>
      <Link
        href="/account/volunteer/children"
        className={cn(
          ctaVariants.primary,
          "focus-visible:outline-ring mt-8 inline-flex h-16 items-center justify-center rounded-full px-10 text-base font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 lg:mt-[72px]",
        )}
      >
        {t("cta")}
      </Link>
    </div>
  );
}
