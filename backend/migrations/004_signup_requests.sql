ALTER TABLE users ADD COLUMN can_approve boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX single_signup_owner ON users(can_approve) WHERE can_approve;

-- Pending requests are never login identities or session holders.
CREATE TABLE signup_requests (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 username text NOT NULL UNIQUE,
 password_hash text NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT (now()+interval '10 minutes')
);

-- One alert device per owner. Changing phones replaces the subscription.
CREATE TABLE approval_push (
 owner_id bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 public_key text NOT NULL,
 private_key text NOT NULL,
 subscription jsonb
);
