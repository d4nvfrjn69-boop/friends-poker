import type { ComponentChildren } from 'preact';
import { S } from '../../../shared/strings.ts';
import { ITEM, artKey } from '../../../shared/catalog.ts';
import { art } from './art.ts';

const SUIT: Record<string, string> = { c: '♣', d: '♦', h: '♥', s: '♠' };
const SUIT_NAME: Record<string, string> = { c: 'clubs', d: 'diamonds', h: 'hearts', s: 'spades' };
const RANK_NAME: Record<string, string> = { T: '10', J: 'J', Q: 'Q', K: 'K', A: 'A' };

/** A card. `ck` is its key on the table (cardanim.ts holeKey / boardKey): the deal, flip, shine and fold motion find it by it. */
export function Card({ c, size = 'md', ck, hi = false, dim = false, neon = false }: { c: string | null; size?: 'sm' | 'md' | 'lg' | 'xl'; ck?: string; hi?: boolean; dim?: boolean; neon?: boolean }) {
  if (!c) return <div class={`card back ${size}`} data-ck={ck} aria-label="card face down"><span class="card-shadow" aria-hidden="true" /><span class="card-lift"><span class="card-sheen" aria-hidden="true" /></span></div>;
  const faceArt = art('card_' + c);
  const r = c[0];
  const s = c[1];
  const red = s === 'h' || s === 'd';
  const rank = RANK_NAME[r] ?? r;
  // A card with image art also carries the app-drawn rank and suits (hidden by default). On compact phone seat cards the
  // image is hidden and the drawn face is shown, because the art would print its rank under 13 px there (app.css).
  return (
    <div class={`card face ${faceArt ? 'img' : ''} ${size} ${red ? 'red' : 'black'}${hi ? ' hi' : ''}${dim ? ' dim' : ''}${neon ? ' neon' : ''}`} data-ck={ck} aria-label={faceArt ? c : `${rank} of ${SUIT_NAME[s]}`} data-card={c}>
      <span class="card-shadow" aria-hidden="true" />
      <span class="card-lift">
      <span class="card-sheen" aria-hidden="true" />
      {faceArt && <img src={faceArt} alt="" draggable={false} />}
      <span class="cr">{rank}</span>
      <span class="cs">{SUIT[s]}</span>
      <span class="cbig">{SUIT[s]}</span>
      </span>
    </div>
  );
}

export function Avatar({ id, size = 40, frame }: { id: string; size?: number; frame?: string }) {
  const url = art(artKey(id));
  const item = ITEM.get(id);
  return (
    <span class="ava" data-frame={frame} data-char={id} style={{ width: size + 'px', height: size + 'px' }}>
      {url ? <img src={url} alt="" draggable={false} /> : <span class="ava-glyph">{item?.glyph ?? '?'}</span>}
    </span>
  );
}

export function ItemArt({ id, cls = '' }: { id: string; cls?: string }) {
  const url = art(artKey(id));
  const item = ITEM.get(id);
  if (!url && item?.slot === 'frame') return <span class={'frame-prev ' + cls} data-frame={id} />;
  return url ? <img class={'item-art ' + cls} src={url} alt="" draggable={false} /> : <span class={'item-glyph ' + cls}>{item?.glyph ?? '?'}</span>;
}

export function Badge() {
  return (
    <span class="badge" title={S.notice}>
      {S.badgeShort}
    </span>
  );
}

export function Modal({ title, onClose, children, wide = false, testid }: { title: string; onClose: () => void; children: ComponentChildren; wide?: boolean; testid?: string }) {
  return (
    <div class="modal-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title} data-testid={testid}>
        <div class="modal-head">
          <h2>{title}</h2>
          <button class="btn ghost icon" onClick={onClose} aria-label={S.close}>
            ✕
          </button>
        </div>
        <div class="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function LegalLinks() {
  return (
    <nav class="legal-links" aria-label={S.legalLinks}>
      <a href="/privacy" data-link>
        {S.privacy}
      </a>
      <a href="/terms" data-link>
        {S.terms}
      </a>
      <a href="/refunds" data-link>
        {S.refunds}
      </a>
    </nav>
  );
}

export function Footer() {
  return (
    <footer class="footer">
      <p>{S.notice}</p>
      <p>{S.noBots}</p>
      <LegalLinks />
    </footer>
  );
}
