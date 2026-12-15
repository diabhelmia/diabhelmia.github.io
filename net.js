/* Minimal MQTT 3.1.1 over secure WebSocket + broker failover.
   No dependencies, no account: uses public test brokers. */
(function (root) {
  'use strict';

  const BROKERS = [
    { name: 'HiveMQ',    url: 'wss://broker.hivemq.com:8884/mqtt' },
    { name: 'EMQX',      url: 'wss://broker.emqx.io:8084/mqtt' },
    { name: 'Mosquitto', url: 'wss://test.mosquitto.org:8081/mqtt' }
  ];

  const TE = new TextEncoder(), TD = new TextDecoder();

  function str(s) {
    const b = TE.encode(s), o = new Uint8Array(b.length + 2);
    o[0] = b.length >> 8; o[1] = b.length & 255; o.set(b, 2); return o;
  }
  function varlen(n) {
    const a = [];
    do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 0x80; a.push(d); } while (n > 0);
    return a;
  }
  function cat(parts) {
    let n = 0; for (const p of parts) n += p.length;
    const o = new Uint8Array(n); let i = 0;
    for (const p of parts) { o.set(p, i); i += p.length; }
    return o;
  }
  function frame(typeByte, body) {
    const len = varlen(body.length);
    return cat([new Uint8Array([typeByte, ...len]), body]);
  }

  class Mqtt {
    constructor(broker, handlers) {
      this.broker = broker;
      this.onMessage = handlers.onMessage || function () {};
      this.onClose = handlers.onClose || function () {};
      this.ws = null;
      this.pid = 1;
      this.alive = false;
      this.timer = null;
      this.buf = new Uint8Array(0);
      this.q = [];                 // raw packets waiting for their frame slot
      this.qr = 0;
    }

    connect(clientId, timeoutMs) {
      const self = this;
      return new Promise(function (resolve, reject) {
        let done = false;
        let ws;
        try { ws = new WebSocket(self.broker.url, ['mqtt']); }
        catch (e) { return reject(e); }
        self.ws = ws;
        ws.binaryType = 'arraybuffer';
        const to = setTimeout(function () {
          if (!done) { done = true; try { ws.close(); } catch (e) {} reject(new Error('timeout')); }
        }, timeoutMs || 7000);

        ws.onopen = function () {
          const vh = cat([str('MQTT'), new Uint8Array([4, 0x02, 0, 45])]);
          ws.send(frame(0x10, cat([vh, str(clientId)])));
        };
        ws.onmessage = function (ev) {
          self._feed(new Uint8Array(ev.data), function (type, topic, payload) {
            if (type === 2) { // CONNACK
              if (!done) { done = true; clearTimeout(to); self.alive = true; self._ping(); resolve(self); }
            } else if (type === 3) {
              // queue the raw payload: decoding and parsing a burst of packets inside the
              // socket callback is what stalls a frame when the network comes back late
              self.q.push(topic, payload);
              self._kick();
            }
          });
        };
        ws.onerror = function () { if (!done) { done = true; clearTimeout(to); reject(new Error('socket error')); } };
        ws.onclose = function (ev) {
          clearTimeout(to);
          self.alive = false;
          if (self.timer) { clearInterval(self.timer); self.timer = null; }
          // the close code is the one honest answer to "why did it drop":
          // 1000 normal, 1006 network gone, 1008 refused by the broker, 1011 server error
          self.lastClose = { code: ev && ev.code, reason: (ev && ev.reason) || '', at: Date.now() };
          if (!done) { done = true; reject(new Error('closed')); }
          else self.onClose(self.lastClose);
        };
      });
    }

    _kick() {
      const self = this;
      if (this.qr) return;
      // a timer, not requestAnimationFrame: rAF is throttled or stopped when the page is
      // hidden, and the queue must keep draining even then
      this.qr = setTimeout(function () {
        self.qr = 0;
        self._drain();
      }, 0);
    }

    // at most DRAIN_MAX packets per frame, so a late burst is spread over frames instead of
    // landing on one of them; the rest stay queued for the next frame
    _drain() {
      const DRAIN_MAX = 5;
      let n = 0;
      while (this.q.length >= 2 && n < DRAIN_MAX) {
        const topic = this.q.shift(), payload = this.q.shift();
        n++;
        let obj = null;
        try { obj = JSON.parse(TD.decode(payload)); } catch (e) {}
        if (obj) { try { this.onMessage(topic, obj); } catch (e) {} }
      }
      if (this.q.length >= 2) this._kick();
    }

    _ping() {
      const self = this;
      if (this.timer) clearInterval(this.timer);
      this.timer = setInterval(function () {
        if (self.ws && self.ws.readyState === 1) { try { self.ws.send(new Uint8Array([0xC0, 0])); } catch (e) {} }
      }, 20000);
    }

    _feed(chunk, cb) {
      const b = cat([this.buf, chunk]);
      let i = 0;
      while (i < b.length) {
        const type = b[i] >> 4;
        let mult = 1, len = 0, j = i + 1, d;
        do {
          if (j >= b.length) { this.buf = b.slice(i); return; }
          d = b[j++]; len += (d & 127) * mult; mult *= 128;
        } while (d & 0x80);
        if (j + len > b.length) { this.buf = b.slice(i); return; }
        const body = b.slice(j, j + len);
        i = j + len;
        if (type === 3) {
          if (b[i] & 0x01) continue;      // retained: an old session's message, drop it
          const tl = (body[0] << 8) | body[1];
          const topic = TD.decode(body.slice(2, 2 + tl));
          cb(type, topic, body.slice(2 + tl));
        } else {
          cb(type, '', body);
        }
      }
      this.buf = new Uint8Array(0);
    }

    subscribe(topic) {
      const id = this.pid++ & 0xffff;
      const body = cat([new Uint8Array([id >> 8, id & 255]), str(topic), new Uint8Array([0])]);
      if (this.ws && this.ws.readyState === 1) this.ws.send(frame(0x82, body));
    }

    publish(topic, obj) {
      if (!this.ws || this.ws.readyState !== 1) return false;
      const payload = TE.encode(typeof obj === 'string' ? obj : JSON.stringify(obj));
      const body = cat([str(topic), payload]);
      try { this.ws.send(frame(0x30, body)); return true; } catch (e) { return false; }
    }

    close() {
      if (this.timer) clearInterval(this.timer);
      this.alive = false;
      try { if (this.ws) this.ws.close(); } catch (e) {}
    }
  }

  /* Try each broker until one accepts the connection. startIdx lets a room pin the broker both
     phones try first, so they meet on the same server instead of drifting apart. */
  function connectAny(clientId, handlers, onAttempt, startIdx) {
    let idx = startIdx || 0;
    let tries = 0;
    function attempt() {
      if (tries >= BROKERS.length) return Promise.reject(new Error('all brokers unreachable'));
      const b = BROKERS[idx % BROKERS.length];
      idx++; tries++;
      if (onAttempt) onAttempt(b.name);
      const c = new Mqtt(b, handlers);
      return c.connect(clientId, 7000).catch(function (e) {
        try { c.close(); } catch (x) {}
        return attempt();
      });
    }
    return attempt();
  }

  root.Madf3yaNet = { connectAny: connectAny, BROKERS: BROKERS };
})(window);
