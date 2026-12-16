DROP INDEX "accounts_active_idx";--> statement-breakpoint
CREATE INDEX "accounts_sort_idx" ON "accounts" USING btree ("sort_order");--> statement-breakpoint
ALTER TABLE "accounts" DROP COLUMN "archived_at";