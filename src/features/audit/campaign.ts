import { sql, type SQL } from "drizzle-orm";

import { applications } from "@/db/schema";

// audit_logs.campaign_id for a row about an application: read from the
// application in the same INSERT, so no caller has to look it up and none can
// forget to. Null when the application no longer exists — a caller that has
// just deleted it passes the campaign itself.
export function applicationCampaignId(
  applicationId: string,
): SQL<string | null> {
  return sql`(select ${applications.campaignId} from ${applications} where ${applications.id} = ${applicationId})`;
}
