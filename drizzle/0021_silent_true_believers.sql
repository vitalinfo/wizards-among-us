ALTER TABLE "audit_logs" ADD COLUMN "campaign_id" uuid;--> statement-breakpoint
CREATE INDEX "audit_logs_campaign_idx" ON "audit_logs" USING btree ("campaign_id","created_at");