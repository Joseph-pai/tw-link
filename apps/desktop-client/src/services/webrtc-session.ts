import { connLogger } from "./connection-logger.ts";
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
  lastError: string | null;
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
    lastError: null,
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
  onSignalError?: (message: string) => void;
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
  referenceNowMs: number,
  maxAgeMs = 120_000
): boolean {
  const ts = Date.parse(createdAtIso);
  if (!Number.isFinite(ts)) return true;
  return ts >= referenceNowMs - maxAgeMs;
}

function summarizeIceServers(servers: IceServerEntry[]): string {
  let stun = 0;
  let turn = 0;
  for (const s of servers) {
    const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
    for (const u of urls) {
      if (/^turns?:/i.test(u)) turn += 1;
      else if (/^stun:/i.test(u)) stun += 1;
    }
  }
  return `stun=${stun}, turn=${turn}`;
}

/**
 * Manages a real browser/WebView RTCPeerConnection using Netlify HTTP polling
 * for SDP/ICE exchange, TURN relay fallback, ICE candidate queuing, server-clock
 * freshness checks (clock-skew proof), serialized polling, and detailed logging.
 */
export class WebRtcPollingBridge {
  pc: RTCPeerConnection;
  private readonly options: WebRtcBridgeOptions;
  private readonly bridgeStartedLocalMs = Date.now();
  private serverBaselineMs: number | null = null;
  private dataChannel: RTCDataChannel | null = null;
  private localStream: MediaStream | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private processedSignalIds = new Set<number>();
  private activeOfferId: string | null = null;
  private pollTimer: number | null = null;
  private pollTimeoutTimer: number | null = null;
  private inFlightPoll = false;
  private closed = false;
  private remoteStreamFallback: MediaStream | null = null;
  private diag: WebRtcDiagnostics = createEmptyWebRtcDiagnostics();
  private stopPollingOnConnected = true;

  constructor(options: WebRtcBridgeOptions) {
    this.options = options;
    const servers =
      options.iceServers.length > 0 ? options.iceServers : DEFAULT_STUN_ICE_SERVERS;
    connLogger.info(
      "WEBRTC",
      `建立 WebRtcPollingBridge (policy=${options.iceTransportPolicy ?? "all"}, ${summarizeIceServers(servers)})`,
      {
        pairingId: options.pairingId,
        local: options.localDeviceId.slice(0, 8),
        peer: options.peerDeviceId.slice(0, 8),
      }
    );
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

  private recordError(stage: "SIGNAL" | "WEBRTC" | "DATACHANNEL", message: string, err?: unknown) {
    const text = err instanceof Error ? `${message}: ${err.message}` : message;
    this.diag.lastError = text;
    connLogger.error(stage, message, err);
    this.emitDiagnostics();
    this.options.onSignalError?.(text);
  }

  private async sendSignalWithRetry(
    params: {
      pairing_id: string;
      to_device_id: string;
      from_device_id: string;
      event_type: SignalingEventType;
      payload: Record<string, unknown>;
    },
    retries = 1
  ): Promise<void> {
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (this.closed) return;
      try {
        await this.options.signaling.sendSignal(params);
        if (params.event_type !== "SIGNAL_ICE") {
          connLogger.info("SIGNAL", `已送出 ${params.event_type}`, {
            attempt: attempt + 1,
            to: params.to_device_id.slice(0, 8),
          });
        }
        return;
      } catch (err) {
        if (attempt < retries) {
          connLogger.warn("SIGNAL", `送出 ${params.event_type} 失敗，重試中`, err);
          await new Promise((r) => globalThis.setTimeout(r, 800));
        } else {
          this.recordError("SIGNAL", `送出 ${params.event_type} 失敗`, err);
          throw err;
        }
      }
    }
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
      connLogger.info(
        "WEBRTC",
        `產生本機 ICE 候選: type=${type ?? "unknown"}, proto=${event.candidate.protocol ?? "?"}`
      );
      this.emitDiagnostics();
      void this.sendSignalWithRetry(
        {
          pairing_id: this.options.pairingId,
          to_device_id: this.options.peerDeviceId,
          from_device_id: this.options.localDeviceId,
          event_type: "SIGNAL_ICE",
          payload: {
            candidate: event.candidate.toJSON(),
            ...(this.activeOfferId ? { offer_id: this.activeOfferId } : {}),
          },
        },
        0
      ).catch(() => {});
    };

    pc.onicegatheringstatechange = () => {
      if (this.closed || this.pc !== pc) return;
      connLogger.info("WEBRTC", `iceGatheringState → ${pc.iceGatheringState}`);
      this.emitDiagnostics();
    };

    pc.oniceconnectionstatechange = () => {
      if (this.closed || this.pc !== pc) return;
      connLogger.info("WEBRTC", `iceConnectionState → ${pc.iceConnectionState}`);
      this.emitDiagnostics();
      if (pc.iceConnectionState === "failed") {
        this.recordError("WEBRTC", "ICE 連線失敗 (iceConnectionState=failed)");
      }
    };

    pc.onsignalingstatechange = () => {
      if (this.closed || this.pc !== pc) return;
      connLogger.info("WEBRTC", `signalingState → ${pc.signalingState}`);
      this.emitDiagnostics();
    };

    pc.ontrack = (event) => {
      if (this.closed || this.pc !== pc || !this.options.onRemoteStream) return;
      connLogger.info("WEBRTC", `收到遠端媒體軌道: kind=${event.track.kind}`);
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
      connLogger.info("WEBRTC", `connectionState → ${pc.connectionState}`);
      this.emitDiagnostics();
      this.options.onConnectionState?.(pc.connectionState);
      if (
        this.stopPollingOnConnected &&
        pc.connectionState === "connected" &&
        this.dataChannel?.readyState === "open"
      ) {
        this.stopPolling("WebRTC 與 DataChannel 已連通，停止信令輪詢以節省額度");
      }
    };

    pc.ondatachannel = (event) => {
      if (this.closed || this.pc !== pc) return;
      connLogger.info("DATACHANNEL", `收到遠端 DataChannel: ${event.channel.label}`);
      this.attachDataChannel(event.channel);
    };

    return pc;
  }

  private resetPeerConnectionForNewOffer(includeVideo = true) {
    connLogger.warn(
      "WEBRTC",
      `重置 RTCPeerConnection 以處理新的 Offer (includeVideo=${includeVideo}, hasLocalStream=${Boolean(this.localStream)})`
    );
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
    if (queued.length > 0) {
      connLogger.info("WEBRTC", `套用暫存的遠端 ICE 候選數量: ${queued.length}`);
    }
    for (const cand of queued) {
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch (err) {
        connLogger.warn("WEBRTC", "套用暫存 ICE 候選失敗", err);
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
      connLogger.info("DATACHANNEL", `DataChannel 已開啟 (${channel.label})`);
      this.options.onDataChannelState?.(channel.readyState);
      if (this.stopPollingOnConnected && this.pc.connectionState === "connected") {
        this.stopPolling("WebRTC 與 DataChannel 已連通，停止信令輪詢以節省額度");
      }
    };
    channel.onclose = () => {
      if (this.closed || this.dataChannel !== channel) return;
      connLogger.warn("DATACHANNEL", `DataChannel 已關閉 (${channel.label})`);
      this.options.onDataChannelState?.(channel.readyState);
    };
    channel.onerror = (event) => {
      if (this.closed || this.dataChannel !== channel) return;
      const errObj = (event as unknown as { error?: { message?: string; errorDetail?: string } })?.error;
      const detail =
        errObj?.message || errObj?.errorDetail || String(event);
      this.recordError("DATACHANNEL", "DataChannel 發生錯誤", detail);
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

  getDataChannelBufferedAmount(): number {
    return this.dataChannel?.bufferedAmount ?? 0;
  }

  sendControlMessage(payload: Record<string, unknown>): boolean {
    if (!this.dataChannel || this.dataChannel.readyState !== "open") {
      return false;
    }
    try {
      this.dataChannel.send(JSON.stringify(payload));
      return true;
    } catch (err) {
      connLogger.warn("DATACHANNEL", "DataChannel send 失敗", err);
      return false;
    }
  }

  addLocalMediaStream(stream: MediaStream) {
    this.localStream = stream;
    for (const track of stream.getTracks()) {
      this.pc.addTrack(track, stream);
    }
    connLogger.info("WEBRTC", `已掛載本機視訊串流: tracks=${stream.getTracks().length}`);
  }

  async createAndSendOffer(offerOpts?: {
    dataChannelOnly?: boolean;
  }): Promise<void> {
    const channel = this.pc.createDataChannel("twlink-control", {
      ordered: true,
    });
    this.attachDataChannel(channel);

    const dataChannelOnly = offerOpts?.dataChannelOnly === true;
    const offerId = `of-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.activeOfferId = offerId;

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
    connLogger.info(
      "SIGNAL",
      `準備送出 SIGNAL_OFFER (offerId=${offerId}, dataChannelOnly=${dataChannelOnly}, hasVideo=${offer.sdp?.includes("m=video") ?? false})`
    );

    await this.sendSignalWithRetry(
      {
        pairing_id: this.options.pairingId,
        to_device_id: this.options.peerDeviceId,
        from_device_id: this.options.localDeviceId,
        event_type: "SIGNAL_OFFER",
        payload: { sdp: offer, offer_id: offerId },
      },
      1
    );
    this.diag.offerSent = true;
    this.emitDiagnostics();
  }

  async handleIncomingSignal(
    eventType: string,
    payload: Record<string, unknown>,
    signalId?: number
  ): Promise<void> {
    if (this.closed || !isWebRtcSignalEvent(eventType)) return;

    if (eventType === "SIGNAL_OFFER" && payload.sdp) {
      const includeVideo = offerHasVideo(payload.sdp);
      const offerId =
        typeof payload.offer_id === "string" ? payload.offer_id : null;
      this.activeOfferId = offerId;
      connLogger.info(
        "SIGNAL",
        `收到 SIGNAL_OFFER (id=${signalId ?? "?"}, offerId=${offerId ?? "none"}, hasVideo=${includeVideo}, currentState=${this.pc.signalingState})`
      );
      if (
        this.pc.signalingState !== "stable" ||
        this.pc.remoteDescription !== null ||
        this.pc.connectionState === "failed" ||
        this.pc.connectionState === "disconnected" ||
        (!includeVideo && this.pc.getSenders().some((s) => s.track?.kind === "video"))
      ) {
        this.resetPeerConnectionForNewOffer(includeVideo);
      } else if (!includeVideo) {
        // Ensure no stale video sender remains when answering a DataChannel-only GATEWAY offer.
        for (const sender of this.pc.getSenders()) {
          if (sender.track?.kind === "video") {
            this.pc.removeTrack(sender);
          }
        }
      }
      await this.pc.setRemoteDescription(
        new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
      );
      await this.flushPendingCandidates();
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      await this.sendSignalWithRetry(
        {
          pairing_id: this.options.pairingId,
          to_device_id: this.options.peerDeviceId,
          from_device_id: this.options.localDeviceId,
          event_type: "SIGNAL_ANSWER",
          payload: {
            sdp: answer,
            ...(offerId ? { offer_id: offerId } : {}),
          },
        },
        1
      );
      this.diag.answerSent = true;
      this.emitDiagnostics();
    } else if (eventType === "SIGNAL_ANSWER" && payload.sdp) {
      const answerOfferId =
        typeof payload.offer_id === "string" ? payload.offer_id : null;
      if (this.activeOfferId && answerOfferId !== this.activeOfferId) {
        connLogger.warn(
          "SIGNAL",
          `忽略舊的 SIGNAL_ANSWER (id=${signalId ?? "?"}, answerOfferId=${answerOfferId ?? "none"}, activeOfferId=${this.activeOfferId})`
        );
        return;
      }
      connLogger.info(
        "SIGNAL",
        `收到 SIGNAL_ANSWER (id=${signalId ?? "?"}, offerId=${answerOfferId ?? "none"}, currentState=${this.pc.signalingState})`
      );
      if (this.pc.signalingState !== "have-local-offer") {
        connLogger.warn(
          "SIGNAL",
          `忽略 SIGNAL_ANSWER，因為目前 signalingState=${this.pc.signalingState}`
        );
        return;
      }
      await this.pc.setRemoteDescription(
        new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
      );
      await this.flushPendingCandidates();
      this.diag.answerReceived = true;
      this.emitDiagnostics();
    } else if (eventType === "SIGNAL_ICE" && payload.candidate) {
      const iceOfferId =
        typeof payload.offer_id === "string" ? payload.offer_id : null;
      if (this.activeOfferId && iceOfferId && iceOfferId !== this.activeOfferId) {
        return;
      }
      this.diag.remoteCandidates += 1;
      this.emitDiagnostics();
      const cand = payload.candidate as RTCIceCandidateInit;
      if (!this.pc.remoteDescription) {
        this.pendingCandidates.push(cand);
        return;
      }
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch (err) {
        connLogger.warn("WEBRTC", `套用遠端 ICE 候選失敗 (id=${signalId ?? "?"})`, err);
      }
    }
  }

  stopPolling(reason?: string) {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
      if (reason) {
        connLogger.info("SIGNAL", reason);
      }
    }
    if (this.pollTimeoutTimer !== null) {
      window.clearTimeout(this.pollTimeoutTimer);
      this.pollTimeoutTimer = null;
    }
  }

  startPolling(options?: {
    skipExisting?: boolean;
    stopOnConnected?: boolean;
    maxDurationMs?: number;
  }) {
    if (this.pollTimer !== null) return;
    const maxAgeMs = this.options.staleSignalWindowMs ?? 120_000;
    let skipFirstBatch = options?.skipExisting === true;
    this.stopPollingOnConnected = options?.stopOnConnected !== false;
    const maxDurationMs = options?.maxDurationMs ?? 0;
    connLogger.info(
      "SIGNAL",
      `啟動信令輪詢 (interval=${this.options.signaling.pollIntervalMs}ms, maxAge=${maxAgeMs}ms, skipExisting=${skipFirstBatch}, stopOnConnected=${this.stopPollingOnConnected}${maxDurationMs > 0 ? `, maxDuration=${maxDurationMs}ms` : ""})`
    );

    const poll = async () => {
      if (this.closed || this.inFlightPoll) return;
      this.inFlightPoll = true;
      try {
        const messages = await this.options.signaling.pollOnce(
          this.options.localDeviceId,
          this.options.pairingId
        );
        // Anchor freshness reference to server clock once observed to avoid local clock skew drops.
        if (this.serverBaselineMs === null) {
          const serverNow = this.options.signaling.getServerNowMs();
          if (serverNow !== null) {
            this.serverBaselineMs = serverNow;
            const skewSec = Math.round((serverNow - Date.now()) / 1000);
            connLogger.info(
              "SIGNAL",
              `已對齊信令伺服器時間（本機時鐘偏差約 ${skewSec}s）`
            );
          }
        }
        const referenceNowMs = this.serverBaselineMs ?? this.bridgeStartedLocalMs;

        if (skipFirstBatch) {
          skipFirstBatch = false;
          for (const msg of messages) {
            this.processedSignalIds.add(msg.id);
          }
          if (messages.length > 0) {
            connLogger.info(
              "SIGNAL",
              `重啟橋接已跳過 ${messages.length} 筆舊信令，僅等待新 Offer`
            );
          }
          return;
        }

        let ignoredWrongPairing = 0;
        for (const msg of messages) {
          if (this.processedSignalIds.has(msg.id)) continue;
          this.processedSignalIds.add(msg.id);

          if (msg.pairing_id !== this.options.pairingId) {
            ignoredWrongPairing += 1;
            continue;
          }
          if (!isFreshSignalMessage(msg.created_at, referenceNowMs, maxAgeMs)) {
            connLogger.warn(
              "SIGNAL",
              `忽略過期信令 id=${msg.id} (${msg.event_type}, created_at=${msg.created_at})`
            );
            continue;
          }
          try {
            await this.handleIncomingSignal(msg.event_type, msg.payload, msg.id);
          } catch (err) {
            this.recordError(
              "WEBRTC",
              `處理信令 ${msg.event_type} (id=${msg.id}) 失敗`,
              err
            );
          }
        }
        if (ignoredWrongPairing > 0) {
          connLogger.warn(
            "SIGNAL",
            `已忽略 ${ignoredWrongPairing} 筆不同配對的殘留信令`
          );
        }
      } catch (err) {
        connLogger.warn("SIGNAL", "信令輪詢暫時失敗", err);
      } finally {
        this.inFlightPoll = false;
      }
    };

    void poll();
    this.pollTimer = window.setInterval(
      () => void poll(),
      this.options.signaling.pollIntervalMs
    );
    if (maxDurationMs > 0) {
      this.pollTimeoutTimer = window.setTimeout(() => {
        this.pollTimeoutTimer = null;
        if (this.pollTimer !== null) {
          this.stopPolling(`信令握手輪詢達上限 ${Math.round(maxDurationMs / 1000)} 秒，已自動停止`);
        }
      }, maxDurationMs);
    }
  }

  close() {
    if (!this.closed) {
      connLogger.info("WEBRTC", "關閉 WebRtcPollingBridge");
    }
    this.closed = true;
    this.stopPolling();
    this.pendingCandidates = [];
    this.dataChannel?.close();
    this.dataChannel = null;
    this.pc.close();
  }
}
