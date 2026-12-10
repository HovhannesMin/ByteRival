CREATE TABLE account_email_delivery (
  id TEXT PRIMARY KEY, sealed TEXT NOT NULL, expires INTEGER NOT NULL,
  available INTEGER NOT NULL, started INTEGER, attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX account_email_delivery_due ON account_email_delivery(available,id) WHERE started IS NULL;
CREATE INDEX account_email_delivery_expiry ON account_email_delivery(expires);
