/* Asset manager. Everything visual/audible in the game asks this registry
 * first and falls back to procedural generation when an asset is missing.
 * That means the game is fully playable with zero asset files today, and
 * dropping real art/audio in later requires only editing assets/manifest.js —
 * no code changes. See README.md ("Adding your own assets") for the format. */
(function (T) {
  'use strict';

  const images = Object.create(null);   // id -> HTMLImageElement (loaded ok)
  const audio = Object.create(null);    // id -> src path (playable via <audio>)
  let manifest = { images: {}, audio: {}, skins: {}, music: null };
  let ready = false;
  const listeners = [];

  function loadImage(id, src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { images[id] = img; resolve(true); };
      img.onerror = () => resolve(false);   // silent fallback to procedural
      img.src = src;
    });
  }

  function probeAudio(id, src) {
    return new Promise((resolve) => {
      const a = new Audio();
      a.oncanplaythrough = () => { audio[id] = src; resolve(true); };
      a.onerror = () => resolve(false);
      a.preload = 'auto';
      a.src = src;
    });
  }

  const Assets = {
    /* Manifest comes from assets/manifest.js (a plain script so the game can
     * run from file:// where fetch() is blocked). */
    /* @param onProgress optional (loaded, total) — drives the loading bar. */
    async init(m, onProgress) {
      manifest = Object.assign(manifest, m || {});
      const jobs = [];
      for (const id in manifest.images) jobs.push(loadImage(id, manifest.images[id]));
      for (const skin in manifest.skins) {
        const pieces = manifest.skins[skin];
        for (const piece in pieces) {
          jobs.push(loadImage(`skin.${skin}.${piece}`, pieces[piece]));
        }
      }
      for (const id in manifest.audio) jobs.push(probeAudio(`sfx.${id}`, manifest.audio[id]));
      if (manifest.music) jobs.push(probeAudio('music', manifest.music));

      const total = jobs.length;
      let loaded = 0;
      if (onProgress) onProgress(0, total);
      await Promise.all(jobs.map((p) => p.then((r) => {
        loaded++;
        if (onProgress) onProgress(loaded, total);
        return r;
      })));
      ready = true;
      listeners.forEach((fn) => fn());
    },

    onReady(fn) { if (ready) fn(); else listeners.push(fn); },

    image(id) { return images[id] || null; },
    hasImage(id) { return !!images[id]; },

    /* Block image for a piece in a named skin, or null -> procedural style. */
    skinBlock(skin, piece) {
      return images[`skin.${skin}.${piece}`] || null;
    },
    hasSkin(skin) {
      return T.C.PIECE_TYPES.some((p) => !!images[`skin.${skin}.${p}`]);
    },

    sfxSrc(name) { return audio[`sfx.${name}`] || null; },
    musicSrc() { return audio.music || null; },
  };

  T.Assets = Assets;
})(globalThis.Tetris = globalThis.Tetris || {});
