import { useState } from 'preact/hooks';
import { useDialog } from './bits.tsx';
import { S } from '../../../shared/strings.ts';
import { CATALOG, ITEM, priceOf, type Slot } from '../../../shared/catalog.ts';
import { BUNDLES, fmtPrice } from '../../../shared/prices.ts';
import { send, useStore, navigate, set } from '../store.ts';
import { Badge, ItemArt, Modal, Card, Footer } from './bits.tsx';
import { lookVars } from './art.ts';
import { SupportPanel } from './Screens.tsx';

const RAIL: (Slot | 'bundle')[] = ['avatar', 'frame', 'emote', 'felt', 'cardback', 'moves', 'bundle'];

function MiniTable({ felt, cardback }: { felt: string; cardback: string }) {
  return (
    <div class="mini-table" data-felt={felt} style={lookVars(felt, cardback) as any}>
      <div class="felt-wrap">
        <div class="felt" />
      </div>
      <div class="mini-cards">
        <Card c="Ah" size="sm" />
        <Card c="Ks" size="sm" />
        <Card c={null} size="sm" />
      </div>
    </div>
  );
}

export function ShopScreen() {
  const st = useStore();
  const me = st.me;
  const [slot, setSlot] = useState<Slot | 'bundle'>('felt');
  const [cartOpen, setCartOpen] = useState(false);
  const [support, setSupport] = useState(false);
  if (!me) return <div class="center-msg">{S.connecting}</div>;
  const owned: string[] = me.locker.owned;
  const eq = me.locker.equipped;
  const inCart = (id: string) => st.cart.includes(id);
  const add = (id: string) => !inCart(id) && set({ cart: [...st.cart, id] });
  const preview = st.previewFelt;
  const items = CATALOG.filter((i) => i.slot === slot && !i.notSold);
  const cartCents = st.cart.reduce((a, id) => a + (BUNDLES.find((b) => b.id === id)?.cents ?? priceOf(id) ?? 0), 0);
  const itemButton = (id: string) => {
    const it = ITEM.get(id)!;
    const has = owned.includes(id);
    const isEq = (eq as any)[it.slot] === id;
    if (has && it.slot === 'emote') return <span class="pill tiny ok">{S.owned}</span>;
    if (has)
      return isEq ? (
        <span class="pill tiny ok">{S.equipped}</span>
      ) : (
        <button class="btn small" data-testid={`equip-${id}`} onClick={() => send({ t: 'equip', item: id })}>
          {S.equip}
        </button>
      );
    return (
      <button class={'btn small primary'} data-testid={`get-${id}`} disabled={inCart(id)} onClick={() => add(id)}>
        {inCart(id) ? S.inCart : S.get}
      </button>
    );
  };
  return (
    <div class="shop" data-testid="shop">
      <header class="topbar">
        <button class="btn ghost" onClick={() => (set({ previewFelt: null }), history.length > 1 ? history.back() : navigate('/'))}>
          {S.back}
        </button>
        <div class="tb-title">
          <h1>{S.shopTitle}</h1>
          <div class="tagline" data-testid="shop-tagline">
            {S.shopTagline}
          </div>
        </div>
        <div class="tb-right">
          <button class="btn" data-testid="cart-open" onClick={() => setCartOpen(true)}>
            🛒 {S.cartCount(st.cart.length)}
          </button>
          <Badge />
        </div>
      </header>
      <div class="shop-body">
        <nav class="rail">
          {RAIL.map((r) => (
            <button key={r} class={'rail-btn' + (slot === r ? ' on' : '')} data-testid={`rail-${r}`} onClick={() => setSlot(r)}>
              {S.slots[r]}
            </button>
          ))}
          <button class="rail-btn" data-testid="open-support" onClick={() => setSupport(true)}>
            {S.support}
          </button>
        </nav>
        <main class="shop-main">
          <section class="featured" data-testid="featured">
            <div class="featured-text">
              <div class="pill tiny">{S.slots.felt}</div>
              <h2>{S.featured}</h2>
              <p class="price">
                {fmtPrice(priceOf('felt_galaxy')!)} <span class="pill tiny warn">{S.draftPrices}</span>
              </p>
              <div class="row">
                {preview ? (
                  <button class="btn" data-testid="preview-end" onClick={() => set({ previewFelt: null })}>
                    {S.endPreview}
                  </button>
                ) : (
                  <button class="btn primary" data-testid="preview" onClick={() => set({ previewFelt: 'felt_galaxy' })}>
                    {S.preview}
                  </button>
                )}
                {itemButton('felt_galaxy')}
              </div>
              {preview && <p class="small ok">{S.previewing}</p>}
            </div>
            <MiniTable felt={preview ?? eq.felt} cardback={eq.cardback} />
          </section>
          <p class="dim small">{S.shopNote}</p>
          <div class="item-grid" data-testid="item-grid">
            {slot === 'bundle'
              ? BUNDLES.map((b) => (
                  <div class="item-card" key={b.id} data-testid={`item-${b.id}`}>
                    <div class="bundle-art">
                      {b.items.map((i) => (
                        <ItemArt id={i} key={i} cls="tiny" />
                      ))}
                    </div>
                    <div class="item-name">{S.items[b.id]}</div>
                    <div class="dim small">{S.bundleOf(b.items.length)}</div>
                    <div class="price">{fmtPrice(b.cents)}</div>
                    <button class="btn small primary" data-testid={`get-${b.id}`} disabled={inCart(b.id) || b.items.every((i) => owned.includes(i))} onClick={() => add(b.id)}>
                      {inCart(b.id) ? S.inCart : S.get}
                    </button>
                  </div>
                ))
              : items.map((it) => {
                  const p = priceOf(it.id);
                  return (
                    <div class="item-card" key={it.id} data-testid={`item-${it.id}`}>
                      <ItemArt id={it.id} />
                      <div class="item-name">{S.items[it.id]}</div>
                      <div class="price">{p === null ? S.free : fmtPrice(p)}</div>
                      {itemButton(it.id)}
                    </div>
                  );
                })}
          </div>
        </main>
      </div>
      <Footer />
      {cartOpen && (
        <Modal title={S.cart} onClose={() => setCartOpen(false)} testid="cart">
          {st.cart.length === 0 && <p class="dim">{S.cartEmpty}</p>}
          {st.cart.map((id) => (
            <div class="row" key={id}>
              <span class="grow">{S.items[id]}</span>
              <span class="price">{fmtPrice(BUNDLES.find((b) => b.id === id)?.cents ?? priceOf(id) ?? 0)}</span>
              <button class="btn small ghost" onClick={() => set({ cart: st.cart.filter((x) => x !== id) })}>
                {S.removeFromCart}
              </button>
            </div>
          ))}
          {st.cart.length > 0 && (
            <>
              <div class="row total">
                <span class="grow">{S.cartTotal}</span>
                <strong class="price" data-testid="cart-total">
                  {fmtPrice(cartCents)}
                </strong>
              </div>
              <p class="dim small">{S.draftPrices}</p>
              <button class="btn primary big" data-testid="checkout" onClick={() => send({ t: 'checkout', cart: st.cart })}>
                {S.checkout}
              </button>
            </>
          )}
        </Modal>
      )}
      {support && <SupportPanel onClose={() => setSupport(false)} />}
    </div>
  );
}

export function CheckoutSheet() {
  const st = useStore();
  const sh = st.checkoutSheet;
  if (!sh) return null;
  const tip = (sh as any).kind === 'tip';
  const sheetRef = useDialog(() => set({ checkoutSheet: null }));
  return (
    <div class="sheet-back" onClick={(e) => e.target === e.currentTarget && set({ checkoutSheet: null })}>
      <div ref={sheetRef} tabIndex={-1} class="sheet" role="dialog" aria-modal="true" data-testid="checkout-sheet">
        <h2>{tip ? S.tipClosedTitle : S.checkoutTitle}</h2>
        <p>{S.checkoutBody}</p>
        <p class="price">{fmtPrice(sh.cents)}</p>
        <button class="btn primary big" data-testid="sheet-close" onClick={() => set({ checkoutSheet: null })}>
          {S.close}
        </button>
      </div>
    </div>
  );
}
