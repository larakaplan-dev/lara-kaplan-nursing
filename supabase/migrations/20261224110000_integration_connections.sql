-- Practice-level OAuth connections (ADR-0003). Tokens are AES-256-GCM encrypted by the
-- server (TOKEN_ENCRYPTION_KEY) before they reach this table.
--
-- RLS is enabled with deliberately NO policies: browser (anon/authenticated) clients get
-- no access at all. Only the server admin client (service role, bypasses RLS) can read it.

CREATE TABLE integration_connections (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider          text NOT NULL UNIQUE CHECK (provider IN ('microsoft')),
  connected_email   text NOT NULL,
  access_token_enc  text NOT NULL,
  refresh_token_enc text NOT NULL,
  expires_at        timestamptz NOT NULL,
  status            text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'needs_reconnect')),
  delta_link        text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER integration_connections_set_updated_at
  BEFORE UPDATE ON integration_connections
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE integration_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON integration_connections FROM anon, authenticated;
