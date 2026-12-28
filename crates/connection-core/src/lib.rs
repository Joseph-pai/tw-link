//! Connection state machine, P2P-first / Relay fallback, and exponential backoff reconnect policy.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TransportPath {
    P2p,
    Relay,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionState {
    Idle,
    Connecting,
    Connected(TransportPath),
    Reconnecting { attempt: u32 },
    Disconnected,
    Failed,
}

#[derive(Debug, Clone)]
pub struct ReconnectPolicy {
    pub base_delay_ms: u64,
    pub max_delay_ms: u64,
    pub multiplier: u32,
}

impl Default for ReconnectPolicy {
    fn default() -> Self {
        Self {
            base_delay_ms: 1_000,
            max_delay_ms: 30_000,
            multiplier: 2,
        }
    }
}

impl ReconnectPolicy {
    /// Returns capped exponential backoff delay in milliseconds for 1-based `attempt`.
    pub fn next_delay_ms(&self, attempt: u32) -> u64 {
        let exp = attempt.saturating_sub(1).min(16);
        let factor = (self.multiplier as u64).saturating_pow(exp);
        self.base_delay_ms.saturating_mul(factor).min(self.max_delay_ms)
    }
}

/// Decides which transport path to attempt next: P2P first, fallback to Relay if P2P fails.
pub fn select_transport_path(p2p_available: bool, relay_available: bool) -> Option<TransportPath> {
    if p2p_available {
        Some(TransportPath::P2p)
    } else if relay_available {
        Some(TransportPath::Relay)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backoff_caps_at_max_delay() {
        let policy = ReconnectPolicy::default();
        assert_eq!(policy.next_delay_ms(1), 1_000);
        assert_eq!(policy.next_delay_ms(2), 2_000);
        assert_eq!(policy.next_delay_ms(3), 4_000);
        assert_eq!(policy.next_delay_ms(10), 30_000);
    }

    #[test]
    fn prefers_p2p_and_falls_back_to_relay() {
        assert_eq!(select_transport_path(true, true), Some(TransportPath::P2p));
        assert_eq!(select_transport_path(false, true), Some(TransportPath::Relay));
        assert_eq!(select_transport_path(false, false), None);
    }
}
