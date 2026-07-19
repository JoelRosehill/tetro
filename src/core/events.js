/* Minimal event emitter. The game core announces everything that happens
 * through this; renderer, audio, HUD, and (later) the network layer all
 * subscribe instead of being called directly. */
(function (T) {
  'use strict';

  function Emitter() {
    const handlers = Object.create(null);
    return {
      on(type, fn) {
        (handlers[type] || (handlers[type] = [])).push(fn);
        return this;
      },
      off(type, fn) {
        const list = handlers[type];
        if (list) {
          const i = list.indexOf(fn);
          if (i >= 0) list.splice(i, 1);
        }
        return this;
      },
      emit(type, payload) {
        const list = handlers[type];
        if (list) for (let i = 0; i < list.length; i++) list[i](payload);
      },
    };
  }

  T.Emitter = Emitter;
})(globalThis.Tetris = globalThis.Tetris || {});
