ALTER TABLE "reviews" DROP CONSTRAINT "reviews_entity_type_valid";--> statement-breakpoint
ALTER TABLE "reviews" ALTER COLUMN "entity_type" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "reviews" ALTER COLUMN "entity_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "reviews" ALTER COLUMN "campaign_id" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_entity_author_idx" ON "reviews" USING btree ("entity_type","entity_id","user_id","campaign_id");--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_family_review_private" CHECK (entity_type <> 'user' or (is_published = false and in_gallery = false));--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_entity_type_valid" CHECK (entity_type in ('application', 'campaign', 'user'));