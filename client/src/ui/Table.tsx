import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { S, fmtChips, shortChips } from '../../../shared/strings.ts';
import { ITEM } from '../../../shared/catalog.ts';
import { send, useStore, navigate, set } from '../store.ts';
import { Card, Avatar, Badge, ItemArt } from './bits.tsx';
import { art, lookVars, useArt } from './art.ts';
import { QUICK_CHAT_IDS, isQuickChatId, quickChatRemainingMs, visibleQuickChat } from '../../../shared/quickchat.ts';
import { ChatPanel } from './Chat.tsx';
import { SeatMenuCtx, SeatTap, SeatMenuLayer, type SeatMenuInfo } from './SeatMenu.tsx';
import { VerifyPanel } from './Verify.tsx';
import { HostPanel, InvitePanel } from './Host.tsx';
import { HistoryPanel } from './History.tsx';
import { SupportPanel } from './Screens.tsx';
import { SitGoBar, SitGoFinish } from './SitGo.tsx';
import { seatPos, compactSeats, denseSeats, ringFor } from './betpos.ts';
import { fitTagNames } from './tagfit.ts';
import { dockSeatStacks } from './stackdock.ts';
import { measureTable, placeBets, placedBets, betTight, tightClass, MAX_TIGHT, type Pos } from './betlayout.ts';
import { sliderLabels } from './slider.ts';
import { useChipSlide, SlideGhosts } from './chipslide.tsx';
import { winnersOf, winCards, usePulse } from './winflash.ts';
import { useCardAnim, holeKey, boardKey } from './cardanim.ts';

type Panel = null | 'menu' | 'chat' | 'verify' | 'host' | 'invite' | 'history' | 'support';

function usePortrait() {
  const q = () => window.innerHeight > window.innerWidth;
  const [p, setP] = useState(q());
  useEffect(() => {
    const f = () => setP(q());
    window.addEventListener('resize', f);
    window.addEventListener('orientationchange', f);
    // Hardening (CI run 49396045327 job 8: a 390x844 phone stayed on the landscape layout, bet pills off screen): a missed
    // or late resize event must not leave the old orientation. Also listen to the orientation media query and to size
    // changes of the root element, and re-check every second.
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(orientation: portrait)') : null;
    mq?.addEventListener?.('change', f);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(f) : null;
    ro?.observe(document.documentElement);
    const iv = window.setInterval(f, 1000);
    f(); // a resize / rotation between the first render and this effect would otherwise be missed for good (the page stayed in the old layout)
    return () => {
      window.removeEventListener('resize', f);
      window.removeEventListener('orientationchange', f);
      mq?.removeEventListener?.('change', f);
      ro?.disconnect();
      window.clearInterval(iv);
    };
  }, []);
  // Every render (including the 1 s tick) uses the orientation measured now, from the same viewport size the bet layout
  // measures, so the class and the pill positions cannot disagree for longer than one render.
  const now = q();
  if (now !== p) queueMicrotask(() => setP(q()));
  return now;
}

/** Quick-chat bubble near the sender's seat. Text comes only from shared/strings.ts; unknown ids render nothing.
 *  Each bubble hides on its own timeout of exactly 6 s (not on the 1 s render tick). Muted and blocked senders are
 *  filtered here at render time, so a bubble already on screen goes away as soon as the viewer mutes or blocks. */
function QuickChatBubble({ seat, place }: { seat: number; place: 'above' | 'hero' }) {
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

function SeatTag({ s, t, me, hideWon, tap, short, brief, stack }: { s: any; t: any; me: boolean; hideWon?: boolean; tap?: boolean; short?: boolean; brief?: boolean; stack?: boolean }) {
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
function SeatStack({ s, t }: { s: any; t: any }) {
  if (!s || s.stack == null || !art('chip_pink')) return null;
  const levels = stackLevels(s.stack, Number(t?.settings?.bigBlind));
  return (
    <span class={'seat-stack' + (levels === 0 ? ' empty' : '')} data-testid={'seat-stack-' + s.seat} data-seat={s.seat} data-levels={levels} aria-hidden="true">
      {Array.from({ length: Math.max(1, levels) }, (_, i) => <img key={i} src={art('chip_pink')} alt="" draggable={false} style={{ '--i': i } as any} />)}
    </span>
  );
}

function Bet({ s, pos }: { s: any; pos: Pos | undefined }) {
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
function useBetLayout(stage: HTMLElement | null) {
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
function useStackDock(stage: HTMLElement | null, dep: unknown) {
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


function OpponentSeat({ s, k, n, t, portrait, sp }: { s: any; k: number; n: number; t: any; portrait: boolean; sp: boolean }) {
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

function EmptySeat({ i, k, n, t, portrait, sp }: { i: number; k: number; n: number; t: any; portrait: boolean; sp: boolean }) {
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

function potFrac(t: any, frac: number) {
  const L = t.me.legal;
  const h = t.hand;
  const want = Math.round(h.currentBet + frac * (h.potTotal + L.callAmount));
  return Math.max(L.minRaiseTo, Math.min(L.maxRaiseTo, want));
}

function ActionBar({ t }: { t: any }) {
  const L = t.me.legal;
  const myTurn = !!L && t.hand?.toAct === t.me.seat;
  const [amt, setAmt] = useState(0);
  const key = `${t.handNo}-${t.hand?.street}-${t.hand?.currentBet}`;
  useEffect(() => {
    if (L?.canRaise) setAmt(L.minRaiseTo);
  }, [key, myTurn]);
  if (!myTurn) {
    const s = t.seats[t.me.seat];
    if (t.sng) {
      // Sit & Go: no re-entry, no sit-out. Before the start you may give up your seat (the entry returns).
      return <div class="action-bar waiting">{t.sng.status === 'registering' && (
        <button class="btn ghost" data-testid="stand" onClick={() => send({ t: 'stand' })}>
          {S.standUp}
        </button>
      )}</div>;
    }
    return (
      <div class="action-bar waiting">
        {t.me.busted ? (
          <button class="btn primary" data-testid="rebuy" onClick={() => send({ t: 'rebuy' })}>
            {S.rebuy(t.settings.startingStack)}
          </button>
        ) : t.me.sittingOut ? (
          <button class="btn" data-testid="im-back" onClick={() => send({ t: 'sitOut', out: false })}>
            {S.imBack}
          </button>
        ) : (
          s && (
            <button class="btn ghost" onClick={() => send({ t: 'sitOut', out: true })}>
              {S.sitOut}
            </button>
          )
        )}
        <button class="btn ghost" data-testid="stand" onClick={() => send({ t: 'stand' })}>
          {S.standUp}
        </button>
      </div>
    );
  }
  const act = (action: string, amount?: number) => send({ t: 'act', action, amount, hand: t.handNo });
  const clamp = (v: number) => Math.max(L.minRaiseTo, Math.min(L.maxRaiseTo, Math.round(v)));
  const step = t.settings.bigBlind;
  const isBet = t.hand.currentBet === 0;
  const labels = sliderLabels(L.minRaiseTo, amt, L.maxRaiseTo);
  return (
    <div class="action-bar" data-testid="action-bar">
      {L.canRaise && (
        <div class="raise-box">
          <div class="quick">
            <button class="btn chip-btn" data-testid="half-pot" onClick={() => setAmt(potFrac(t, 0.5))}>
              {S.halfPot}
            </button>
            <button class="btn chip-btn" data-testid="pot" onClick={() => setAmt(potFrac(t, 1))}>
              {S.fullPot}
            </button>
            <button class="btn chip-btn" data-testid="max" onClick={() => setAmt(L.maxRaiseTo)}>
              {S.allIn}
            </button>
          </div>
          <div class="slider-row">
            <button class="btn icon" aria-label={S.minus} onClick={() => setAmt(clamp(amt - step))}>
              −
            </button>
            <div class="slider-wrap">
              <input type="range" min={L.minRaiseTo} max={L.maxRaiseTo} step={1} value={amt} data-testid="raise-slider" aria-label={S.raise} disabled={labels.single} onInput={(e) => setAmt(clamp(Number((e.target as HTMLInputElement).value)))} />
              <div class={'slider-labels' + (labels.single ? ' single' : '')} data-testid="slider-labels">
                {labels.min != null && <span data-testid="slider-min">{S.minMax(labels.min)}</span>}
                <span class="amt" data-testid="raise-amount">
                  {S.minMax(labels.amt)}
                </span>
                {labels.max != null && <span data-testid="slider-max">{S.minMax(labels.max)}</span>}
              </div>
            </div>
            <button class="btn icon" aria-label={S.plus} onClick={() => setAmt(clamp(amt + step))}>
              +
            </button>
          </div>
        </div>
      )}
      <div class="act-row">
        <button class="btn act fold" data-testid="fold" onClick={() => act('fold')}>
          {S.fold}
        </button>
        {L.canCheck ? (
          <button class="btn act check" data-testid="check" onClick={() => act('check')}>
            {S.check}
          </button>
        ) : (
          <button class="btn act check" data-testid="call" disabled={!L.canCall} onClick={() => act('call')}>
            {S.call(L.callAmount)}
          </button>
        )}
        {L.canRaise && (
          <button class="btn act raise" data-testid="raise" onClick={() => act('raise', amt)}>
            {amt === L.maxRaiseTo ? S.allIn : isBet ? S.betN(amt) : S.raiseTo(amt)}
          </button>
        )}
      </div>
    </div>
  );
}

/** What one winner of one pot was actually awarded: the server's per-winner share of that pot (result.pots[].shares, engine
 *  PotResult.shares, odd chips included). Only if a view has no shares (older server) is the pot split evenly. */
function awardOf(p: any, w: number): number {
  const s = p.shares?.[w];
  return typeof s === 'number' ? s : Math.floor(p.amount / p.winners.length);
}

function ResultBanner({ t }: { t: any }) {
  const r = t.result;
  if (!r) return null;
  const name = (seat: number) => t.seats[seat]?.name ?? '?';
  return (
    <div class="result" data-testid="result">
      {r.pots.map((p: any, i: number) =>
        p.uncalled ? (
          <div key={i}>{S.uncalledBack(name(p.winners[0]), p.amount)}</div>
        ) : (
          <div key={i}>
            {r.pots.filter((x: any) => !x.uncalled).length > 1 ? S.sidePot(i) + ': ' : ''}
            {p.winners.length > 1 ? S.splitPot + ' · ' : ''}
            {p.winners.map((w: number) => S.wins(name(w), awardOf(p, w), p.handKey ? S.hands[p.handKey] : null)).join(' · ')}
          </div>
        ),
      )}
    </div>
  );
}

function Hero({ t }: { t: any }) {
  const s = t.seats[t.me.seat];
  if (!s) return null;
  return (
    <div class="hero">
      <img class="hero-back" src={art('player_back')} alt="" draggable={false} />
      <div class="hero-cards" data-testid="my-cards">
        {s.cards?.map((c: string, i: number) => <Card c={c} size="xl" key={c} ck={holeKey(s.seat, i)} hi={!!s.bestCards?.includes(c)} neon={!!winCards(t).hole.get(s.seat)?.has(c)} />)}
      </div>
      <div class="hero-tag">
        <QuickChatBubble seat={s.seat} place="hero" />
        <SeatTag s={s} t={t} me={true} />
      </div>
      <SeatStack s={s} t={t} />
    </div>
  );
}

function EmoteBar({ owned }: { owned: string[] }) {
  const [open, setOpen] = useState(false);
  const emotes = owned.filter((id) => ITEM.get(id)?.slot === 'emote');
  return (
    <div class="emote-bar">
      <button class="btn icon round" data-testid="emote-toggle" aria-label={S.reactions} onClick={() => setOpen(!open)}>
        ☺
      </button>
      {open && (
        <div class="emote-pop">
          {emotes.map((id) => (
            <button
              key={id}
              class="btn icon emote-btn"
              data-testid={`emote-${id}`}
              aria-label={S.items[id]}
              onClick={() => {
                send({ t: 'emote', item: id });
                setOpen(false);
              }}
            >
              <ItemArt id={id} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Quick-chat button: opens the fixed phrase list. Sends the phrase id only (no free text). */
function QuickChatBar() {
  const [open, setOpen] = useState(false);
  return (
    <div class="qc-bar">
      <button class="btn icon round" data-testid="qc-toggle" aria-label={S.quickChatTitle} aria-expanded={open} onClick={() => setOpen(!open)}>
        ❝
      </button>
      {open && (
        <div class="qc-pop" data-testid="qc-pop" role="menu" aria-label={S.quickChatTitle}>
          {QUICK_CHAT_IDS.map((id) => (
            <button
              key={id}
              class="btn qc-phrase"
              role="menuitem"
              data-testid={`qc-${id}`}
              onClick={() => {
                send({ t: 'quickChat', id });
                setOpen(false);
              }}
            >
              {S.quickChat[id]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function TableScreen() {
  const st = useStore();
  const t = st.table;
  const portrait = usePortrait();
  const [stageEl, setStageEl] = useState<HTMLElement | null>(null);
  const slide = useChipSlide(t, portrait);
  const betPos = useBetLayout(stageEl);
  useStackDock(stageEl, betPos);
  const pulse = usePulse(t, st.tableFresh);
  useCardAnim(t, st.tableFresh, st.conn === 'open', portrait, stageEl, st.me?.locker?.equipped?.moves === 'moves_spin');
  const [panel, setPanel] = useState<Panel>(null);
  const [seatMenu, setSeatMenu] = useState<SeatMenuInfo | null>(null);
  const [, tick] = useState(0);
  const [sngClosed, setSngClosed] = useState('');
  useEffect(() => {
    const i = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(i);
  }, []);
  const eq = st.me?.locker?.equipped ?? {};
  const felt = st.previewFelt ?? eq.felt ?? 'felt_neon';
  useArt(); // re-render when the style switcher swaps art, so the table scene follows the chosen style
  const vars = lookVars(felt, eq.cardback ?? 'cardback_neon');
  if (!t) return <div class="center-msg">{st.conn === 'open' ? S.connecting : S.reconnecting}</div>;
  const n = t.seats.length;
  const base = t.me.seat >= 0 ? t.me.seat : 0;
  const ringN = Math.max(t.me.seat >= 0 ? t.seats.filter(Boolean).length : n + 1, 2); // players on the ring, you included (the count the seats are laid out with)
  const h = t.hand;
  const unread = st.chat.length;
  const status = t.sng
    ? t.sng.status === 'registering'
      ? S.sng.registering(t.seatedCount, t.sng.seats)
      : null
    : !h || !h.live ? (!t.running ? (t.isHost ? null : S.waitingHost) : t.seatedCount < 2 ? S.waitingPlayers : null) : null;
  return (
    <SeatMenuCtx.Provider value={{ open: seatMenu?.id ?? null, info: seatMenu, setOpen: (id, info) => setSeatMenu(id && info ? { id, ...info } : null) }}>
    <div class={'table-screen' + (portrait ? ' portrait' : ' landscape') + (compactSeats(ringN, portrait) ? ' compact' : '') + (denseSeats(ringN, portrait) ? ' dense' : '') + (art('bg_' + felt) ? ' has-scene' : '') + (pulse ? ' flash-pulse' : '')} data-ring={ringN} data-felt={felt} data-moves={eq.moves} data-emote-count={st.emotesSeen} data-last-emote={st.lastEmote ?? ''} style={vars as any}>
      <header class="topbar">
        <button class="btn icon round" data-testid="menu" aria-label={S.menu} onClick={() => setPanel('menu')}>
          ☰
        </button>
        <div class="tb-title">
          <div class="tb-name" data-testid="table-name">
            {t.name}
          </div>
        </div>
        <span class="pill blinds tb-blinds" data-testid="blinds">
          {S.blindsPill(t.settings.smallBlind, t.settings.bigBlind)}
        </span>
        <div class="tb-right">
          <button class="btn icon round shield" data-testid="verify-open" aria-label={S.verify} onClick={() => setPanel('verify')}>
            🛡
          </button>
          <button class="btn icon round" data-testid="chat-open" aria-label={S.chat} onClick={() => setPanel('chat')}>
            💬{unread > 0 && <span class="dot" />}
          </button>
        </div>
        <span class="tb-badge">
          <Badge />
        </span>
      </header>
      {st.conn !== 'open' && <div class="conn-banner">{S.reconnecting}</div>}
      <div class="stage" ref={setStageEl}>
        <div class="scene-layer" aria-hidden="true">
          {/* Phone layout B: perspective table, narrow at the far rim, wide at the near rim. Decorative only. */}
          <svg class="ptable" viewBox="0 0 390 620" preserveAspectRatio="none" focusable="false">
            <defs>
              <linearGradient id="pt-rim" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style="stop-color: var(--rim-1, #4a2472)" />
                <stop offset=".55" style="stop-color: var(--rim-1, #341452)" />
                <stop offset="1" style="stop-color: var(--rim-2, #7a45aa)" />
              </linearGradient>
              <radialGradient id="pt-felt" cx="50%" cy="22%" r="85%">
                <stop offset="0" style="stop-color: var(--felt-1, #5a25a0)" />
                <stop offset=".6" style="stop-color: var(--felt-2, #3b1477)" />
                <stop offset="1" style="stop-color: var(--felt-3, #240a4c)" />
              </radialGradient>
              <linearGradient id="pt-neon" x1="0" x2="1">
                <stop offset="0" stop-color="#ff3fae" />
                <stop offset=".5" stop-color="#8a5cff" />
                <stop offset="1" stop-color="#3ad1ff" />
              </linearGradient>
              <filter id="pt-glow" x="-10%" y="-50%" width="120%" height="200%">
                <feGaussianBlur stdDeviation="7" />
              </filter>
            </defs>
            <path d="M105 14 C 160 4, 230 4, 285 14 C 330 24, 388 300, 386 490 C 385 570, 320 608, 195 610 C 70 608, 5 570, 4 490 C 2 300, 60 24, 105 14 Z" fill="url(#pt-rim)" />
            <path d="M110 28 C 162 19, 228 19, 280 28 C 320 38, 374 302, 372 486 C 371 556, 312 590, 195 592 C 78 590, 19 556, 18 486 C 16 302, 70 38, 110 28 Z" style="fill: var(--felt-3, #1c0936)" />
            <path d="M114 40 C 164 32, 226 32, 276 40 C 312 50, 362 304, 360 482 C 359 546, 306 576, 195 578 C 84 576, 31 546, 30 482 C 28 304, 78 50, 114 40 Z" fill="url(#pt-felt)" />
            <path d="M22 548 C 70 604, 320 604, 368 548" fill="none" stroke="url(#pt-neon)" stroke-width="9" filter="url(#pt-glow)" />
          </svg>
        </div>
      <div class="felt-wrap">
          <div class="felt">
            <div class="felt-logo">{S.appName}</div>
          </div>
        </div>
        <div class="center">
          {h && (h.potTotal > 0 || h.pot > 0) && (
            <div class={'pill pot' + (fmtChips(h.potTotal).length >= 5 ? ' pot-long' : '')} data-testid="pot">
              <img class="chip-img" src={art('chips_stack')} alt="" />
              {S.potN(h.live ? h.potTotal : h.potTotal)}
            </div>
          )}
          <div class="board" data-testid="board">
            {h?.board.map((c: string, i: number) => <Card c={c} size="md" key={c} ck={boardKey(i)} neon={winCards(t).board.has(c)} />)}
            {h && Array.from({ length: Math.max(0, 5 - h.board.length) }).map((_, i) => <div class="card slot md" key={'s' + i} />)}
          </div>
          {h?.odds && <div class="odds-method">{h.odds.method === 'exact' ? `${S.oddsTitle} · ${S.oddsExact}` : `${S.oddsTitle} · ${S.oddsMc(h.odds.precision)}`}</div>}
          <ResultBanner t={t} />
          {status && <div class="status">{status}</div>}
          {!t.sng && !h?.live && t.isHost && !t.running && (
            <button class="btn primary" data-testid="deal" onClick={() => send({ t: 'run', on: true })}>
              {S.deal}
            </button>
          )}
        </div>
        {(() => {
          // Seated: show only players, spread evenly with you at the bottom (3D camera view).
          // Watching: show every seat so you can pick one.
          const seated = t.me.seat >= 0;
          const order: number[] = [];
          for (let d = 0; d < n; d++) {
            const i = (base + d) % n;
            if (!seated || t.seats[i]) order.push(i);
          }
          const m = Math.max(order.length, 2);
          return order.map((i, k0) => {
            const { k, m: mm, special } = ringFor(k0, m, seated, portrait);
            const s = t.seats[i];
            if (s && seated && i === t.me.seat) return <Bet key={'b' + i} s={s} pos={betPos.get(s.seat)} />;
            return s ? (
              [<OpponentSeat key={'s' + i} s={s} k={k} n={mm} t={t} portrait={portrait} sp={special} />, <Bet key={'b' + i} s={s} pos={betPos.get(s.seat)} />]
            ) : (
              <EmptySeat key={'e' + i} i={i} k={k} n={mm} t={t} portrait={portrait} sp={special} />
            );
          });
        })()}
        <SlideGhosts ghosts={slide.ghosts} drop={slide.drop} />
        {t.sng && <SitGoBar t={t} />}
        {t.me.seat >= 0 && <Hero t={t} />}
        {t.me.seat < 0 && <div class="spectate">{S.spectating}</div>}
      </div>
      <div class="bottom">
        {t.me.seat >= 0 && <EmoteBar owned={st.me?.locker?.owned ?? []} />}
        {t.me.seat >= 0 && <QuickChatBar />}
        {t.me.seat >= 0 && <ActionBar t={t} />}
      </div>
      {panel === 'menu' && (
        <div class="drawer-back" onClick={(e) => e.target === e.currentTarget && setPanel(null)}>
          <nav class="drawer" data-testid="drawer">
            <button class="btn ghost wide" onClick={() => navigate('/')}>
              {S.back}
            </button>
            {t.isHost && (
              <button class="btn ghost wide" data-testid="invite-open" onClick={() => setPanel('invite')}>
                {S.invite}
              </button>
            )}
            {t.isHost && (
              <button class="btn ghost wide" data-testid="host-open" onClick={() => setPanel('host')}>
                {S.hostTools}
              </button>
            )}
            <button class="btn ghost wide" data-testid="history-open" onClick={() => setPanel('history')}>
              {S.history}
            </button>
            <button class="btn ghost wide" onClick={() => navigate('/avatar')}>
              {S.editAvatar}
            </button>
            <button class="btn ghost wide" onClick={() => navigate('/shop')}>
              {S.shopTitle}
            </button>
            <button class="btn ghost wide" data-testid="support-open" onClick={() => setPanel('support')}>
              {S.support}
            </button>
            <p class="small dim">{S.roomChipsNote}</p>
            {t.isHost && t.sng?.status === 'registering' && (
              <button class="btn ghost wide" data-testid="sng-cancel" onClick={() => (send({ t: 'endSession' }), setPanel(null))}>
                {S.sng.cancelBtn}
              </button>
            )}
            {t.isHost && t.running && !t.sng && (
              <button class="btn ghost wide" onClick={() => send({ t: 'run', on: false })}>
                {S.pause}
              </button>
            )}
            <p class="small">{S.notice}</p>
            <p class="small">{S.noBots}</p>
            <nav class="legal-links">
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
          </nav>
        </div>
      )}
      {t.sng && (t.sng.status === 'finished' || t.sng.status === 'cancelled' || t.sng.paused) && sngClosed !== (t.sng.paused ? 'paused' : t.sng.status) && <SitGoFinish t={t} onClose={() => setSngClosed(t.sng.paused ? 'paused' : t.sng.status)} />}
      {panel === 'chat' && <ChatPanel t={t} onClose={() => setPanel(null)} />}
      {panel === 'verify' && <VerifyPanel t={t} onClose={() => setPanel(null)} />}
      {panel === 'host' && <HostPanel t={t} onClose={() => setPanel(null)} />}
      {panel === 'invite' && <InvitePanel t={t} onClose={() => setPanel(null)} />}
      {panel === 'support' && <SupportPanel onClose={() => setPanel(null)} />}
      {panel === 'history' && <HistoryPanel onClose={() => (set({ history: null }), setPanel(null))} />}
    </div>
      <SeatMenuLayer />
    </SeatMenuCtx.Provider>
  );
}
