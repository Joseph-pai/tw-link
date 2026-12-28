//! WireGuard peer configuration builder and redaction guardrails.
//! Private keys must never appear in logs, Display, or Debug output.

use std::fmt;

#[derive(Clone)]
pub struct WgPrivateKey(String);

impl WgPrivateKey {
    pub fn new(base64_key: String) -> Self {
        Self(base64_key)
    }

    pub fn expose_for_tunnel_config(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for WgPrivateKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("WgPrivateKey([REDACTED])")
    }
}

#[derive(Debug, Clone)]
pub struct WgPeerConfig {
    pub public_key: String,
    pub endpoint: Option<String>,
    pub allowed_ips: Vec<String>,
    pub persistent_keepalive_secs: u16,
}

#[derive(Debug, Clone)]
pub struct WgInterfaceConfig {
    pub interface_name: String,
    pub address_cidr: String,
    pub mtu: u16,
    pub dns_servers: Vec<String>,
    pub private_key: WgPrivateKey,
    pub peer: WgPeerConfig,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WgConfigError {
    EmptyPublicKey,
    EmptyAllowedIps,
    InvalidMtu,
}

impl WgInterfaceConfig {
    pub fn validate(&self) -> Result<(), WgConfigError> {
        if self.peer.public_key.trim().is_empty() {
            return Err(WgConfigError::EmptyPublicKey);
        }
        if self.peer.allowed_ips.is_empty() {
            return Err(WgConfigError::EmptyAllowedIps);
        }
        if self.mtu < 576 || self.mtu > 1500 {
            return Err(WgConfigError::InvalidMtu);
        }
        Ok(())
    }

    /// Renders a safe summary string without exposing the private key.
    pub fn redacted_summary(&self) -> String {
        format!(
            "iface={} addr={} mtu={} peer_pub={} allowed_ips={} endpoint={:?}",
            self.interface_name,
            self.address_cidr,
            self.mtu,
            self.peer.public_key,
            self.peer.allowed_ips.join(","),
            self.peer.endpoint
        )
    }
}
