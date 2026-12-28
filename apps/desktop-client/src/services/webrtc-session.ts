import { PollingSignalingClient } from "./polling-signaling.ts";

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface WebRtcBridgeOptions {
  signaling: PollingSignalingClient;
  pairingId: string;
  localDeviceId: string;
  peerDeviceId: string;
  iceServers: IceServerEntry[];
  onRemoteStream?: (stream: MediaStream) => void;
  onConnectionState?: (state: RTCPeerConnectionState) => void;
  onDataChannelMessage?: (data: string) => void;
}

export const DEFAULT_STUN_ICE_SERVERS: IceServerEntry[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

export type SignalingEventType = "SIGNAL_OFFER" | "SIGNAL_ANSWER" | "SIGNAL_ICE";

export function isWebRtcSignalEvent(type: string): type is SignalingEventType {
  return (
    type === "SIGNAL_OFFER" ||
    type === "SIGNAL_ANSWER" ||
    type === "SIGNAL_ICE"
  );
}

/**
 * Manages a real browser/WebView RTCPeerConnection using Netlify HTTP polling
 * for SDP/ICE exchange and free public STUN servers for direct P2P traversal.
 */
export class WebRtcPollingBridge {
  readonly pc: RTCPeerConnection;
  private readonly options: WebRtcBridgeOptions;
  private dataChannel: RTCDataChannel | null = null;
  private pollTimer: number | null = null;
  private closed = false;

  constructor(options: WebRtcBridgeOptions) {
    this.options = options;
    this.pc = new RTCPeerConnection({
      iceServers: (options.iceServers.length > 0
        ? options.iceServers
        : DEFAULT_STUN_ICE_SERVERS) as RTCIceServer[],
    });

    this.pc.onicecandidate = (event) => {
      if (!event.candidate || this.closed) return;
      void this.options.signaling.sendSignal({
        pairing_id: this.options.pairingId,
        to_device_id: this.options.peerDeviceId,
        from_device_id: this.options.localDeviceId,
        event_type: "SIGNAL_ICE",
        payload: { candidate: event.candidate.toJSON() },
      });
    };

    this.pc.ontrack = (event) => {
      const stream = event.streams[0];
      if (stream && this.options.onRemoteStream) {
        this.options.onRemoteStream(stream);
      }
    };

    this.pc.onconnectionstatechange = () => {
      this.options.onConnectionState?.(this.pc.connectionState);
    };

    this.pc.ondatachannel = (event) => {
      this.attachDataChannel(event.channel);
    };
  }

  private attachDataChannel(channel: RTCDataChannel) {
    this.dataChannel = channel;
    channel.onmessage = (event) => {
      if (typeof event.data === "string") {
        this.options.onDataChannelMessage?.(event.data);
      }
    };
  }

  sendControlMessage(payload: Record<string, unknown>): boolean {
    if (!this.dataChannel || this.dataChannel.readyState !== "open") {
      return false;
    }
    this.dataChannel.send(JSON.stringify(payload));
    return true;
  }

  addLocalMediaStream(stream: MediaStream) {
    for (const track of stream.getTracks()) {
      this.pc.addTrack(track, stream);
    }
  }

  async createAndSendOffer(): Promise<void> {
    const channel = this.pc.createDataChannel("twlink-control", {
      ordered: true,
    });
    this.attachDataChannel(channel);

    const offer = await this.pc.createOffer({
      offerToReceiveVideo: true,
      offerToReceiveAudio: false,
    });
    await this.pc.setLocalDescription(offer);

    await this.options.signaling.sendSignal({
      pairing_id: this.options.pairingId,
      to_device_id: this.options.peerDeviceId,
      from_device_id: this.options.localDeviceId,
      event_type: "SIGNAL_OFFER",
      payload: { sdp: offer },
    });
  }

  async handleIncomingSignal(
    eventType: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    if (this.closed || !isWebRtcSignalEvent(eventType)) return;

    if (eventType === "SIGNAL_OFFER" && payload.sdp) {
      await this.pc.setRemoteDescription(
        new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
      );
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      await this.options.signaling.sendSignal({
        pairing_id: this.options.pairingId,
        to_device_id: this.options.peerDeviceId,
        from_device_id: this.options.localDeviceId,
        event_type: "SIGNAL_ANSWER",
        payload: { sdp: answer },
      });
    } else if (eventType === "SIGNAL_ANSWER" && payload.sdp) {
      await this.pc.setRemoteDescription(
        new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
      );
    } else if (eventType === "SIGNAL_ICE" && payload.candidate) {
      await this.pc.addIceCandidate(
        new RTCIceCandidate(payload.candidate as RTCIceCandidateInit)
      );
    }
  }

  startPolling() {
    if (this.pollTimer !== null) return;
    const poll = async () => {
      if (this.closed) return;
      try {
        const messages = await this.options.signaling.pollOnce(
          this.options.localDeviceId
        );
        for (const msg of messages) {
          if (msg.pairing_id !== this.options.pairingId) continue;
          await this.handleIncomingSignal(msg.event_type, msg.payload);
        }
      } catch {
        // Keep polling on transient network errors.
      }
    };
    void poll();
    this.pollTimer = window.setInterval(
      () => void poll(),
      this.options.signaling.pollIntervalMs
    );
  }

  close() {
    this.closed = true;
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.dataChannel?.close();
    this.dataChannel = null;
    this.pc.close();
  }
}
