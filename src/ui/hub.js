/* The meta screens that sit between loading and mode-select:
 *   Loadout — your inventory: which of your abilities you take into battle.
 *   Shop    — spend earned coins on abilities, themes and block skins.
 *
 * Both render from T.Profile, so buying or equipping anything is just a
 * profile mutation plus a re-render. */
(function (T) {
  'use strict';

  function Hub(opts) {
    opts = opts || {};
    const $ = (id) => document.getElementById(id);
    const P = T.Profile;

    /* Ability display data comes from the shared catalog so names, blurbs and
     * in-match costs never drift from what the battle shop shows. */
    const abilityInfo = (id) => T.Catalog.ABILITIES.find((a) => a.id === id) || { id, name: id, blurb: '' };
    const themeInfo = (id) => (T.Themes.list().find((t) => t.id === id) || { id, name: id });
    const styleInfo = (id) => (T.BlockStyles.list().find((s) => s.id === id) || { id, name: id });

    function coinsText() { return P.coins.toLocaleString('en-US'); }

    function paintCoins() {
      for (const el of document.querySelectorAll('.coin-amount')) el.textContent = coinsText();
    }

    // --- Loadout -------------------------------------------------------------
    function renderLoadout() {
      const grid = $('loadout-grid');
      grid.innerHTML = '';
      const equipped = P.loadout;

      for (const item of P.CATALOG.abilities) {
        const info = abilityInfo(item.id);
        const owned = P.isOwned('abilities', item.id);
        const on = equipped.includes(item.id);

        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'kit-card' + (on ? ' is-on' : '') + (owned ? '' : ' is-locked');
        card.innerHTML = `
          <span class="kit-slot">${on ? '✓' : (owned ? '' : '🔒')}</span>
          <span class="kit-name">${info.name}</span>
          <span class="kit-blurb">${owned ? info.blurb : 'Locked — buy in the shop'}</span>`;
        card.addEventListener('click', () => {
          if (!owned) { T.Audio.play('deny'); flash(card, 'deny'); return; }
          const r = P.toggle(item.id);
          if (!r.ok) { T.Audio.play('deny'); flash(card, 'deny'); return; }
          T.Audio.play('click');
          renderLoadout();
        });
        grid.appendChild(card);
      }
      $('loadout-count').textContent = `${equipped.length}/${P.LOADOUT_MAX}`;
      paintCoins();
    }

    function flash(el, kind) {
      el.classList.remove('flash-deny');
      void el.offsetWidth;
      el.classList.add('flash-' + kind);
    }

    // --- Shop ----------------------------------------------------------------
    function shopRow(kind, id, name, blurb) {
      const owned = P.isOwned(kind, id);
      const price = P.priceOf(kind, id);
      const afford = P.coins >= price;

      const row = document.createElement('div');
      row.className = 'shop-row' + (owned ? ' is-owned' : '');
      row.innerHTML = `
        <span class="shop-row-info">
          <span class="shop-row-name">${name}</span>
          <span class="shop-row-blurb">${blurb || ''}</span>
        </span>
        <span class="shop-row-buy"></span>`;
      const slot = row.querySelector('.shop-row-buy');

      if (owned) {
        slot.innerHTML = '<span class="owned-tag">OWNED</span>';
      } else {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'buy-btn' + (afford ? '' : ' is-poor');
        b.innerHTML = `<span class="coin">¢</span>${price.toLocaleString('en-US')}`;
        b.addEventListener('click', () => {
          const r = P.buy(kind, id);
          if (!r.ok) { T.Audio.play('deny'); flash(b, 'deny'); return; }
          T.Audio.play('purchase');
          renderShop();
          renderLoadout();
          if (opts.onPurchase) opts.onPurchase(kind, id);
        });
        slot.appendChild(b);
      }
      return row;
    }

    function renderShop() {
      const wrap = $('shop-sections');
      wrap.innerHTML = '';

      const sections = [
        { kind: 'abilities', title: 'Abilities', items: P.CATALOG.abilities,
          name: (id) => abilityInfo(id).name, blurb: (id) => abilityInfo(id).blurb },
        { kind: 'themes', title: 'Themes', items: P.CATALOG.themes,
          name: (id) => themeInfo(id).name, blurb: () => 'Full colour + background set' },
        { kind: 'blockStyles', title: 'Block Skins', items: P.CATALOG.blockStyles,
          name: (id) => styleInfo(id).name, blurb: () => 'How your pieces are drawn' },
      ];

      for (const s of sections) {
        const sec = document.createElement('section');
        sec.className = 'shop-section';
        sec.innerHTML = `<h3>${s.title}</h3>`;
        const list = document.createElement('div');
        list.className = 'shop-list';
        for (const it of s.items) {
          if (it.price === 0 && P.isOwned(s.kind, it.id)) continue;   // hide freebies
          list.appendChild(shopRow(s.kind, it.id, s.name(it.id), s.blurb(it.id)));
        }
        if (!list.children.length) {
          list.innerHTML = '<p class="shop-empty">Everything here is yours.</p>';
        }
        sec.appendChild(list);
        wrap.appendChild(sec);
      }
      paintCoins();
    }

    const api = {
      init() {
        $('btn-loadout-play').addEventListener('click', () => {
          T.Audio.play('click');
          if (opts.onPlay) opts.onPlay();
        });
        $('btn-loadout-shop').addEventListener('click', () => {
          T.Audio.play('click');
          renderShop();
          T.Screens.show('shop');
        });
        $('btn-shop-back').addEventListener('click', () => {
          T.Audio.play('click');
          renderLoadout();
          T.Screens.show('loadout');
        });
      },
      showLoadout() { renderLoadout(); T.Screens.show('loadout'); },
      refresh() { renderLoadout(); paintCoins(); },
    };
    return api;
  }

  T.Hub = Hub;
})(globalThis.Tetris = globalThis.Tetris || {});
