//! Taipei Windows WireGuard Gateway host state and health summary (Phase 5).

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GatewayHostHealth {
    pub ip_forwarding_ready: bool,
    pub nat_ready: bool,
    pub firewall_rule_ready: bool,
    pub snapshot_backed_up: bool,
}

impl GatewayHostHealth {
    pub fn initial() -> Self {
        Self {
            ip_forwarding_ready: false,
            nat_ready: false,
            firewall_rule_ready: false,
            snapshot_backed_up: false,
        }
    }

    /// Gateway may only be advertised as healthy when rollback snapshot exists.
    pub fn is_safe_to_enable(&self) -> bool {
        self.snapshot_backed_up
            && self.ip_forwarding_ready
            && self.nat_ready
            && self.firewall_rule_ready
    }
}
