import { createContext } from 'preact';
import { useContext, useEffect } from 'preact/hooks';
import { S } from '../../../shared/strings.ts';
import { send, useStore, toggleMute } from '../store.ts';

/** Which opponent's seat menu (Mute / Block) is open, by player id. One menu at a time. */
export const SeatMenuCtx = createContext<{ open: string | null; setOpen: (id: string | null) => void }>({ open: null, setOpen: () => {} });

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
      onClick={(e) => {
        e.stopPropagation();
        menu.setOpen(menu.open === playerId ? null : playerId);
      }}
    />
  );
}

/** Small menu with Mute/Unmute and Block/Unblock. Reuses the existing local mute (toggleMute) and the block message. */
export function SeatMenu({ playerId, name }: { playerId: string; name: string }) {
  const menu = useContext(SeatMenuCtx);
  const st = useStore();
  const open = menu.open === playerId;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && menu.setOpen(null);
    const onDown = (e: Event) => {
      const el = e.target as Element | null;
      if (el && (el.closest('.seat-menu') || el.closest('.seat-tap'))) return;
      menu.setOpen(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);
  if (!open) return null;
  const muted = st.muted.includes(playerId);
  const blocked = st.blocks.includes(playerId);
  return (
    <div class="seat-menu" role="menu" aria-label={S.seatMenu.open(name)} data-testid="seat-menu">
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
