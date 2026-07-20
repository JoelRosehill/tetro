/* Shop overlay: always-visible panel beside the grid. No menus, no pausing —
 * hotkeys 1-6 fire purchases mid-drop.
 *
 * The local balance check is UX only (it saves a round trip on obvious
 * rejections); the server is the sole authority on funds. Purchases are
 * optimistically reserved so rapid presses can't overspend the predicted
 * balance, then reconciled against the server's authoritative number. */
(function (T) {
  'use strict';

  function ShopUi() {
    let root = null;
    let walletEl = null;
    let targetEl = null;
    let session = null;
    let items = [];               // [{ data, el, costEl }]
    const reservations = new Map();  // nonce -> cost
    const cooldownUntil = new Map(); // abilityId -> performance.now() ms

    function predictedBalance() {
      let reserved = 0;
      for (const c of reservations.values()) reserved += c;
      return session.wallet - reserved;
    }

    function fmt(n) { return n.toLocaleString('en-US'); }

    const Shop = {
      init(el) {
        root = el;
        walletEl = document.getElementById('shop-wallet');
        targetEl = document.getElementById('shop-target');
      },

      /* Build the item list from the server-provided catalog. */
      build(sess) {
        session = sess;
        const list = document.getElementById('shop-items');
        list.innerHTML = '';
        items = [];
        sess.catalog.forEach((a, i) => {
          const el = document.createElement('button');
          el.className = `shop-item tier-${a.tier.toLowerCase()} cat-${a.category}`;
          el.type = 'button';
          el.setAttribute('aria-label', `${a.name}, ${a.cost} credits, hotkey ${i + 1}`);
          el.innerHTML = `
            <span class="shop-key">${i + 1}</span>
            <span class="shop-body">
              <span class="shop-name">${a.name}</span>
              <span class="shop-blurb">${a.blurb}</span>
            </span>
            <span class="shop-cost">${fmt(a.cost)}</span>
            <span class="shop-cd"></span>`;
          el.addEventListener('click', () => Shop.buy(a.id));
          list.appendChild(el);
          items.push({ data: a, el, cdEl: el.querySelector('.shop-cd') });
        });
        this.refresh();
      },

      buy(abilityId) {
        if (!session || !session.active) return;
        const item = items.find((it) => it.data.id === abilityId);
        if (!item) return;
        const now = performance.now();

        if ((cooldownUntil.get(abilityId) || 0) > now) {
          this.flash(item, 'cooldown');
          return;
        }
        if (predictedBalance() < item.data.cost) {
          this.flash(item, 'denied');
          T.Audio.play('deny');
          return;
        }
        if (item.data.category === 'attack' && !session.targetId) {
          this.flash(item, 'denied');
          return;
        }

        const res = session.purchase(abilityId);
        if (!res.ok) { this.flash(item, 'denied'); return; }
        reservations.set(res.nonce, res.cost);   // optimistic hold
        this.flash(item, 'sent');
        this.refresh();
      },

      /* Server verdict: release the hold, adopt the authoritative balance. */
      onResult(p) {
        reservations.delete(p.nonce);
        if (p.ok) {
          T.Audio.play('purchase');
        } else {
          const reasons = {
            insufficient_funds: 'Not enough credits',
            on_cooldown: 'On cooldown',
            rate_limited: 'Too fast',
            invalid_target: 'No valid target',
            already_owned: 'Already owned',
            not_in_match: 'Not in match',
          };
          T.Hud.toast(reasons[p.reason] || 'Purchase failed', 'accent');
          T.Audio.play('deny');
        }
        this.refresh();
      },

      /* Start the local cooldown clock once the server confirms an activation
       * that we caused. */
      onEffect(p) {
        if (p.sourceId !== session.you) return;
        const item = items.find((it) => it.data.id === p.abilityId);
        if (!item) return;
        if (item.data.cooldownFrames > 0) {
          cooldownUntil.set(p.abilityId, performance.now() + item.data.cooldownFrames / 60 * 1000);
        }
        if (item.data.oncePerMatch) item.el.classList.add('owned');
      },

      flash(item, kind) {
        item.el.classList.remove('flash-sent', 'flash-denied', 'flash-cooldown');
        void item.el.offsetWidth;
        item.el.classList.add(`flash-${kind}`);
      },

      /* Called every animation frame — cheap enough (6 items). */
      refresh() {
        if (!session || !root) return;
        const bal = predictedBalance();
        walletEl.textContent = fmt(Math.max(0, bal));
        walletEl.classList.toggle('rich', bal >= 20 * session.cBase);

        if (targetEl) {
          const t = session.targetId;
          targetEl.textContent = t ? session.nameOf(t) : '—';
          targetEl.classList.toggle('none', !t);
        }

        const now = performance.now();
        for (const it of items) {
          const cd = cooldownUntil.get(it.data.id) || 0;
          const cooling = cd > now;
          const affordable = bal >= it.data.cost;
          it.el.classList.toggle('affordable', affordable && !cooling);
          it.el.classList.toggle('cooling', cooling);
          if (cooling) {
            const total = it.data.cooldownFrames / 60 * 1000;
            it.cdEl.style.transform = `scaleX(${Math.max(0, (cd - now) / total)})`;
          } else {
            it.cdEl.style.transform = 'scaleX(0)';
          }
        }
      },

      reset() {
        reservations.clear();
        cooldownUntil.clear();
        for (const it of items) it.el.classList.remove('owned');
      },

      /* Hotkeys 1-6. Returns true if the key was a shop key. */
      handleKey(code) {
        if (!session || !session.active) return false;
        const idx = items.findIndex((it) => it.data.hotkey === code);
        if (idx < 0) return false;
        this.buy(items[idx].data.id);
        return true;
      },
    };

    return Shop;
  }

  T.ShopUi = ShopUi;
})(globalThis.Tetris = globalThis.Tetris || {});
