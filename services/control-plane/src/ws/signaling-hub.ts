import type { SignalingEvent } from "../../../../packages/protocol/src/index.ts";

export type SignalingListener = (event: SignalingEvent) => void;

export class SignalingHub {
  private readonly listeners = new Map<string, Set<SignalingListener>>();
  readonly eventHistory: Array<{ deviceId: string; event: SignalingEvent }> = [];

  subscribe(deviceId: string, listener: SignalingListener): () => void {
    let set = this.listeners.get(deviceId);
    if (!set) {
      set = new Set();
      this.listeners.set(deviceId, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) {
        this.listeners.delete(deviceId);
      }
    };
  }

  emitToDevice(deviceId: string, event: SignalingEvent): void {
    this.eventHistory.push({ deviceId, event });
    const set = this.listeners.get(deviceId);
    if (!set) return;
    for (const listener of set) {
      listener(event);
    }
  }

  emitToMany(deviceIds: readonly string[], event: SignalingEvent): void {
    for (const id of deviceIds) {
      this.emitToDevice(id, event);
    }
  }
}
