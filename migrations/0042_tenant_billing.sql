CREATE TABLE tenant_billing (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
  stripe_customer_id TEXT NOT NULL,
  stripe_subscription_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'payment_failed', 'canceled')),
  paid_period_end TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0 CHECK (cancel_at_period_end IN (0, 1)),
  last_event_created INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX tenant_billing_subscription_idx ON tenant_billing(stripe_subscription_id);
CREATE INDEX tenant_billing_customer_idx ON tenant_billing(stripe_customer_id);
CREATE TABLE stripe_processed_events (
  event_id TEXT PRIMARY KEY,
  processed_at TEXT NOT NULL
);
