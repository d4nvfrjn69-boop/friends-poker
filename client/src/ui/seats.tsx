// Seat pieces of the table: quick-chat bubble, name tag, chip stack, bet pill, opponent seat, empty seat.
// Moved unchanged from Table.tsx in the cleanup round.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { S, fmtChips, shortChips } from '../../../shared/strings.ts';
import { ITEM } from '../../../shared/catalog.ts';
import { send, useStore } from '../store.ts';
import { Card, Avatar, ItemArt } from './bits.tsx';
import { art } from './art.ts';
import { isQuickChatId, quickChatRemainingMs, visibleQuickChat } from '../../../shared/quickchat.ts';
import { SeatTap } from './SeatMenu.tsx';
import { seatPos } from './betpos.ts';
import { measureTable, placeBets, placedBets, betTight, tightClass, MAX_TIGHT, type Pos } from './betlayout.ts';
import { fitTagNames } from './tagfit.ts';
import { dockSeatStacks } from './stackdock.ts';
import { winnersOf, winCards } from './winflash.ts';
import { holeKey } from './cardanim.ts';


/** Quick-chat bubble near the sender's seat. Text comes only from shared/strings.ts; unknown ids render nothing.
 *  Each bubble hides on its own timeout of exactly 6 s (not on the 1 s render tick). Muted and blocked senders are
 *  filtered here at render time, so a bubble already on screen goes away as soon as the viewer mutes or blocks. */
export function QuickChatBubble({ seat, place }: { seat: number; place: 'above' | 'hero' }) {
  const st = useStore();
  const [, setNow] = useState(() => Date.now());
  const newest = st.quickChats.filter((x) => x.seat === seat).slice(-1)[0];
  const newestUid = newest?.uid;
  const newestAt = newest?.at;
  useEffect(() => {
    if (newestAt === undefined) return;
    const left = quickChatRemainingMs(newestAt, Date.now());
    if (left <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), left);
    return () => clearTimeout(timer);
  }, [newestUid, newestAt]);
  const q = visibleQuickChat(st.quickChats, seat, Date.now(), st.muted, st.blocks);
  const seatName = (n: number) => String(st.table?.seats?.[n]?.name ?? '');
  if (!q || !isQuickChatId(q.id)) return null;
  const text = S.quickChat[q.id];
  if (!text) return null;
  return (
    <span key={q.uid} class={'qc-bubble qc-' + place} data-testid="qc-bubble" role="status">
      {text}
      {place === 'above' && q.playerId && <SeatTap playerId={q.playerId} name={seatName(q.seat)} where="bubble" />}
    </span>
  );
}

export function SeatTag({ s, t, me, hideWon, tap, short, brief, stack }: { s: any; t: any; me: boolean; hideWon?: boolean; tap?: boolean; short?: boolean; brief?: boolean; stack?: boolean }) {
  const st = useStore();
  const turnLeft = s.isTurn && t.hand ? t.hand.turnMsLeft : 0;
  const status = !s.connected ? S.offlineTag : s.away ? S.away : s.sittingOut ? S.sittingOut : s.folded ? S.foldedTag : s.allIn ? S.allInTag : null;
  const emote = st.emotes.filter((e) => e.seat === s.seat && Date.now() - e.at < 2500).slice(-1)[0];
  return (
    <div class={'tag' + (s.isTurn ? ' turn' : '') + (s.folded ? ' folded' : '') + (s.won ? ' won' : '') + (winnersOf(t).has(s.seat) ? ' neon' : '')} data-testid={`seat-${s.seat}`} data-name={s.name}>
      <Avatar id={s.avatar} size={30} frame={s.frame} />
      <div class="tag-text">
        <div class="tag-name">{s.name}</div>
        <div class="tag-chips" data-testid={`stack-${s.seat}`}>
          {brief ? shortChips(s.stack) + ' ' + S.chips : short ? fmtChips(s.stack) + ' ' + S.chips : S.roomChips(s.stack)}
        </div>
      </div>
      {me && <span class="tag-you" data-testid="you-badge">{S.you}</span>}
      {s.playerId != null && s.playerId === t.hostId && <span class="tag-host" data-testid={'seat-host-' + s.seat}>{S.host}</span>}
      {t.button === s.seat && <span class="dealer-btn">{S.dealer}</span>}
      {status && <span class={'tag-status' + (s.allIn ? ' allin' : '')}>{status}</span>}
      {s.isTurn && turnLeft > 0 && <span key={`${t.handNo}-${t.hand?.toAct}-${t.hand?.street}`} class="timer" style={{ animationDuration: `${turnLeft}ms`, width: `${(100 * turnLeft) / t.hand.turnMs}%` }} />}
      {s.odds && (
        <span class="odds" data-testid={`odds-${s.seat}`}>
          {S.oddsLine(s.odds.equity)}
        </span>
      )}
      {s.won > 0 && !hideWon && <span class="won-pill">+{fmtChips(s.won)}</span>}
      {emote && (
        <span key={emote.id} class="emote-float" data-testid="emote-float">
          <ItemArt id={emote.item} />
        </span>
      )}
      {tap && <SeatTap playerId={s.playerId} name={s.name} where="tag" />}
    </div>
  );
}


// Checklist #37: a physical chip stack on the felt in front of every seat, with a chip-count badge.
// Checklist #37: a physical chip stack docked to the seat's name tag on its outer side (away from the table centre).
// The count badge is the tag's own "N chips" line.
// Drawn from the single chip image (which follows the cartoon style), one chip per level, so the height shows the stack size
// (stackLevels, in big blinds). stackdock.ts places it on the felt in front of its seat.
export function stackLevels(stack: number, bigBlind: number): number {
  if (!(stack > 0)) return 0;
  const bb = bigBlind > 0 ? bigBlind : 1;
  const n = stack / bb;
  return n < 10 ? 1 : n < 30 ? 2 : n < 80 ? 3 : n < 200 ? 4 : 5;
}
export function SeatStack({ s, t }: { s: any; t: any }) {
  if (!s || s.stack == null || !art('chip_pink')) return null;
  const levels = stackLevels(s.stack, Number(t?.settings?.bigBlind));
  return (
    <span class={'seat-stack' + (levels === 0 ? ' empty' : '')} data-testid={'seat-stack-' + s.seat} data-seat={s.seat} data-levels={levels} aria-hidden="true">
      {Array.from({ length: Math.max(1, levels) }, (_, i) => <img key={i} src={art('chip_pink')} alt="" draggable={false} style={{ '--i': i } as any} />)}
    </span>
  );
}

export function Bet({ s, pos }: { s: any; pos: Pos | undefined }) {
  if (!s.committed) return null;
  // until the table has been measured the pill is in the document (so it can be measured) but not shown
  const style = pos ? { left: pos.x + 'px', top: pos.y + 'px' } : { left: '0px', top: '0px', visibility: 'hidden' };
  return (
    <div class={'bet' + tightClass(s.seat)} style={style} data-testid={`bet-${s.seat}`}>
      <img class="chip-img" src={art('chip_pink')} alt="" />
      <span>{fmtChips(s.committed)}</span>
    </div>
  );
}

/** Where every bet pill goes: measured from the real boxes on the table after every render (see betlayout.ts), before the browser paints. */
export function useBetLayout(stage: HTMLElement | null) {
  const [pos, setPos] = useState<Map<number, Pos>>(new Map());
  const [, setTight] = useState<Map<number, number>>(new Map());
  const [, bump] = useState(0);
  const key = useRef('');
  useEffect(() => {
    const el = stage;
    if (!el) return;
    let raf = 0;
    const again = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => bump((n) => n + 1)); };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(again) : null;
    ro?.observe(el);
    el.addEventListener('animationend', again); // cards and pills that were mid-deal when measured
    window.addEventListener('resize', again);
    return () => { ro?.disconnect(); el.removeEventListener('animationend', again); window.removeEventListener('resize', again); cancelAnimationFrame(raf); };
  }, [stage]);
  useLayoutEffect(() => {
    const el = stage;
    if (!el) return;
    const lone = { x: 0, y: 0, w: 1, h: 1 };
    const pillEls = () => [...el.querySelectorAll<HTMLElement>('.bet:not(.bet-ghost)')];
    const setLevel = (e: HTMLElement, lvl: number) => {
      e.classList.remove('bet-tight-1', 'bet-tight-2', 'bet-tight-3', 'bet-tight-4');
      if (lvl > 0) e.classList.add(`bet-tight-${lvl}`);
    };
    // Compact phone seats start below the Sit & Go status bar (if there is one): keep its height free at the top of the stage.
    const bar = el.closest('.table-screen.compact') ? el.querySelector<HTMLElement>('.sng-bar') : null;
    const free = bar ? Math.ceil(bar.getBoundingClientRect().bottom - el.getBoundingClientRect().top) + 2 : 0;
    if (el.style.getPropertyValue('--compact-top') !== free + 'px') el.style.setProperty('--compact-top', free + 'px');
    // Start every pass from the normal pill size, so a slimmer pill is only used while it is needed (never sticky).
    el.classList.remove('bet-tight');
    for (const e of pillEls()) setLevel(e, 0);
    const levels = new Map<number, number>();
    const seatOfEl = (e: HTMLElement) => Number((e.dataset.testid ?? '').replace('bet-', ''));
    let res: { pos: Map<number, Pos>; tighten: number[] } = { pos: new Map(), tighten: [] };
    // compact rows that do not fit: make the pills of THAT row slimmer, one level at a time, and measure again (all before paint)
    for (let round = 0; round <= MAX_TIGHT * 2 + 1; round++) {
      const m = measureTable(el);
      lone.x = m.stage.w / 2; lone.y = m.stage.h / 2; lone.w = 1; lone.h = 1;
      const seatBoxes = [...m.boxes].map(([seat, box]) => ({ seat, box }));
      const bets = m.pills.map((p) => ({ ...p, from: m.boxes.get(p.seat) ?? m.seats.get(p.seat) ?? lone, col: m.cols.get(p.seat) }));
      res = placeBets(m.stage, m.obstacles, m.pot, bets, 3, seatBoxes, true);
      const canRaise = res.tighten.filter((seat) => (levels.get(seat) ?? 0) < MAX_TIGHT);
      if (canRaise.length === 0) {
        if (res.tighten.length) res = placeBets(m.stage, m.obstacles, m.pot, bets, 3, seatBoxes, false); // slimmest already: last resort, line-to-pot
        break;
      }
      for (const seat of canRaise) levels.set(seat, (levels.get(seat) ?? 0) + 1);
      for (const e of pillEls()) setLevel(e, levels.get(seatOfEl(e)) ?? 0);
    }
    const next = res.pos;
    betTight.clear();
    for (const [seat, l] of levels) if (l > 0) betTight.set(seat, l);
    const k = JSON.stringify([[...next], [...levels]]);
    if (k === key.current) return;
    key.current = k;
    placedBets.clear();
    for (const [seat, p] of next) placedBets.set(seat, { left: p.x + 'px', top: p.y + 'px' });
    setPos(next);
    setTight(new Map(betTight)); // re-render so the pills (and the chip-slide ghosts) get their slim class from React, not only from the DOM
  });
  return pos;
}

/** Checklist #37: dock the chip stacks on their tags after the bets are placed (runs after every render and on resize). */
export function useStackDock(stage: HTMLElement | null, dep: unknown) {
  useLayoutEffect(() => {
    if (stage) { fitTagNames(stage); dockSeatStacks(stage); }
  });
  useEffect(() => {
    if (!stage) return;
    let raf = 0;
    const again = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { fitTagNames(stage); dockSeatStacks(stage); }); };
    window.addEventListener('resize', again);
    stage.addEventListener('animationend', again);
    return () => { window.removeEventListener('resize', again); stage.removeEventListener('animationend', again); cancelAnimationFrame(raf); };
  }, [stage]);
  void dep;
}


export function OpponentSeat({ s, k, n, t, portrait, sp }: { s: any; k: number; n: number; t: any; portrait: boolean; sp: boolean }) {
  const p = seatPos(k, n, portrait, sp);
  const top = p.y < 50;
  return (
    <div class={'seat' + (top ? ' top' : ' low') + (p.compact ? ' compact' : p.y < 20 ? ' apex' : '') + (p.x < 50 ? ' side-left' : ' side-right') + (s.folded ? ' folded' : '')} style={p.style}>
      <QuickChatBubble seat={s.seat} place="above" />
      <div class="bust" data-frame={s.frame}>
        {art(s.avatar) ? <img src={art(s.avatar)} alt="" draggable={false} /> : <span class="ava-glyph">{ITEM.get(s.avatar)?.glyph}</span>}
        <SeatTap playerId={s.playerId} name={s.name} where="portrait" />
      </div>
      <div class="seat-cards">
        {s.cards ? s.cards.map((c: string, i: number) => <Card c={c} size="sm" key={c} ck={holeKey(s.seat, i)} hi={!!s.bestCards?.includes(c)} neon={!!winCards(t).hole.get(s.seat)?.has(c)} />) : s.hasCards ? [<Card c={null} size="sm" key="a" ck={holeKey(s.seat, 0)} />, <Card c={null} size="sm" key="b" ck={holeKey(s.seat, 1)} />] : null}
      </div>
      <SeatTag s={s} t={t} me={false} hideWon tap short={p.compact || p.dense} brief={p.compact} />
      <SeatStack s={s} t={t} />
      {s.won > 0 && <span class="won-pill seat-won">+{fmtChips(s.won)}</span>}
    </div>
  );
}

export function EmptySeat({ i, k, n, t, portrait, sp }: { i: number; k: number; n: number; t: any; portrait: boolean; sp: boolean }) {
  const p = seatPos(k, n, portrait, sp);
  const canSit = !t.me.seated && i < t.settings.maxSeats && (!t.sng || t.sng.status === 'registering');
  return (
    <div class="seat empty" style={p.style}>
      {canSit ? (
        <button class="btn sit" data-testid={`sit-${i}`} onClick={() => send({ t: 'sit', seat: i })}>
          {S.sitHere}
        </button>
      ) : (
        <span class="empty-ring" aria-label={S.emptySeat} />
      )}
    </div>
  );
}
