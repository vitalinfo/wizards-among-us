import { useTranslations } from "next-intl";
import Link from "next/link";

// The invitation to review the campaign as a whole, above the list on «Мої
// підопічні». Whether it shows is the page's decision; the button is a link to
// the page state that draws the dialog (see ui/Modal).
//
// Not async (useTranslations), so a spec can render it inside the page's tree.
export function CampaignReviewCard({ href }: { href: string }) {
  const t = useTranslations("volunteer.claims.feedback");

  return (
    <section
      aria-labelledby="campaign-review-title"
      className="border-divider bg-canvas mt-8 flex flex-col gap-4 rounded-lg border px-5 py-4 lg:flex-row lg:items-center lg:justify-between"
    >
      <div className="flex flex-col gap-1">
        <h2
          id="campaign-review-title"
          className="text-base font-semibold tracking-[-0.03em]"
        >
          {t("title")}
        </h2>
        <p className="text-muted-foreground text-sm tracking-[-0.03em]">
          {t("body")}
        </p>
      </div>
      <Link
        href={href}
        className="bg-primary text-primary-foreground hover:bg-primary-hover focus-visible:outline-ring inline-flex h-11 shrink-0 items-center justify-center rounded-full px-6 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {t("cta")}
      </Link>
    </section>
  );
}
