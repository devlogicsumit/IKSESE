/**
 * Hybrid Ultra-Low-Latency Networking Layer
 * Supports:
 *   1. Local LAN WebSocket (/ws) -> ~1-3ms on same Wi-Fi/hotspot (when not AP-isolated)
 *   2. WebRTC UDP DataChannel (ordered: false, maxRetransmits: 0) -> direct P2P across networks
 *   3. Public MQTT over WSS (EMQX & HiveMQ) -> cross-network discovery, WebRTC signaling & instant relay fallback
 */

const MQTT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const TOPIC_PREFIX = 'iks-robosoccer/v1';

function isPrivateLanHost(hostname) {
  if (!hostname) return false;
  if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
  if (/^192\.168\./.test(hostname) || /^10\./.test(hostname)) return true;
  const m = hostname.match(/^172\.(\d+)\./);
  if (m) {
    const n = Number(m[1]);
    return n >= 16 && n <= 31;
  }
  return false;
}

function openSingleMqtt(url, onConnect, onMessage, onError) {
  if (typeof window.mqtt === 'undefined') return null;
  try {
    const client = window.mqtt.connect(url, {
      connectTimeout: 6500,
      reconnectPeriod: 4000,
      clean: true,
      clientId: 'iks_' + Math.random().toString(36).slice(2, 10),
    });

    client.on('connect', () => onConnect?.(client));
    client.on('message', (topic, payload) => {
      try {
        onMessage?.(JSON.parse(payload.toString()), topic, client);
      } catch {}
    });
    client.on('error', (err) => onError?.(err, client));
    return client;
  } catch {
    return null;
  }
}

export class ScreenNetwork {
  constructor(code, callbacks = {}) {
    this.code = String(code).toUpperCase();
    this.cb = callbacks;
    this.ws = null;
    this.mqttClients = [];
    this.activeMqttClient = null;
    this.pc = null;
    this.dc = null;
    this.lastSeq = -1;
    this.connectedVia = null; // 'ws-lan' | 'webrtc' | 'ws-tunnel' | 'mqtt'
    this.peerConnected = false;
    this.closed = false;

    this._initLocalWs();
    this._initMqttAll();
  }

  get c2sTopic() {
    return `${TOPIC_PREFIX}/${this.code}/c2s`;
  }
  get s2cTopic() {
    return `${TOPIC_PREFIX}/${this.code}/s2c`;
  }

  _initLocalWs() {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${location.host}/ws`;
    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      ws.onopen = () => {
        ws.send(JSON.stringify({ t: 'register', code: this.code }));
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          this._handleInbound(msg, isPrivateLanHost(location.hostname) ? 'ws-lan' : 'ws-tunnel');
        } catch {}
      };
      ws.onclose = () => {
        if (!this.closed && this.ws === ws) {
          this.ws = null;
          setTimeout(() => !this.closed && this._initLocalWs(), 2500);
        }
      };
      ws.onerror = () => {};
    } catch {}
  }

  _initMqttAll() {
    if (typeof window.mqtt === 'undefined') {
      this.cb.onCloudStatus?.('offline');
      return;
    }

    let anyConnected = false;
    let failCount = 0;

    MQTT_BROKERS.forEach((url) => {
      const c = openSingleMqtt(
        url,
        (client) => {
          if (this.closed) {
            try { client.end(true); } catch {}
            return;
          }
          client.subscribe(this.c2sTopic, { qos: 0 });
          if (!this.activeMqttClient) this.activeMqttClient = client;
          if (!anyConnected) {
            anyConnected = true;
            this.cb.onCloudStatus?.('connected');
          }
        },
        (msg, _topic, client) => {
          this.activeMqttClient = client;
          this._handleInbound(msg, 'mqtt');
        },
        () => {
          failCount++;
          if (!anyConnected && failCount >= MQTT_BROKERS.length) {
            this.cb.onCloudStatus?.('unavailable');
          }
        }
      );
      if (c) this.mqttClients.push(c);
    });
  }

  _handleInbound(msg, source) {
    const t = msg.t;
    if (t === 'registered') {
      this.cb.onLocalReady?.(true);
      return;
    }

    if (t === 'peer_joined') {
      this._markPeerOnline(source);
      return;
    }

    if (t === 'peer_left') {
      if (!this.dc || this.dc.readyState !== 'open') {
        this.peerConnected = false;
        this.connectedVia = null;
        this.cb.onPeerLeft?.();
      }
      return;
    }

    if (t === 'hello') {
      this.lastSeq = -1;
      this._markPeerOnline(source);
      this._sendMqtt({ t: 'ack', code: this.code });
      return;
    }

    if (t === 'rtc-offer') {
      this._acceptWebRtcOffer(msg.sdp);
      return;
    }

    if (t === 'rtc-ice' && msg.candidate && this.pc) {
      this.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
      return;
    }

    if (t === 'ping') {
      const pong = { t: 'pong', ts: msg.ts, via: source };
      if (source === 'webrtc' && this.dc?.readyState === 'open') {
        this.dc.send(JSON.stringify(pong));
      } else if ((source === 'ws-lan' || source === 'ws-tunnel') && this.ws?.readyState === 1) {
        this.ws.send(JSON.stringify(pong));
      } else {
        this._sendMqtt(pong);
      }
      return;
    }

    if (t === 'c') {
      if (typeof msg.q === 'number') {
        if (msg.q <= this.lastSeq && this.lastSeq - msg.q < 500) return;
        this.lastSeq = msg.q;
      }
      if (!this.peerConnected || source === 'webrtc' || source === 'ws-lan') {
        this._markPeerOnline(source);
      }
      this.cb.onControl?.(msg, source);
    }
  }

  async _acceptWebRtcOffer(sdp) {
    try {
      this._closeRtc();
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      this.pc = pc;

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          this._sendMqtt({ t: 'rtc-ice', candidate: e.candidate });
        }
      };

      pc.ondatachannel = (ev) => {
        const dc = ev.channel;
        this.dc = dc;
        dc.onopen = () => {
          this._markPeerOnline('webrtc');
        };
        dc.onmessage = (m) => {
          try {
            const msg = JSON.parse(m.data);
            this._handleInbound(msg, 'webrtc');
          } catch {}
        };
        dc.onclose = () => {
          if (this.dc === dc) this.dc = null;
        };
      };

      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this._sendMqtt({ t: 'rtc-answer', sdp: pc.localDescription });
    } catch {}
  }

  _markPeerOnline(source) {
    const rank = { 'ws-lan': 4, webrtc: 3, 'ws-tunnel': 2, mqtt: 1 };
    const changed = !this.peerConnected || (rank[source] || 0) > (rank[this.connectedVia] || 0);
    this.peerConnected = true;
    if (!this.connectedVia || (rank[source] || 0) >= (rank[this.connectedVia] || 0)) {
      this.connectedVia = source;
    }
    if (changed) {
      this.cb.onPeerJoined?.(this.connectedVia);
    }
  }

  _sendMqtt(obj) {
    const payload = JSON.stringify(obj);
    if (this.activeMqttClient?.connected) {
      try {
        this.activeMqttClient.publish(this.s2cTopic, payload, { qos: 0 });
        return true;
      } catch {}
    }
    for (const c of this.mqttClients) {
      if (c.connected) {
        try {
          c.publish(this.s2cTopic, payload, { qos: 0 });
          return true;
        } catch {}
      }
    }
    return false;
  }

  sendState(stateObj) {
    const payload = JSON.stringify({ t: 's', ...stateObj });
    if (this.dc && this.dc.readyState === 'open') {
      try { this.dc.send(payload); return; } catch {}
    }
    if (this.ws && this.ws.readyState === 1) {
      try { this.ws.send(payload); return; } catch {}
    }
    this._sendMqtt({ t: 's', ...stateObj });
  }

  _closeRtc() {
    try { this.dc?.close(); } catch {}
    try { this.pc?.close(); } catch {}
    this.dc = null;
    this.pc = null;
  }

  destroy() {
    this.closed = true;
    this._closeRtc();
    try { this.ws?.close(); } catch {}
    this.mqttClients.forEach((c) => {
      try { c.end(true); } catch {}
    });
    this.mqttClients = [];
  }
}

export class ControllerNetwork {
  constructor(code, callbacks = {}) {
    this.code = String(code).toUpperCase();
    this.cb = callbacks;
    this.ws = null;
    this.wsJoined = false;
    this.mqttClient = null;
    this.mqttAcked = false;
    this.pc = null;
    this.dc = null;
    this.rtcStarted = false;
    this.seq = 0;
    this.closed = false;
    this.pingTimer = null;
    this.helloTimer = null;
    this.timeoutTimer = null;
    this.hasConnectedOnce = false;
  }

  get c2sTopic() {
    return `${TOPIC_PREFIX}/${this.code}/c2s`;
  }
  get s2cTopic() {
    return `${TOPIC_PREFIX}/${this.code}/s2c`;
  }

  connect() {
    this.cb.onStatus?.(`Looking up room ${this.code}...`);
    this._initLocalWs();
    this._initMqttWithFallback(0);

    this.timeoutTimer = setTimeout(() => {
      if (!this.hasConnectedOnce && !this.closed) {
        this.cb.onError?.(
          `No active Big Screen found for code ${this.code}. Keep the game open on the Big Screen and check the 5-digit code.`
        );
      }
    }, 12000);

    this.pingTimer = setInterval(() => {
      if (this.hasConnectedOnce) {
        this._sendRaw({ t: 'ping', ts: performance.now() });
      }
    }, 1500);
  }

  _initLocalWs() {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${location.host}/ws`;
    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      ws.onopen = () => {
        ws.send(JSON.stringify({ t: 'join', code: this.code }));
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.t === 'joined') {
            this.wsJoined = true;
            this._notifyConnected();
          } else if (msg.t === 'join_err') {
            this.wsJoined = false;
          } else if (msg.t === 'screen_left') {
            this.wsJoined = false;
            this.cb.onDisconnect?.('Big Screen closed');
          } else {
            this._handleInbound(msg);
          }
        } catch {}
      };
      ws.onclose = () => {
        this.wsJoined = false;
      };
      ws.onerror = () => {};
    } catch {}
  }

  _initMqttWithFallback(idx) {
    if (this.closed || typeof window.mqtt === 'undefined' || idx >= MQTT_BROKERS.length) return;
    const url = MQTT_BROKERS[idx];
    let connectedThis = false;

    const failTimer = setTimeout(() => {
      if (!connectedThis && !this.closed) {
        try { this.mqttClient?.end(true); } catch {}
        this._initMqttWithFallback(idx + 1);
      }
    }, 5500);

    this.mqttClient = openSingleMqtt(
      url,
      (client) => {
        connectedThis = true;
        clearTimeout(failTimer);
        if (this.closed) {
          try { client.end(true); } catch {}
          return;
        }
        this.cb.onStatus?.(`Cloud relay connected, pairing with room ${this.code}...`);
        client.subscribe(this.s2cTopic, { qos: 0 }, () => {
          this._sendHello();
          clearInterval(this.helloTimer);
          this.helloTimer = setInterval(() => {
            if (!this.mqttAcked && !this.closed) {
              this._sendHello();
            } else {
              clearInterval(this.helloTimer);
            }
          }, 700);
        });
      },
      (msg) => this._handleInbound(msg),
      () => {
        if (!connectedThis && !this.closed) {
          clearTimeout(failTimer);
          try { this.mqttClient?.end(true); } catch {}
          this._initMqttWithFallback(idx + 1);
        }
      }
    );
  }

  _sendHello() {
    if (this.mqttClient?.connected) {
      this.mqttClient.publish(this.c2sTopic, JSON.stringify({ t: 'hello', code: this.code }), { qos: 0 });
    }
  }

  async _startWebRtc() {
    if (this.rtcStarted || typeof RTCPeerConnection === 'undefined') return;
    this.rtcStarted = true;
    try {
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      this.pc = pc;
      const dc = pc.createDataChannel('ctrl', { ordered: false, maxRetransmits: 0 });
      this.dc = dc;

      dc.onopen = () => {
        this._notifyConnected();
      };
      dc.onmessage = (ev) => {
        try {
          this._handleInbound(JSON.parse(ev.data));
        } catch {}
      };

      pc.onicecandidate = (e) => {
        if (e.candidate && this.mqttClient?.connected) {
          this.mqttClient.publish(this.c2sTopic, JSON.stringify({ t: 'rtc-ice', candidate: e.candidate }), { qos: 0 });
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (this.mqttClient?.connected) {
        this.mqttClient.publish(this.c2sTopic, JSON.stringify({ t: 'rtc-offer', sdp: pc.localDescription }), { qos: 0 });
      }
    } catch {}
  }

  _handleInbound(msg) {
    if (msg.t === 'ack') {
      this.mqttAcked = true;
      clearInterval(this.helloTimer);
      this._notifyConnected();
      this._startWebRtc();
      return;
    }
    if (msg.t === 'rtc-answer' && msg.sdp && this.pc) {
      this.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp)).catch(() => {});
      return;
    }
    if (msg.t === 'rtc-ice' && msg.candidate && this.pc) {
      this.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
      return;
    }
    if (msg.t === 'pong' && typeof msg.ts === 'number') {
      const rtt = Math.max(1, Math.round(performance.now() - msg.ts));
      this.cb.onPing?.(rtt, this.getActiveTransport());
      return;
    }
    if (msg.t === 's') {
      this.cb.onState?.(msg);
    }
  }

  _notifyConnected() {
    clearTimeout(this.timeoutTimer);
    if (!this.hasConnectedOnce) {
      this.hasConnectedOnce = true;
      this.cb.onConnected?.(this.getActiveTransport());
      this._sendRaw({ t: 'ping', ts: performance.now() });
    } else {
      this.cb.onTransportChange?.(this.getActiveTransport());
    }
  }

  getActiveTransport() {
    const isLan = isPrivateLanHost(location.hostname);
    if (this.wsJoined && this.ws?.readyState === 1 && isLan) return 'LAN WS';
    if (this.dc && this.dc.readyState === 'open') return 'WebRTC P2P';
    if (this.wsJoined && this.ws?.readyState === 1) return 'Tunnel WS';
    if (this.mqttAcked && this.mqttClient?.connected) return 'Cloud WSS';
    return 'Connecting';
  }

  _sendRaw(obj) {
    const json = JSON.stringify(obj);
    const isLan = isPrivateLanHost(location.hostname);

    if (this.wsJoined && this.ws?.readyState === 1 && isLan) {
      this.ws.send(json);
      return true;
    }
    if (this.dc && this.dc.readyState === 'open') {
      try {
        this.dc.send(json);
        return true;
      } catch {}
    }
    if (this.wsJoined && this.ws?.readyState === 1) {
      this.ws.send(json);
      return true;
    }
    if (this.mqttClient?.connected) {
      try {
        this.mqttClient.publish(this.c2sTopic, json, { qos: 0 });
        return true;
      } catch {}
    }
    return false;
  }

  sendControl(state) {
    this.seq++;
    this._sendRaw({
      t: 'c',
      q: this.seq,
      f: state.f ? 1 : 0,
      b: state.b ? 1 : 0,
      l: state.l ? 1 : 0,
      r: state.r ? 1 : 0,
      k: state.k ? 1 : 0,
    });
  }

  destroy() {
    this.closed = true;
    clearTimeout(this.timeoutTimer);
    clearInterval(this.helloTimer);
    clearInterval(this.pingTimer);
    try { this.dc?.close(); } catch {}
    try { this.pc?.close(); } catch {}
    try { this.ws?.close(); } catch {}
    try { this.mqttClient?.end(true); } catch {}
  }
}
