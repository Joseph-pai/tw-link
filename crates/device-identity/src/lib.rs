//! Device identity and OS secure storage abstraction (Windows DPAPI / macOS Keychain).
//! Private keys must never be serialized to logs or uploaded to the control plane.

use std::fmt;

#[derive(Clone)]
pub struct PrivateKeyBytes(Vec<u8>);

impl PrivateKeyBytes {
    pub fn new(bytes: Vec<u8>) -> Self {
        Self(bytes)
    }

    pub fn expose_for_signing(&self) -> &[u8] {
        &self.0
    }
}

impl fmt::Debug for PrivateKeyBytes {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("PrivateKeyBytes([REDACTED])")
    }
}

#[derive(Debug, Clone)]
pub struct DeviceIdentityRecord {
    pub device_id: String,
    pub device_name: String,
    pub role: String,
    pub public_key: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StorageError {
    NotFound,
    AccessDenied(String),
    BackendUnavailable(String),
}

/// Platform backends implement this trait using Windows DPAPI or macOS Keychain.
pub trait SecureSecretStore: Send + Sync {
    fn store_private_key(&self, key_id: &str, secret: &PrivateKeyBytes) -> Result<(), StorageError>;
    fn load_private_key(&self, key_id: &str) -> Result<PrivateKeyBytes, StorageError>;
    fn delete_private_key(&self, key_id: &str) -> Result<(), StorageError>;
}
