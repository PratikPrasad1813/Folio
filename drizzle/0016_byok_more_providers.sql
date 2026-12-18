-- Folio 3.1 — more AI providers.
--
-- The saved-key table only allowed the first four providers by name. Folio's code
-- decides which providers exist, so the database now only checks that the value
-- looks like a provider id. Adding a provider later needs no migration.
--
-- Safe to run twice.
ALTER TABLE "folio_ai_keys" DROP CONSTRAINT IF EXISTS "folio_ai_keys_provider_chk";--> statement-breakpoint
ALTER TABLE "folio_ai_keys" ADD CONSTRAINT "folio_ai_keys_provider_chk" CHECK ("folio_ai_keys"."provider" ~ '^[a-z][a-z0-9-]{1,31}$');
