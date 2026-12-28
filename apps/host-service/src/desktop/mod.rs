//! Taipei Windows Remote Desktop Host (WebRTC) skeleton and safety guardrails (Phase 4).
//!
//! Real DXGI Desktop Duplication, hardware H.264 encoding, and Win32 SendInput
//! integration must be compiled and verified on a Windows host / CI runner.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VideoPreset {
    Smooth720p30,
    Crisp1080p30,
}

impl VideoPreset {
    pub fn dimensions(self) -> (u32, u32, u32) {
        match self {
            VideoPreset::Smooth720p30 => (1280, 720, 30),
            VideoPreset::Crisp1080p30 => (1920, 1080, 30),
        }
    }

    pub fn preferred_codec(self) -> &'static str {
        "H264"
    }

    pub fn fallback_codec(self) -> &'static str {
        "VP8"
    }
}

#[derive(Debug, Clone, Copy)]
pub struct ScreenGeometry {
    pub physical_width: u32,
    pub physical_height: u32,
    /// e.g. 1.0 (100%), 1.25 (125%), 1.5 (150%), 2.0 (200%)
    pub dpi_scale: f64,
}

/// Maps normalized pointer coordinates [0.0, 1.0] to physical desktop pixels,
/// clamped safely to display bounds.
pub fn map_pointer_to_physical(
    norm_x: f64,
    norm_y: f64,
    geometry: ScreenGeometry,
) -> (u32, u32) {
    let cx = norm_x.clamp(0.0, 1.0);
    let cy = norm_y.clamp(0.0, 1.0);
    let max_x = geometry.physical_width.saturating_sub(1) as f64;
    let max_y = geometry.physical_height.saturating_sub(1) as f64;
    ((cx * max_x).round() as u32, (cy * max_y).round() as u32)
}

#[derive(Debug, Clone)]
pub struct DesktopCapabilityPolicy {
    pub clipboard_enabled: bool,
    pub file_transfer_enabled: bool,
}

impl Default for DesktopCapabilityPolicy {
    /// Clipboard sync and file transfer MUST default to false per security spec.
    fn default() -> Self {
        Self {
            clipboard_enabled: false,
            file_transfer_enabled: false,
        }
    }
}

#[derive(Debug, Clone)]
pub struct DesktopHostState {
    pub active_session_id: Option<String>,
    pub controller_name: Option<String>,
    pub being_controlled: bool,
    pub preset: VideoPreset,
    pub policy: DesktopCapabilityPolicy,
}

impl DesktopHostState {
    pub fn idle() -> Self {
        Self {
            active_session_id: None,
            controller_name: None,
            being_controlled: false,
            preset: VideoPreset::Smooth720p30,
            policy: DesktopCapabilityPolicy::default(),
        }
    }

    pub fn start_controlled_session(&mut self, session_id: String, controller_name: String) {
        self.active_session_id = Some(session_id);
        self.controller_name = Some(controller_name);
        self.being_controlled = true;
    }

    /// One-click host abort immediately clears active control state.
    pub fn abort_immediately(&mut self) -> Option<String> {
        self.being_controlled = false;
        self.controller_name = None;
        self.active_session_id.take()
    }
}
