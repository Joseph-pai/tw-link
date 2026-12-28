//! Windows NAT, IP forwarding, Firewall backup/rollback, and DXGI helpers (Phase 5).
//!
//! Safety invariant: NO routing, NAT, or firewall mutation may run without
//! first capturing a `NetworkSnapshot` that can be rolled back on error or uninstall.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NetworkSnapshot {
    pub ip_forwarding_enabled: bool,
    pub nat_rule_name: Option<String>,
    pub firewall_rule_names: Vec<String>,
    pub captured_at_unix_secs: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NatApplyPlan {
    pub interface_alias: String,
    pub subnet_cidr: String,
    pub nat_rule_name: String,
    pub firewall_rule_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RollbackError {
    MissingSnapshot,
    ApplyFailed { reason: String, rolled_back: bool },
}

/// Captures the rollback record required before applying Windows gateway rules.
pub fn capture_snapshot(
    ip_forwarding_enabled: bool,
    nat_rule_name: Option<String>,
    firewall_rule_names: Vec<String>,
    captured_at_unix_secs: u64,
) -> NetworkSnapshot {
    NetworkSnapshot {
        ip_forwarding_enabled,
        nat_rule_name,
        firewall_rule_names,
        captured_at_unix_secs,
    }
}

/// Returns the deterministic list of cleanup actions required to restore a host
/// back to its pre-install network configuration.
pub fn build_rollback_actions(snapshot: &NetworkSnapshot, created_rule: &str) -> Vec<String> {
    let mut actions = Vec::new();
    actions.push(format!("REMOVE_FIREWALL_RULE:{}", created_rule));
    if snapshot.nat_rule_name.is_none() {
        actions.push("REMOVE_CREATED_NAT_RULE".to_string());
    }
    if !snapshot.ip_forwarding_enabled {
        actions.push("DISABLE_IP_FORWARDING".to_string());
    }
    actions
}

/// Validates a Windows NAT plan before execution.
pub fn validate_nat_plan(plan: &NatApplyPlan) -> Result<(), String> {
    if plan.interface_alias.trim().is_empty() {
        return Err("interface_alias must not be empty".to_string());
    }
    if !plan.subnet_cidr.contains('/') {
        return Err("subnet_cidr must be valid CIDR notation".to_string());
    }
    if plan.nat_rule_name.trim().is_empty() || plan.firewall_rule_name.trim().is_empty() {
        return Err("nat_rule_name and firewall_rule_name must not be empty".to_string());
    }
    Ok(())
}
