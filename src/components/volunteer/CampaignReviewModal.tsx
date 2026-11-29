import { getTranslations } from "next-intl/server";

import { submitCampaignReviewAction } from "@/app/account/(shell)/volunteer/review/actions";
import { ReviewForm } from "@/components/parent/ReviewForm";
import { Modal } from "@/components/ui/Modal";
import { claimsHref, type ClaimsQuery } from "@/features/claims/claimTabs";

// The Чарівник's review of the campaign, drawn over «Мої підопічні» — the
// parent's form with the Чарівник's words. Whether it may open was decided by
// the page; this only draws.
export async function CampaignReviewModal({
  view,
}: {
  // The list's tab, page and size — × goes back to it, and sending lands there.
  view: ClaimsQuery;
}) {
  const t = await getTranslations("volunteer.review");
  const tCommon = await getTranslations("common");

  return (
    <Modal
      title={t("title")}
      description={t("intro")}
      closeHref={claimsHref(view)}
      closeLabel={tCommon("close")}
    >
      <ReviewForm
        copy="volunteer.review"
        action={submitCampaignReviewAction.bind(null, view)}
      />
    </Modal>
  );
}
