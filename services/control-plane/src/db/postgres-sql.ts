/**
 * Parameterized PostgreSQL statements enforcing atomic 1:1 pairing locks.
 * Execute PAIR_REQUEST inside BEGIN ... COMMIT; unique_violation (23505) on
 * uniq_active_controller_pairing / uniq_active_host_pairing guarantees zero races.
 */
export const PostgresPairingSql = {
  lockPairDevices: `
    SELECT id, owner_user_id, role, platform, revoked_at
    FROM devices
    WHERE id IN ($1, $2)
    ORDER BY id
    FOR UPDATE
  `,
  insertPendingPairing: `
    INSERT INTO pairings (id, controller_device_id, host_device_id, status, created_by, created_at)
    VALUES ($1, $2, $3, 'PENDING', $4, NOW())
    RETURNING *
  `,
  acceptPairing: `
    UPDATE pairings
    SET status = 'ACTIVE', activated_at = NOW()
    WHERE id = $1 AND host_device_id = $2 AND status = 'PENDING'
    RETURNING *
  `,
  rejectPairing: `
    UPDATE pairings
    SET status = 'REJECTED', unbound_at = NOW(), end_reason = 'HOST_REJECT'
    WHERE id = $1 AND host_device_id = $2 AND status = 'PENDING'
    RETURNING *
  `,
  unbindPairing: `
    UPDATE pairings
    SET status = 'UNBOUND', unbound_at = NOW(), end_reason = $3
    WHERE id = $1
      AND (controller_device_id = $2 OR host_device_id = $2)
      AND status IN ('PENDING', 'ACTIVE')
    RETURNING *
  `,
  stopSessionsForPairing: `
    UPDATE sessions
    SET status = 'DISCONNECTED', ended_at = NOW(), disconnect_reason = $2
    WHERE pairing_id = $1 AND status IN ('CONNECTING', 'CONNECTED', 'RECONNECTING')
  `,
  markDeviceOfflineOnly: `
    UPDATE devices
    SET presence = 'OFFLINE'
    WHERE id = $1
  `,
  markSessionsReconnecting: `
    UPDATE sessions
    SET status = 'RECONNECTING', disconnect_reason = 'NETWORK_LOST'
    WHERE pairing_id IN (
      SELECT id FROM pairings
      WHERE (controller_device_id = $1 OR host_device_id = $1)
        AND status = 'ACTIVE'
    )
      AND status IN ('CONNECTING', 'CONNECTED')
  `,
} as const;
