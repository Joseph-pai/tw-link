-- TaiwanLink Phase 6+: Durable signaling queue for Netlify HTTP polling mode
-- Serverless invocations are stateless, so WebRTC SDP/ICE and control events
-- are stored in PostgreSQL and polled every ~2 seconds by each paired device.

CREATE TABLE IF NOT EXISTS signaling_messages (
  id BIGSERIAL PRIMARY KEY,
  pairing_id UUID NOT NULL REFERENCES pairings(id) ON DELETE CASCADE,
  to_device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  from_device_id UUID REFERENCES devices(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '5 minutes')
);

CREATE INDEX IF NOT EXISTS idx_signaling_poll
  ON signaling_messages (to_device_id, id)
  WHERE expires_at > NOW();
