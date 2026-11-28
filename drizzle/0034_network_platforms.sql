-- LinkedIn, Snapchat, Pinterest, X and Reddit, plus confirmed campaign edits.
--
-- network_ad_accounts and network_daily_metrics are shared. The network column
-- is part of every unique key. A read that forgets it mixes one network's
-- spend into another.
--
-- contacts.ad_network says which of those five a lead came from. A campaign id
-- without that column would land on the Meta tab.
--
-- 🔴 Apply BEFORE deploying the code that reads these tables. sync_kind values
-- are added outside a transaction: Postgres rejects ADD VALUE inside one on
-- older servers. Run this file on its own, then deploy.

ALTER TYPE sync_kind ADD VALUE IF NOT EXISTS 'linkedin_daily';
ALTER TYPE sync_kind ADD VALUE IF NOT EXISTS 'linkedin_backfill';
ALTER TYPE sync_kind ADD VALUE IF NOT EXISTS 'snapchat_daily';
ALTER TYPE sync_kind ADD VALUE IF NOT EXISTS 'snapchat_backfill';
ALTER TYPE sync_kind ADD VALUE IF NOT EXISTS 'pinterest_daily';
ALTER TYPE sync_kind ADD VALUE IF NOT EXISTS 'pinterest_backfill';
ALTER TYPE sync_kind ADD VALUE IF NOT EXISTS 'x_daily';
ALTER TYPE sync_kind ADD VALUE IF NOT EXISTS 'x_backfill';
ALTER TYPE sync_kind ADD VALUE IF NOT EXISTS 'reddit_daily';
ALTER TYPE sync_kind ADD VALUE IF NOT EXISTS 'reddit_backfill';

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS ad_network text;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS network_campaign_id text;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS network_click_id text;

CREATE TABLE IF NOT EXISTS network_ad_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  network text NOT NULL,
  account_id text NOT NULL,
  account_name text,
  currency text,
  timezone text,
  status text NOT NULL DEFAULT 'active',
  access_token_encrypted text,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT network_ad_accounts_key UNIQUE (client_id, network, account_id)
);

CREATE TABLE IF NOT EXISTS network_daily_metrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  network text NOT NULL,
  account_id text NOT NULL DEFAULT '',
  date date NOT NULL,
  campaign_id text NOT NULL DEFAULT '',
  campaign_name text,
  impressions bigint NOT NULL DEFAULT 0,
  clicks integer NOT NULL DEFAULT 0,
  spend numeric(14,4) NOT NULL DEFAULT 0,
  conversions numeric(14,2) NOT NULL DEFAULT 0,
  currency text,
  raw jsonb,
  synced_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT network_daily_metrics_key UNIQUE (client_id, network, account_id, date, campaign_id)
);

CREATE INDEX IF NOT EXISTS network_daily_metrics_client_idx
  ON network_daily_metrics (client_id, network, date);

CREATE TABLE IF NOT EXISTS ad_edits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  platform text NOT NULL,
  campaign_id text NOT NULL DEFAULT '',
  kind text NOT NULL,
  proposal_id text NOT NULL,
  status text NOT NULL,
  detail jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ad_edits_client_idx ON ad_edits (client_id, created_at);
