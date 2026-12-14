/**
 * Hybrid Ultra-Low-Latency Networking Layer
 * Supports:
 *   1. Local LAN WebSocket (/ws) -> ~1-3ms on same Wi-Fi/hotspot
 *   2. WebRTC UDP DataChannel (ordered: false, maxRetransmits: 0) -> direct P2P across networks
 *   3. Public MQTT over WSS (EMQX / HiveMQ) -> cross-network discovery, WebRTC signaling & instant relay fallback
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

function connectMqtt(onConnect, onMessage, onStatus) {
  if (typeof window.mqtt === 'undefined') {
    onStatus?.('offline');
    return null;
  }

  let idx = 0;
  let closed = false;
  let client = null;

  function tryBroker() {
    if (closed || idx >= MQTT_BROKERS.length) {
      if (!closed) onStatus?.('unavailable');
      return;
    }
    const url = MQTT_BROKERS[idx];
    try {
      client = window.mqtt.connect(url, {
        connectTimeout: 4500,
        reconnectPeriod: 0,
        clean: true,
        clientId: 'iks_' + Math.random().toString(36).slice(2, 10),
      });

      const failTimer = setTimeout(() => {
        if (client && !client.connected) {
          try { client.end(true); } catch {}
          idx++;
          tryBroker();
        }
      }, 4800);

      client.on('connect', () => {
        clearTimeout(failTimer);
        onStatus?.('connected');
        onConnect?.(client);
      });

      client.on('message', (topic, payload) => {
        try {
          const data = JSON.parse(payload.toString());
          onMessage?.(data, topic);
        } catch {}
      });

      client.on('error', () => {
        clearTimeout(failTimer);
        if (client && !client.connected) {
          try { client.end(true); } catch {}
          idx++;
          tryBroker();
        }
      });
    } catch {
      idx++;
      tryBroker();
    }
  }

  tryBroker();

  return {
    publish(topic, obj) {
      if (client && client.connected) {
        try {
          client.publish(topic, JSON.stringify(obj), { qos: 0 });
          return true;
        } catch {}
      }
      return false;
    },
    subscribe(topic) {
      if (client && client.connected) {
        client.subscribe(topic, { qos: 0 });
      }
    },
    isConnected() {
      return Boolean(client && client.connected);
    },
    close() {
      closed = true;
      try { client?.end(true); } catch {}
    },
  };
}

export class ScreenNetwork {
  constructor(code, callbacks = {}) {
    this.code = String(code).toUpperCase();
    this.cb = callbacks;
    this.ws = null;
    this.mqtt = null;
    this.pc = null;
    this.dc = null;
    this.lastSeq = -1;
    this.connectedVia = null; // 'ws-lan' | 'webrtc' | 'ws-tunnel' | 'mqtt'
    this.peerConnected = false;
    this.closed = false;
    this.lastPacketAt = 0;

    this._initLocalWs();
    this._initMqtt();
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

  _initMqtt() {
    this.mqtt = connectMqtt(
      (client) => {
        client.subscribe(this.c2sTopic, { qos: 0 });
      },
      (msg) => this._handleInbound(msg, 'mqtt'),
      (status) => this.cb.onCloudStatus?.(status)
    );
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
      this.lastPacketAt = performance.now();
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
    this.mqtt?.publish(this.s2cTopic, obj);
  }

  sendState(stateObj) {
    const payload = JSON.stringify({ t: 's', ...stateObj });
    if (this.dc && this.dc.readyState === 'open') {
      try { this.dc.send(payload); return; } catch {}
    }
    if (this.ws && this.ws.readyState === 1) {
      try { this.ws.send(payload); return; } catch {}
    }
    this.mqtt?.publish(this.s2cTopic, { t: 's', ...stateObj });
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
    this.mqtt?.close();
  }
}

export class ControllerNetwork {
  constructor(code, callbacks = {}) {
    this.code = String(code).toUpperCase();
    this.cb = callbacks;
    this.ws = null;
    this.wsJoined = false;
    this.mqtt = null;
    this.mqttAcked = false;
    this.pc = null;
    this.dc = null;
    this.seq = 0;
    this.closed = false;
    this.pingTimer = null;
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
    this._initLocalWs();
    this._initMqtt();

    this.timeoutTimer = setTimeout(() => {
      if (!this.hasConnectedOnce && !this.closed) {
        this.cb.onError?.(`No game found for code ${this.code}. Check the code on the Big Screen.`);
      }
    }, 5500);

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

  _initMqtt() {
    this.mqtt = connectMqtt(
      (client) => {
        client.subscribe(this.s2cTopic, { qos: 0 });
        this.mqtt.publish(this.c2sTopic, { t: 'hello', code: this.code });
        this._startWebRtc();
      },
      (msg) => this._handleInbound(msg),
      () => {}
    );
  }

  async _startWebRtc() {
    if (typeof RTCPeerConnection === 'undefined') return;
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
        if (e.candidate) {
          this.mqtt?.publish(this.c2sTopic, { t: 'rtc-ice', candidate: e.candidate });
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.mqtt?.publish(this.c2sTopic, { t: 'rtc-offer', sdp: pc.localDescription });
    } catch {}
  }

  _handleInbound(msg) {
    if (msg.t === 'ack') {
      this.mqttAcked = true;
      this._notifyConnected();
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
    if (this.mqttAcked && this.mqtt?.isConnected()) return 'Cloud WSS';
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
    if (this.mqtt?.isConnected()) {
      return this.mqtt.publish(this.c2sTopic, obj);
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
    clearInterval(this.pingTimer);
    try { this.dc?.close(); } catch {}
    try { this.pc?.close(); } catch {}
    try { this.ws?.close(); } catch {}
    this.mqtt?.close();
  }
}
