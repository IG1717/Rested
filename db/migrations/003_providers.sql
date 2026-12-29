-- WHOOP and Oura support. Each user syncs from one tracker, chosen when they first connect.
-- health_user_id holds that provider's user id, and the token columns hold its tokens.
-- google_sub stays the sign-in identity for everyone.

ALTER TABLE users
  ADD COLUMN provider text NOT NULL DEFAULT 'google' CHECK (provider IN ('google', 'whoop', 'oura'));

ALTER TABLE users DROP CONSTRAINT users_health_user_id_key;
CREATE UNIQUE INDEX users_provider_health_user_idx ON users(provider, health_user_id);
