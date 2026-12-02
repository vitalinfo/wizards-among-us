import { getTranslations } from "next-intl/server";
import { NextResponse, type NextRequest } from "next/server";

import { UTF8_BOM } from "@/features/applications/csv";
import { signFileLink } from "@/features/applications/fileLinks";
import { recordAuditLog } from "@/features/audit/log";
import { listCampaigns } from "@/features/campaigns/adminQueries";
import { reviewsExportCsv } from "@/features/reviews/export";
import { parseReviewListFilter } from "@/features/reviews/listFilter";
import { listReviewsForExport } from "@/features/reviews/queries";
import { requestOrigin } from "@/lib/auth/requestOrigin";
import { getSessionActor } from "@/lib/auth/session";
import { isAdmin } from "@/lib/authz";

export const dynamic = "force-dynamic";

// /admin/reviews under the filter in the url, as a CSV — the same query string
// the page was opened with, parsed the same way, so the file is the list on
// screen (every page of it). Admin only, one campaign at a time, and every
// download is audit-logged.
export async function GET(request: NextRequest) {
  const actor = await getSessionActor();
  if (!isAdmin(actor)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const filter = parseReviewListFilter(
    Object.fromEntries(request.nextUrl.searchParams),
  );
  // «Усі кампанії» is refused rather than exported, as the applications
  // export refuses it. The page offers no link for it; this is the server
  // saying the same.
  const campaigns = await listCampaigns();
  const campaign = campaigns.find((c) => c.id === filter.campaignId);
  if (!campaign) {
    return NextResponse.json({ error: "campaign_required" }, { status: 400 });
  }

  const [tColumns, tKinds, tReviews, tApplications, rows] = await Promise.all([
    getTranslations("admin.reviews.export.columns"),
    getTranslations("admin.reviews.export.kinds"),
    getTranslations("admin.reviews"),
    getTranslations("admin.applications"),
    listReviewsForExport(filter),
  ]);
  // Not request.url: behind Heroku's router that is the dyno's own address,
  // and these links are opened from a spreadsheet.
  const origin = requestOrigin(request.headers);
  // Signed up front — signing is async, building the CSV is not.
  const tokens = new Map<string, string>();
  await Promise.all(
    rows.map(async (row) => {
      if (row.applicationId && row.confirmationPhoto) {
        tokens.set(
          row.confirmationPhoto.id,
          await signFileLink({
            applicationId: row.applicationId,
            fileId: row.confirmationPhoto.id,
            kind: "confirmation",
            adminId: actor.id,
          }),
        );
      }
    }),
  );
  const csv = reviewsExportCsv(rows, {
    heading: (column) => tColumns(column),
    kindLabel: (kind) => tKinds(kind),
    statusLabel: (status) => tReviews(status),
    yesNo: (value) => tApplications(value ? "yes" : "no"),
    photoUrl: (_applicationId, fileId) =>
      `${origin}/photos/${tokens.get(fileId)}`,
  });

  await recordAuditLog({
    actor,
    action: "campaign.reviews_exported",
    targetType: "campaign",
    targetId: campaign.id,
  });

  return new NextResponse(UTF8_BOM + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="reviews-${campaign.id}.csv"`,
      // Never held by a proxy or a shared cache.
      "Cache-Control": "private, no-store",
    },
  });
}
