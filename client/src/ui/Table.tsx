import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { S, fmtChips, shortChips } from '../../../shared/strings.ts';
import { ITEM } from '../../../shared/catalog.ts';
import { send, useStore, navigate, set } from '../store.ts';
import { Card, Avatar, Badge, ItemArt, useDialog } from './bits.tsx';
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


import { usePortrait } from './portrait.ts';
import { Bet, OpponentSeat, EmptySeat, useBetLayout, useStackDock } from './seats.tsx';
import { ResultBanner } from './result-banner.tsx';
import { Hero, EmoteBar, QuickChatBar } from './hero.tsx';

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
              <input type="range" min={L.minRaiseTo} max={L.maxRaiseTo} step={1} value={amt} name="raiseAmount" data-testid="raise-slider" aria-label={S.raise} disabled={labels.single} onInput={(e) => setAmt(clamp(Number((e.target as HTMLInputElement).value)))} />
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
    <div role="main" class={'table-screen' + (portrait ? ' portrait' : ' landscape') + (compactSeats(ringN, portrait) ? ' compact' : '') + (denseSeats(ringN, portrait) ? ' dense' : '') + (art('bg_' + felt) ? ' has-scene' : '') + (pulse ? ' flash-pulse' : '')} data-ring={ringN} data-felt={felt} data-moves={eq.moves} data-emote-count={st.emotesSeen} data-last-emote={st.lastEmote ?? ''} style={vars as any}>
      {/* A11y: visually hidden heading so the table screen has an h1 (no look change). */}
      <h1 class="sr-only">{S.appName}</h1>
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
          <svg class="ptable" viewBox="0 0 390 620" preserveAspectRatio="none" focusable="false" aria-hidden="true">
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
          <MenuDrawer onClose={() => setPanel(null)}>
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
          </MenuDrawer>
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

/** A11y (Dec 19 follow-up): the menu drawer is a modal dialog; Escape closes it, focus moves in and returns to the menu button. */
function MenuDrawer({ onClose, children }: { onClose: () => void; children: ComponentChildren }) {
  const ref = useDialog(onClose);
  return (
    <nav ref={ref} tabIndex={-1} class="drawer" role="dialog" aria-modal="true" aria-label={S.menu} data-testid="drawer">
      {children}
    </nav>
  );
}
