mod desktop;
mod gateway;

fn main() {
    let desktop_state = desktop::DesktopHostState::idle();
    let gw_health = gateway::GatewayHostHealth::initial();
    println!(
        "TaiwanLink Host Service (Phase 5 skeleton - being_controlled={}, gateway_safe={})",
        desktop_state.being_controlled,
        gw_health.is_safe_to_enable()
    );
}
