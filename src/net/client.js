/* WebSocket client: JSON messages, auto-reconnect with backoff, and an
 * outbound action buffer so inputs are batched rather than sent per keystroke.
 * Replaces LocalAdapter when the player enters battle mode. */
(function (T) {
  'use strict';

  function WsClient() {
    let ws = null;
    let url = '';
    let handlers = Object.create(null);
    let outbox = [];              // [frame, action] pairs awaiting flush
    let flushTimer = 0;
    let reconnectAttempts = 0;
    let intentionalClose = false;
    let statusFn = () => {};

    function emit(type, payload) {
      const list = handlers[type];
      if (list) for (const fn of list) fn(payload);
      const any = handlers['*'];
      if (any) for (const fn of any) fn(type, payload);
    }

    function send(type, payload) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type, payload: payload || {} }));
        return true;
      }
      return false;
    }

    function flush() {
      if (outbox.length === 0) return;
      send('input', { actions: outbox });
      outbox = [];
    }

    return {
      connect(serverUrl) {
        url = serverUrl;
        intentionalClose = false;
        return new Promise((resolve, reject) => {
          try {
            ws = new WebSocket(url);
          } catch (err) {
            reject(err);
            return;
          }
          ws.onopen = () => {
            reconnectAttempts = 0;
            statusFn('connected');
            // Batch inputs at ~30 Hz: one packet per 2 sim frames keeps
            // bandwidth low without adding perceptible latency.
            clearInterval(flushTimer);
            flushTimer = setInterval(flush, 33);
            resolve();
          };
          ws.onmessage = (e) => {
            let msg;
            try { msg = JSON.parse(e.data); } catch { return; }
            if (msg && msg.type) emit(msg.type, msg.payload || {});
          };
          ws.onerror = () => {
            statusFn('error');
            reject(new Error('Connection failed'));
          };
          ws.onclose = () => {
            clearInterval(flushTimer);
            statusFn('disconnected');
            emit('__disconnected', {});
            if (!intentionalClose && reconnectAttempts < 5) {
              const delay = Math.min(1000 * Math.pow(2, reconnectAttempts++), 8000);
              setTimeout(() => this.connect(url).catch(() => {}), delay);
            }
          };
        });
      },

      disconnect() {
        intentionalClose = true;
        clearInterval(flushTimer);
        if (ws) ws.close();
        ws = null;
      },

      on(type, fn) {
        (handlers[type] || (handlers[type] = [])).push(fn);
        return this;
      },
      offAll() { handlers = Object.create(null); },

      send,

      /* Queue a frame-stamped action; flushed on the next batch tick. */
      queueAction(frame, action) {
        outbox.push([frame, action]);
        if (action === T.Protocol.ACTION.HARD) flush();   // send drops immediately
      },

      onStatus(fn) { statusFn = fn; },
      get connected() { return !!ws && ws.readyState === WebSocket.OPEN; },
    };
  }

  T.WsClient = WsClient;
})(globalThis.Tetris = globalThis.Tetris || {});
