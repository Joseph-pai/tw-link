import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PollingSignalingQueue } from "../services/control-plane/src/ws/polling-queue.ts";

describe("Netlify HTTP polling signaling queue", () => {
  it("enqueues and polls messages incrementally by cursor id per device", () => {
    const queue = new PollingSignalingQueue();

    const m1 = queue.enqueue({
      pairing_id: "pair-1",
      to_device_id: "host-1",
      from_device_id: "ctrl-1",
      event_type: "SIGNAL_OFFER",
      payload: { sdp: "offer-1" },
    });
    queue.enqueue({
      pairing_id: "pair-1",
      to_device_id: "ctrl-1",
      from_device_id: "host-1",
      event_type: "SIGNAL_ANSWER",
      payload: { sdp: "answer-1" },
    });
    const m3 = queue.enqueue({
      pairing_id: "pair-1",
      to_device_id: "host-1",
      from_device_id: "ctrl-1",
      event_type: "SIGNAL_ICE",
      payload: { candidate: "cand-1" },
    });

    const firstPoll = queue.poll("host-1", 0);
    assert.equal(firstPoll.length, 2);
    assert.equal(firstPoll[0]!.id, m1.id);
    assert.equal(firstPoll[1]!.id, m3.id);

    const secondPoll = queue.poll("host-1", m1.id);
    assert.equal(secondPoll.length, 1);
    assert.equal(secondPoll[0]!.event_type, "SIGNAL_ICE");

    const emptyPoll = queue.poll("host-1", m3.id);
    assert.equal(emptyPoll.length, 0);
  });
});
