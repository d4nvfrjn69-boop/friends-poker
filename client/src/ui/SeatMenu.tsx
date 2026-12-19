import { createContext } from 'preact';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { S } from '../../../shared/strings.ts';
import { send, useStore, toggleMute } from '../store.ts';

/** The seat whose menu is open: its player and the seat's element, measured again whenever the menu is placed (rotation, resize). */
export interface SeatMenuInfo {
  id: string;
  name: string;
  anchor: HTMLElement;
}

/** Which opponent's seat menu (Mute / Block) is open, by player id. One menu at a time. The menu itself is drawn by SeatMenuLayer. */
export const SeatMenuCtx = createContext<{ open: string | null; info: SeatMenuInfo | null; setOpen: (id: string | null, info?: Omit<SeatMenuInfo, 'id'>) => void }>({
  open: null,
  info: null,
  setOpen: () => {},
});

/** Tap target on an opponent's portrait, name tag or quick-chat bubble: opens the small Mute / Block menu.
 *  It is a transparent overlay button, so the seat layout does not change. Never shown for your own seat. */
export function SeatTap({ playerId, name, where }: { playerId: string; name: string; where: 'portrait' | 'tag' | 'bubble' }) {
  const menu = useContext(SeatMenuCtx);
  const st = useStore();
  if (!playerId || playerId === st.me?.id) return null;
  return (
    <button
      type="button"
      class={'seat-tap seat-tap-' + where}
      data-testid={`seat-tap-${where}`}
      aria-label={S.seatMenu.open(name)}
      aria-haspopup="menu"
      aria-expanded={menu.open === playerId}
      tabIndex={where === 'tag' ? -1 : undefined}
      aria-hidden={where === 'tag' ? 'true' : undefined}
      onClick={(e) => {
        e.stopPropagation();
        if (menu.open === playerId) return menu.setOpen(null);
        const btn = e.currentTarget as HTMLElement;
        menu.setOpen(playerId, { name, anchor: (btn.closest('.seat') as HTMLElement | null) ?? btn });
      }}
    />
  );
}

const EDGE = 8; // px kept free at every screen edge
const GAP = 4; // px between the seat and its menu

/** Small menu with Mute/Unmute and Block/Unblock. Reuses the existing local mute (toggleMute) and the block message.
 *  Drawn ONCE, in a top-level fixed layer outside the table's stacking contexts (so no seat, portrait, tag, board, top bar or bottom
 *  bar can cover it), placed next to the tapped seat (below it, above it when there is no room) and clamped to the screen. */
export function SeatMenuLayer() {
  const menu = useContext(SeatMenuCtx);
  const st = useStore();
  const info = menu.info;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [tick, setTick] = useState(0); // bumped on resize / rotation so the menu follows its seat
  useLayoutEffect(() => {
    const el = ref.current;
    if (!info || !el) return setPos(null);
    if (!info.anchor.isConnected) return menu.setOpen(null); // the seat is gone
    const a = info.anchor.getBoundingClientRect();
    const rect = { x: a.left, y: a.top, w: a.width, h: a.height };
    const m = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
    const left = clamp(rect.x + rect.w / 2 - m.width / 2, EDGE, vw - m.width - EDGE);
    let top = rect.y + rect.h + GAP;
    if (top + m.height > vh - EDGE) top = rect.y - m.height - GAP;
    setPos({ left, top: clamp(top, EDGE, vh - m.height - EDGE) });
  }, [info, tick]);
  const open = menu.open;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && menu.setOpen(null);
    const onDown = (e: Event) => {
      const el = e.target as Element | null;
      if (el && (el.closest('.seat-menu') || el.closest('.seat-tap'))) return;
      menu.setOpen(null);
    };
    const onResize = () => setTick((n) => n + 1);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);
  if (!info) return null;
  const { id: playerId, name } = info;
  const muted = st.muted.includes(playerId);
  const blocked = st.blocks.includes(playerId);
  return (
    <div
      ref={ref}
      class="seat-menu"
      role="menu"
      aria-label={S.seatMenu.open(name)}
      data-testid="seat-menu"
      style={{ left: (pos?.left ?? 0) + 'px', top: (pos?.top ?? 0) + 'px', visibility: pos ? 'visible' : 'hidden' }}
    >
      <div class="seat-menu-name">{name}</div>
      <button type="button" role="menuitem" class="btn small" data-testid="seat-menu-mute" onClick={() => (toggleMute(playerId), menu.setOpen(null))}>
        {muted ? S.unmute : S.mute}
      </button>
      <button
        type="button"
        role="menuitem"
        class="btn small"
        data-testid="seat-menu-block"
        onClick={() => (send({ t: 'block', playerId, on: !blocked }), menu.setOpen(null))}
      >
        {blocked ? S.unblock : S.block}
      </button>
    </div>
  );
}
