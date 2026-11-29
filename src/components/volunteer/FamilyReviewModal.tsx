import { getTranslations } from "next-intl/server";

import { submitFamilyReviewAction } from "@/app/account/(shell)/volunteer/review/actions";
import { ReviewForm } from "@/components/parent/ReviewForm";
import { Modal } from "@/components/ui/Modal";
import { claimsHref, type ClaimsQuery } from "@/features/claims/claimTabs";

// The Чарівник's review of one child's family, drawn over «Мої підопічні».
// Read by admins only — the dialog says so before anything is written.
// Whether it may open was decided by the page; this only draws.
export async function FamilyReviewModal({
  applicationId,
  childName,
  view,
}: {
  // The row it was opened from. The family is found from it on the server.
  applicationId: string;
  childName: string;
  // The list's tab, page and size — × goes back to it, and sending lands there.
  view: ClaimsQuery;
}) {
  const t = await getTranslations("volunteer.familyReview");
  const tCommon = await getTranslations("common");

  return (
    <Modal
      title={t("title")}
      description={t("intro", { name: childName })}
      closeHref={claimsHref(view)}
      closeLabel={tCommon("close")}
    >
      <ReviewForm
        copy="volunteer.familyReview"
        action={submitFamilyReviewAction.bind(null, applicationId, view)}
      />
    </Modal>
  );
}
