-- ONLY FOR LOCAL TESTS: the rights a Supabase project gives by itself to every new object in "public" (never run this file on a real project).
-- https://supabase.com/docs/guides/database/hardening-data-api, "Default privileges". A project may be set not to give the ones on tables
-- ("Automatically expose new tables"), so run.sh tests the migrations both without these rights and with them.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
