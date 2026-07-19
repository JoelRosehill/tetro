/* Network adapter interface. main.js talks to `T.net` (a NetAdapter) instead
 * of any concrete transport. Today that's LocalAdapter (no-op). Multiplayer
 * later = implement WebSocketAdapter with the same four methods and swap it
 * in — game code doesn't change. */
(function (T) {
  'use strict';

  class NetAdapter {
    connect() { return Promise.resolve(); }
    disconnect() {}
    send(_type, _payload) {}
    onMessage(_fn) {}
    get connected() { return false; }
  }

  /* Single-player: swallows sends, never delivers messages. */
  class LocalAdapter extends NetAdapter {
    send() {}
    onMessage() {}
  }

  /* Sketch for the future (intentionally not instantiated anywhere):
   *
   * class WebSocketAdapter extends NetAdapter {
   *   constructor(url) { super(); this.url = url; this.handlers = []; }
   *   connect() {
   *     this.ws = new WebSocket(this.url);
   *     this.ws.onmessage = (e) => {
   *       const m = JSON.parse(e.data);
   *       this.handlers.forEach((fn) => fn(m.type, m.payload));
   *     };
   *     return new Promise((res, rej) => {
   *       this.ws.onopen = res; this.ws.onerror = rej;
   *     });
   *   }
   *   send(type, payload) { this.ws.send(JSON.stringify({ type, payload })); }
   *   onMessage(fn) { this.handlers.push(fn); }
   *   get connected() { return this.ws && this.ws.readyState === 1; }
   * }
   */

  T.NetAdapter = NetAdapter;
  T.LocalAdapter = LocalAdapter;
  T.net = new LocalAdapter();
})(globalThis.Tetris = globalThis.Tetris || {});
