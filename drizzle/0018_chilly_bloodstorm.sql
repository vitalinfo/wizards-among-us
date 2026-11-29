ALTER TABLE "reviews" ADD COLUMN "entity_type" text;--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "entity_id" uuid;--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "campaign_id" uuid;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_entity_type_valid" CHECK (entity_type is null or entity_type in ('application', 'campaign', 'user'));