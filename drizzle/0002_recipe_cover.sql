CREATE TYPE "public"."cover_source" AS ENUM('uploaded', 'generated');--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "cover_storage_key" text;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "cover_source" "cover_source";--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_cover_pair" CHECK (("recipes"."cover_storage_key" IS NULL) = ("recipes"."cover_source" IS NULL));