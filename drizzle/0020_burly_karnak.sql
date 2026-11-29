ALTER TABLE "reviews" DROP CONSTRAINT "reviews_application_id_applications_id_fk";
--> statement-breakpoint
DROP INDEX "reviews_application_idx";--> statement-breakpoint
ALTER TABLE "reviews" DROP COLUMN "application_id";