export interface QueuedSignalingMessage {
  id: number;
  pairing_id: string;
  to_device_id: string;
  from_device_id: string | null;
  event_type: string;
  payload: Record<string, unknown>;
  created_at: string;
}

/**
 * In-memory polling queue mirroring `signaling_messages` PostgreSQL table
 * for local testing and single-instance fallback.
 */
export class PollingSignalingQueue {
  private readonly messages: QueuedSignalingMessage[] = [];
  private nextId = 1;

  enqueue(input: {
    pairing_id: string;
    to_device_id: string;
    from_device_id?: string | null;
    event_type: string;
    payload?: Record<string, unknown>;
  }): QueuedSignalingMessage {
    const msg: QueuedSignalingMessage = {
      id: this.nextId++,
      pairing_id: input.pairing_id,
      to_device_id: input.to_device_id,
      from_device_id: input.from_device_id ?? null,
      event_type: input.event_type,
      payload: input.payload ?? {},
      created_at: new Date().toISOString(),
    };
    this.messages.push(msg);
    return msg;
  }

  poll(toDeviceId: string, afterId = 0, limit = 50): QueuedSignalingMessage[] {
    return this.messages
      .filter((m) => m.to_device_id === toDeviceId && m.id > afterId)
      .slice(0, limit);
  }
}
