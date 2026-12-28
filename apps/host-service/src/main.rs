mod desktop;

fn main() {
    let state = desktop::DesktopHostState::idle();
    println!(
        "TaiwanLink Host Service (Phase 4 skeleton - being_controlled={})",
        state.being_controlled
    );
}
