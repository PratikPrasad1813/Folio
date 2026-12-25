-- Folio 3.2 — what Folio AI may do with Google Calendar.
--
-- "off" (the default, so nothing is shared with a model until the person chooses), "read", or "write"
-- (read, and create or change events the person approves).
--
-- Safe to run twice.
ALTER TABLE "folio_ai_preferences" ADD COLUMN IF NOT EXISTS "calendar_access" text DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE "folio_ai_preferences" DROP CONSTRAINT IF EXISTS "folio_ai_preferences_calendar_chk";--> statement-breakpoint
ALTER TABLE "folio_ai_preferences" ADD CONSTRAINT "folio_ai_preferences_calendar_chk" CHECK ("folio_ai_preferences"."calendar_access" in ('off', 'read', 'write'));
