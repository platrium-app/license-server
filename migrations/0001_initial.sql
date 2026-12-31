-- Times are in UTC, as 2027-01-01T00:00:00.000Z.

-- An installation is its ID and its key together. Somebody else who learns the ID can't
-- take its place, because they have another key.
CREATE TABLE installations (
  id TEXT PRIMARY KEY,
  installation_id TEXT NOT NULL,
  public_key TEXT NOT NULL,
  version TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  UNIQUE (installation_id, public_key)
);

-- There is one for each ID, also if the installation has a new key.
CREATE TABLE trials (
  installation_id TEXT PRIMARY KEY,
  installation TEXT NOT NULL REFERENCES installations (id),
  customer TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ends_at TEXT NOT NULL
);

-- What Stripe said last. Stripe decides, this is a copy.
CREATE TABLE subscriptions (
  id TEXT PRIMARY KEY, -- the ID at Stripe
  installation TEXT NOT NULL REFERENCES installations (id),
  customer_id TEXT NOT NULL,
  customer TEXT NOT NULL,
  plan TEXT NOT NULL,
  billing TEXT NOT NULL CHECK (billing IN ('fixed', 'growing', 'unlimited')),
  period TEXT NOT NULL CHECK (period IN ('month', 'year')),
  users INTEGER, -- NULL if unlimited
  state TEXT NOT NULL CHECK (state IN ('active', 'past_due', 'cancelled')),
  paid_until TEXT NOT NULL,
  cancels_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX subscriptions_installation ON subscriptions (installation);

-- Every license that was issued.
CREATE TABLE licenses (
  id TEXT PRIMARY KEY,
  installation TEXT NOT NULL REFERENCES installations (id),
  subscription TEXT REFERENCES subscriptions (id), -- NULL for a trial
  customer TEXT NOT NULL,
  plan TEXT NOT NULL,
  trial INTEGER NOT NULL,
  billing TEXT NOT NULL,
  users INTEGER, -- the limit if fixed, the reported number if growing
  issued_at TEXT NOT NULL,
  paid_until TEXT NOT NULL,
  ends_at TEXT NOT NULL
);
CREATE INDEX licenses_installation ON licenses (installation, issued_at);

-- What happened, for good.
CREATE TABLE audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  installation TEXT,
  installation_id TEXT,
  subscription TEXT,
  license TEXT,
  details TEXT NOT NULL
);
CREATE INDEX audit_events_installation ON audit_events (installation_id, id);

CREATE TRIGGER audit_events_stay BEFORE DELETE ON audit_events
BEGIN SELECT RAISE(ABORT, 'audit events can not be deleted'); END;
CREATE TRIGGER audit_events_stay_the_same BEFORE UPDATE ON audit_events
BEGIN SELECT RAISE(ABORT, 'audit events can not be changed'); END;

-- Who has which license now.
CREATE VIEW current_licenses AS
SELECT i.installation_id, l.customer, l.plan, l.trial, l.billing, l.users, s.state, s.period,
  l.issued_at, l.paid_until, l.ends_at, s.cancels_at, i.version, i.last_seen_at, l.id AS license, l.subscription
FROM licenses l
JOIN installations i ON i.id = l.installation
LEFT JOIN subscriptions s ON s.id = l.subscription
WHERE l.rowid = (SELECT MAX(n.rowid) FROM licenses n WHERE n.installation = l.installation);
