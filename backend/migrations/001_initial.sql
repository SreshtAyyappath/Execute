CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE users (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 username text NOT NULL UNIQUE,
 password_hash text NOT NULL,
 effect text NOT NULL DEFAULT 'strike' CHECK(effect IN ('instant','fade','strike'))
);
CREATE TABLE sessions (
 token bytea PRIMARY KEY,
 user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
 expires timestamptz NOT NULL
);
CREATE INDEX session_expiry ON sessions(expires);
CREATE TABLE tasks (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 2000),
 position bigint NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz,
 request_id uuid NOT NULL,
 UNIQUE(user_id,request_id)
);
CREATE INDEX active_order ON tasks(user_id,position,id) WHERE completed_at IS NULL;
CREATE INDEX history ON tasks(user_id,completed_at DESC) WHERE completed_at IS NOT NULL;
