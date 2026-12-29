import { PollingSignalingClient } from "./polling-signaling.ts";

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface WebRtcDiagnostics {
  signalingState: string;
  connectionState: string;
  iceGatheringState: string;
  iceConnectionState: string;
  offerSent: boolean;
  answerSent: boolean;
  answerReceived: boolean;
  localCandidates: { host: number; srflx: number; relay: number };
  remoteCandidates: number;
}

export function createEmptyWebRtcDiagnostics(): WebRtcDiagnostics {
  return {
    signalingState: "stable",
    connectionState: "new",
    iceGatheringState: "new",
    iceConnectionState: "new",
    offerSent: false,
    answerSent: false,
    answerReceived: false,
    localCandidates: { host: 0, srflx: 0, relay: 0 },
    remoteCandidates: 0,
  };
}

export function offerHasVideo(sdpPayload: unknown): boolean {
  if (!sdpPayload || typeof sdpPayload !== "object") return false;
  const sdp = (sdpPayload as { sdp?: unknown }).sdp;
  return typeof sdp === "string" && sdp.includes("m=video");
}

export interface WebRtcBridgeOptions {
  signaling: PollingSignalingClient;
  pairingId: string;
  localDeviceId: string;
  peerDeviceId: string;
  iceServers: IceServerEntry[];
  /**
   * Ignore signaling messages older than this window (ms) relative to when
   * the bridge was created, preventing stale offers/ICE from corrupting reconnects.
   */
  staleSignalWindowMs?: number;
  /**
   * Set to "relay" to force TURN relay only; default "all" races direct P2P
   * and TURN relay simultaneously.
   */
  iceTransportPolicy?: RTCIceTransportPolicy;
  onRemoteStream?: (stream: MediaStream) => void;
  onConnectionState?: (state: RTCPeerConnectionState) => void;
  onDataChannelState?: (state: RTCDataChannelState) => void;
  onDataChannelMessage?: (data: string) => void;
  onDiagnostics?: (diag: WebRtcDiagnostics) => void;
}

export const DEFAULT_STUN_ICE_SERVERS: IceServerEntry[] = [
  { urls: "stun:stun.relay.metered.ca:80" },
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.qq.com:3478" },
];

export type SignalingEventType = "SIGNAL_OFFER" | "SIGNAL_ANSWER" | "SIGNAL_ICE";

export function isWebRtcSignalEvent(type: string): type is SignalingEventType {
  return (
    type === "SIGNAL_OFFER" ||
    type === "SIGNAL_ANSWER" ||
    type === "SIGNAL_ICE"
  );
}

export function isFreshSignalMessage(
  createdAtIso: string,
  bridgeStartedAtMs: number,
  maxAgeMs = 30_000
): boolean {
  const ts = Date.parse(createdAtIso);
  if (!Number.isFinite(ts)) return true;
  return ts >= bridgeStartedAtMs - maxAgeMs;
}

/**
 * Manages a real browser/WebView RTCPeerConnection using Netlify HTTP polling
 * for SDP/ICE exchange, TURN relay fallback, ICE candidate queuing, and
 * clean renegotiation when the peer reconnects.
 */
export class WebRtcPollingBridge {
  pc: RTCPeerConnection;
  private readonly options: WebRtcBridgeOptions;
  private readonly startedAtMs = Date.now();
  private dataChannel: RTCDataChannel | null = null;
  private localStream: MediaStream | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private pollTimer: number | null = null;
  private closed = false;
  private remoteStreamFallback: MediaStream | null = null;
  private diag: WebRtcDiagnostics = createEmptyWebRtcDiagnostics();

  constructor(options: WebRtcBridgeOptions) {
    this.options = options;
    this.pc = this.createPeerConnection();
  }

  private emitDiagnostics() {
    if (this.closed) return;
    this.diag = {
      ...this.diag,
      signalingState: this.pc.signalingState,
      connectionState: this.pc.connectionState,
      iceGatheringState: this.pc.iceGatheringState,
      iceConnectionState: this.pc.iceConnectionState,
      localCandidates: { ...this.diag.localCandidates },
    };
    this.options.onDiagnostics?.(this.diag);
  }

  private createPeerConnection(): RTCPeerConnection {
    const pc = new RTCPeerConnection({
      iceServers: (this.options.iceServers.length > 0
        ? this.options.iceServers
        : DEFAULT_STUN_ICE_SERVERS) as RTCIceServer[],
      iceTransportPolicy: this.options.iceTransportPolicy ?? "all",
    });

    pc.onicecandidate = (event) => {
      if (!event.candidate || this.closed || this.pc !== pc) return;
      const type = event.candidate.type;
      if (type === "host") this.diag.localCandidates.host += 1;
      else if (type === "srflx") this.diag.localCandidates.srflx += 1;
      else if (type === "relay") this.diag.localCandidates.relay += 1;
      this.emitDiagnostics();
      void this.options.signaling.sendSignal({
        pairing_id: this.options.pairingId,
        to_device_id: this.options.peerDeviceId,
        from_device_id: this.options.localDeviceId,
        event_type: "SIGNAL_ICE",
        payload: { candidate: event.candidate.toJSON() },
      });
    };

    pc.onicegatheringstatechange = () => {
      if (this.closed || this.pc !== pc) return;
      this.emitDiagnostics();
    };

    pc.oniceconnectionstatechange = () => {
      if (this.closed || this.pc !== pc) return;
      this.emitDiagnostics();
    };

    pc.onsignalingstatechange = () => {
      if (this.closed || this.pc !== pc) return;
      this.emitDiagnostics();
    };

    pc.ontrack = (event) => {
      if (this.closed || this.pc !== pc || !this.options.onRemoteStream) return;
      // WKWebView/Safari may omit event.streams[0]; build a MediaStream fallback from track.
      if (event.streams && event.streams[0]) {
        this.options.onRemoteStream(event.streams[0]);
      } else if (event.track) {
        if (!this.remoteStreamFallback) {
          this.remoteStreamFallback = new MediaStream();
        }
        this.remoteStreamFallback.addTrack(event.track);
        this.options.onRemoteStream(this.remoteStreamFallback);
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.closed || this.pc !== pc) return;
      this.emitDiagnostics();
      this.options.onConnectionState?.(pc.connectionState);
    };

    pc.ondatachannel = (event) => {
      if (this.closed || this.pc !== pc) return;
      this.attachDataChannel(event.channel);
    };

    return pc;
  }

  private resetPeerConnectionForNewOffer(includeVideo = true) {
    this.pendingCandidates = [];
    this.remoteStreamFallback = null;
    this.dataChannel?.close();
    this.dataChannel = null;
    this.pc.close();
    this.pc = this.createPeerConnection();
    if (includeVideo && this.localStream) {
      for (const track of this.localStream.getTracks()) {
        this.pc.addTrack(track, this.localStream);
      }
    }
  }

  private async flushPendingCandidates() {
    const queued = this.pendingCandidates;
    this.pendingCandidates = [];
    for (const cand of queued) {
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // Ignore incompatible stale candidates.
      }
    }
  }

  private attachDataChannel(channel: RTCDataChannel) {
    this.dataChannel = channel;
    if (!this.closed) {
      this.options.onDataChannelState?.(channel.readyState);
    }
    channel.onopen = () => {
      if (this.closed || this.dataChannel !== channel) return;
      this.options.onDataChannelState?.(channel.readyState);
    };
    channel.onclose = () => {
      if (this.closed || this.dataChannel !== channel) return;
      this.options.onDataChannelState?.(channel.readyState);
    };
    channel.onmessage = (event) => {
      if (this.closed || this.dataChannel !== channel) return;
      if (typeof event.data === "string") {
        this.options.onDataChannelMessage?.(event.data);
      }
    };
  }

  isDataChannelOpen(): boolean {
    return this.dataChannel?.readyState === "open";
  }

  sendControlMessage(payload: Record<string, unknown>): boolean {
    if (!this.dataChannel || this.dataChannel.readyState !== "open") {
      return false;
    }
    this.dataChannel.send(JSON.stringify(payload));
    return true;
  }

  addLocalMediaStream(stream: MediaStream) {
    this.localStream = stream;
    for (const track of stream.getTracks()) {
      this.pc.addTrack(track, stream);
    }
  }

  async createAndSendOffer(offerOpts?: {
    dataChannelOnly?: boolean;
  }): Promise<void> {
    const channel = this.pc.createDataChannel("twlink-control", {
      ordered: true,
    });
    this.attachDataChannel(channel);

    const dataChannelOnly = offerOpts?.dataChannelOnly === true;

    // Explicit recvonly video transceiver improves WKWebView/Safari track negotiation
    // for remote desktop mode; omit for DataChannel-only egress proxy mode.
    if (
      !dataChannelOnly &&
      this.pc.getTransceivers().every((tr) => tr.receiver.track.kind !== "video")
    ) {
      this.pc.addTransceiver("video", { direction: "recvonly" });
    }

    const offer = await this.pc.createOffer({
      offerToReceiveVideo: !dataChannelOnly,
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
    this.diag.offerSent = true;
    this.emitDiagnostics();
  }

  async handleIncomingSignal(
    eventType: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    if (this.closed || !isWebRtcSignalEvent(eventType)) return;

    if (eventType === "SIGNAL_OFFER" && payload.sdp) {
      const includeVideo = offerHasVideo(payload.sdp);
      // Allow seamless reconnect when the controller sends a fresh offer to a busy/failed host PC.
      if (
        this.pc.signalingState !== "stable" ||
        this.pc.remoteDescription !== null ||
        this.pc.connectionState === "failed" ||
        this.pc.connectionState === "disconnected" ||
        (!includeVideo && this.pc.getSenders().some((s) => s.track?.kind === "video"))
      ) {
        this.resetPeerConnectionForNewOffer(includeVideo);
      }
      await this.pc.setRemoteDescription(
        new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
      );
      await this.flushPendingCandidates();
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      await this.options.signaling.sendSignal({
        pairing_id: this.options.pairingId,
        to_device_id: this.options.peerDeviceId,
        from_device_id: this.options.localDeviceId,
        event_type: "SIGNAL_ANSWER",
        payload: { sdp: answer },
      });
      this.diag.answerSent = true;
      this.emitDiagnostics();
    } else if (eventType === "SIGNAL_ANSWER" && payload.sdp) {
      if (this.pc.signalingState !== "have-local-offer") return;
      await this.pc.setRemoteDescription(
        new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
      );
      await this.flushPendingCandidates();
      this.diag.answerReceived = true;
      this.emitDiagnostics();
    } else if (eventType === "SIGNAL_ICE" && payload.candidate) {
      this.diag.remoteCandidates += 1;
      this.emitDiagnostics();
      const cand = payload.candidate as RTCIceCandidateInit;
      if (!this.pc.remoteDescription) {
        this.pendingCandidates.push(cand);
        return;
      }
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // Ignore stale ICE candidates from previous session attempts.
      }
    }
  }

  startPolling() {
    if (this.pollTimer !== null) return;
    const maxAgeMs = this.options.staleSignalWindowMs ?? 30_000;
    const poll = async () => {
      if (this.closed) return;
      try {
        const messages = await this.options.signaling.pollOnce(
          this.options.localDeviceId
        );
        for (const msg of messages) {
          if (msg.pairing_id !== this.options.pairingId) continue;
          if (!isFreshSignalMessage(msg.created_at, this.startedAtMs, maxAgeMs)) {
            continue;
          }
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
    this.pendingCandidates = [];
    this.dataChannel?.close();
    this.dataChannel = null;
    this.pc.close();
  }
}
