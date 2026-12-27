-- TaiwanLink (TW-SH) Control Plane Schema (Phase 1)
-- Enforces strict 1:1 exclusive pairing via partial unique indexes and CHECK constraints.
-- Presence (ONLINE/OFFLINE) is strictly decoupled from Pairing status (ACTIVE stays locked when OFFLINE).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_name TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('windows', 'macos')),
  app_version TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('UNASSIGNED', 'CONTROLLER', 'HOST')),
  public_key TEXT NOT NULL,
  wg_public_key TEXT,
  presence TEXT NOT NULL DEFAULT 'OFFLINE' CHECK (presence IN ('ONLINE', 'OFFLINE')),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  -- In v2.0, only Windows is allowed to be a Taipei HOST.
  CONSTRAINT chk_host_windows_only CHECK (role <> 'HOST' OR platform = 'windows')
);

CREATE INDEX IF NOT EXISTS idx_devices_owner ON devices(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_devices_role_presence ON devices(role, presence) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS pairings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  controller_device_id UUID NOT NULL REFERENCES devices(id) ON DELETE RESTRICT,
  host_device_id UUID NOT NULL REFERENCES devices(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'ACTIVE', 'UNBOUND', 'REVOKED', 'REJECTED')),
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  activated_at TIMESTAMPTZ,
  unbound_at TIMESTAMPTZ,
  end_reason TEXT CHECK (end_reason IS NULL OR end_reason IN ('USER_UNBIND', 'HOST_REJECT', 'DEVICE_REVOKED', 'ADMIN_FORCE')),
  CONSTRAINT chk_no_self_pairing CHECK (controller_device_id <> host_device_id)
);

-- Strict 1:1 lock: a controller can have at most one PENDING or ACTIVE pairing.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_controller_pairing
  ON pairings (controller_device_id)
  WHERE status IN ('PENDING', 'ACTIVE');

-- Strict 1:1 lock: a host can have at most one PENDING or ACTIVE pairing.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_host_pairing
  ON pairings (host_device_id)
  WHERE status IN ('PENDING', 'ACTIVE');

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pairing_id UUID NOT NULL REFERENCES pairings(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('GATEWAY', 'DESKTOP')),
  status TEXT NOT NULL CHECK (status IN ('CONNECTING', 'CONNECTED', 'RECONNECTING', 'DISCONNECTED', 'FAILED')),
  transport_path TEXT CHECK (transport_path IS NULL OR transport_path IN ('P2P', 'RELAY')),
  session_token_hash TEXT NOT NULL,
  token_expires_at TIMESTAMPTZ NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  disconnect_reason TEXT CHECK (disconnect_reason IS NULL OR disconnect_reason IN ('USER_STOP', 'HOST_ABORT', 'NETWORK_LOST', 'UNBOUND', 'REVOKED', 'ERROR'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_pairing ON sessions(pairing_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_device_id UUID,
  actor_user_id UUID,
  target_id UUID,
  action TEXT NOT NULL,
  ip_address TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_target_created ON audit_logs(target_id, created_at DESC);
