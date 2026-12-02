-- Idempotent schema. Runs on every boot (see migrate.js).
-- All money is stored in pesewas (integer, 1 GHS = 100 pesewas) to avoid float errors.

CREATE TABLE IF NOT EXISTS event (
  id          smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  title       text NOT NULL,
  subtitle    text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT '',
  date_label  text NOT NULL,
  gates_open  text NOT NULL DEFAULT '',
  venue       text NOT NULL,
  currency    char(3) NOT NULL DEFAULT 'GHS',
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tiers (
  id             text PRIMARY KEY,
  name           text NOT NULL,
  price_pesewas  integer NOT NULL CHECK (price_pesewas >= 0),
  capacity       integer NOT NULL CHECK (capacity >= 0),
  sold_out       boolean NOT NULL DEFAULT false,
  description    text NOT NULL DEFAULT '',
  perks          jsonb NOT NULL DEFAULT '[]'::jsonb,
  sort_order     integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  key    text PRIMARY KEY,
  value  jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id                 bigserial PRIMARY KEY,
  reference          text NOT NULL UNIQUE,
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed')),
  full_name          text NOT NULL,
  email              text NOT NULL,
  phone              text NOT NULL,
  membership         text NOT NULL,
  payment_method     text NOT NULL,           -- what the buyer chose: momo | card
  items              jsonb NOT NULL,          -- [{tierId, tierName, quantity, unitPricePesewas}]
  ticket_count       integer NOT NULL,
  subtotal_pesewas   integer NOT NULL,
  fee_pesewas        integer NOT NULL,
  total_pesewas      integer NOT NULL,
  currency           char(3) NOT NULL,
  paystack_tx_id     bigint,
  payment_label      text,                    -- e.g. "MTN MoMo", "Visa card"
  failure_reason     text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  paid_at            timestamptz
);
CREATE INDEX IF NOT EXISTS orders_email_idx ON orders (email);
CREATE INDEX IF NOT EXISTS orders_pending_idx ON orders (created_at) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS passes (
  ref_code        text PRIMARY KEY,
  order_id        bigint NOT NULL REFERENCES orders (id),
  tier_id         text NOT NULL REFERENCES tiers (id),
  tier_name       text NOT NULL,
  price_pesewas   integer NOT NULL,
  attendee        text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  checked_in_at   timestamptz
);
CREATE INDEX IF NOT EXISTS passes_order_idx ON passes (order_id);
CREATE INDEX IF NOT EXISTS passes_tier_idx ON passes (tier_id);

CREATE TABLE IF NOT EXISTS recovery_codes (
  id          bigserial PRIMARY KEY,
  email       text NOT NULL,
  code_hash   text NOT NULL,
  attempts    integer NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recovery_email_idx ON recovery_codes (email, created_at DESC);

CREATE TABLE IF NOT EXISTS analytics_events (
  id          bigserial PRIMARY KEY,
  type        text NOT NULL CHECK (type IN ('visit', 'click')),
  label       text NOT NULL,
  step        smallint,
  visitor_id  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS analytics_created_idx ON analytics_events (created_at DESC);
