-- Folio 3.0 — reliable desktop sync + missing indexes.
--
-- 1) `server_modified_at` is a cursor the SERVER assigns every time it writes a
--    row (a trigger does it, so web edits, desktop pushes, bulk updates and
--    foreign-key actions are all covered). Desktop pull now reads "everything
--    this server changed since I last asked" instead of trusting the editing
--    device's own clock, so an edit made offline and pushed late still reaches
--    every other device. `updated_at` keeps its meaning (client edit time, used
--    for Last-Write-Wins).
-- 2) Indexes for the hot queries that had none.
--
-- Everything is idempotent: running this file twice changes nothing.

ALTER TABLE "folio_projects" ADD COLUMN IF NOT EXISTS "server_modified_at" timestamp;--> statement-breakpoint
ALTER TABLE "folio_milestones" ADD COLUMN IF NOT EXISTS "server_modified_at" timestamp;--> statement-breakpoint
ALTER TABLE "folio_tasks" ADD COLUMN IF NOT EXISTS "server_modified_at" timestamp;--> statement-breakpoint
ALTER TABLE "folio_subtasks" ADD COLUMN IF NOT EXISTS "server_modified_at" timestamp;--> statement-breakpoint
ALTER TABLE "folio_ideas" ADD COLUMN IF NOT EXISTS "server_modified_at" timestamp;--> statement-breakpoint

-- Existing rows are stamped "now" (UTC, one distinct moment per row) so every
-- desktop downloads the whole workspace once after this upgrade. That heals any
-- change an older version could have missed. Re-applying it is harmless:
-- Last-Write-Wins keeps newer local edits.
UPDATE "folio_projects" SET "server_modified_at" = (clock_timestamp() AT TIME ZONE 'UTC') WHERE "server_modified_at" IS NULL;--> statement-breakpoint
UPDATE "folio_milestones" SET "server_modified_at" = (clock_timestamp() AT TIME ZONE 'UTC') WHERE "server_modified_at" IS NULL;--> statement-breakpoint
UPDATE "folio_tasks" SET "server_modified_at" = (clock_timestamp() AT TIME ZONE 'UTC') WHERE "server_modified_at" IS NULL;--> statement-breakpoint
UPDATE "folio_subtasks" SET "server_modified_at" = (clock_timestamp() AT TIME ZONE 'UTC') WHERE "server_modified_at" IS NULL;--> statement-breakpoint
UPDATE "folio_ideas" SET "server_modified_at" = (clock_timestamp() AT TIME ZONE 'UTC') WHERE "server_modified_at" IS NULL;--> statement-breakpoint

ALTER TABLE "folio_projects" ALTER COLUMN "server_modified_at" SET DEFAULT (clock_timestamp() AT TIME ZONE 'UTC');--> statement-breakpoint
ALTER TABLE "folio_milestones" ALTER COLUMN "server_modified_at" SET DEFAULT (clock_timestamp() AT TIME ZONE 'UTC');--> statement-breakpoint
ALTER TABLE "folio_tasks" ALTER COLUMN "server_modified_at" SET DEFAULT (clock_timestamp() AT TIME ZONE 'UTC');--> statement-breakpoint
ALTER TABLE "folio_subtasks" ALTER COLUMN "server_modified_at" SET DEFAULT (clock_timestamp() AT TIME ZONE 'UTC');--> statement-breakpoint
ALTER TABLE "folio_ideas" ALTER COLUMN "server_modified_at" SET DEFAULT (clock_timestamp() AT TIME ZONE 'UTC');--> statement-breakpoint
ALTER TABLE "folio_projects" ALTER COLUMN "server_modified_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "folio_milestones" ALTER COLUMN "server_modified_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "folio_tasks" ALTER COLUMN "server_modified_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "folio_subtasks" ALTER COLUMN "server_modified_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "folio_ideas" ALTER COLUMN "server_modified_at" SET NOT NULL;--> statement-breakpoint

CREATE OR REPLACE FUNCTION folio_stamp_server_modified() RETURNS trigger AS $$
BEGIN
  NEW.server_modified_at := (clock_timestamp() AT TIME ZONE 'UTC');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint

DROP TRIGGER IF EXISTS "folio_projects_stamp_server_modified" ON "folio_projects";--> statement-breakpoint
CREATE TRIGGER "folio_projects_stamp_server_modified" BEFORE INSERT OR UPDATE ON "folio_projects" FOR EACH ROW EXECUTE FUNCTION folio_stamp_server_modified();--> statement-breakpoint
DROP TRIGGER IF EXISTS "folio_milestones_stamp_server_modified" ON "folio_milestones";--> statement-breakpoint
CREATE TRIGGER "folio_milestones_stamp_server_modified" BEFORE INSERT OR UPDATE ON "folio_milestones" FOR EACH ROW EXECUTE FUNCTION folio_stamp_server_modified();--> statement-breakpoint
DROP TRIGGER IF EXISTS "folio_tasks_stamp_server_modified" ON "folio_tasks";--> statement-breakpoint
CREATE TRIGGER "folio_tasks_stamp_server_modified" BEFORE INSERT OR UPDATE ON "folio_tasks" FOR EACH ROW EXECUTE FUNCTION folio_stamp_server_modified();--> statement-breakpoint
DROP TRIGGER IF EXISTS "folio_subtasks_stamp_server_modified" ON "folio_subtasks";--> statement-breakpoint
CREATE TRIGGER "folio_subtasks_stamp_server_modified" BEFORE INSERT OR UPDATE ON "folio_subtasks" FOR EACH ROW EXECUTE FUNCTION folio_stamp_server_modified();--> statement-breakpoint
DROP TRIGGER IF EXISTS "folio_ideas_stamp_server_modified" ON "folio_ideas";--> statement-breakpoint
CREATE TRIGGER "folio_ideas_stamp_server_modified" BEFORE INSERT OR UPDATE ON "folio_ideas" FOR EACH ROW EXECUTE FUNCTION folio_stamp_server_modified();--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "folio_projects_cursor_idx" ON "folio_projects" USING btree ("user_id","server_modified_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "folio_milestones_cursor_idx" ON "folio_milestones" USING btree ("user_id","server_modified_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "folio_tasks_cursor_idx" ON "folio_tasks" USING btree ("user_id","server_modified_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "folio_subtasks_cursor_idx" ON "folio_subtasks" USING btree ("user_id","server_modified_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "folio_ideas_cursor_idx" ON "folio_ideas" USING btree ("user_id","server_modified_at");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "folio_activities_user_created_idx" ON "folio_activities" USING btree ("user_id","created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "folio_sessions_user_idx" ON "folio_sessions" USING btree ("user_id");
