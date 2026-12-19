// Sit & Go UI: lobby create panel, in-table status bar, finish screen. Every word comes from shared/strings.ts (S.sng.*).
import { useState } from 'preact/hooks';
import { S } from '../../../shared/strings.ts';
import { SNG_MIN_SEATS, SNG_MAX_SEATS, SNG_IDLE_HANDS, SNG_AWARDS, AWARD_ART, isSngAward } from '../../../shared/sitgo.ts';
import { art, useArt } from './art.ts';
import { send, useStore, navigate } from '../store.ts';
import { Modal } from './bits.tsx';

const clock = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Lobby panel: create a private Sit & Go (name, players). Table chips only: nothing is staked. */
export function SitGoCreate() {
  const [name, setName] = useState(S.sng.tag);
  const [seats, setSeats] = useState(3);
  const seatChoices = Array.from({ length: SNG_MAX_SEATS - SNG_MIN_SEATS + 1 }, (_, i) => SNG_MIN_SEATS + i);
  return (
    <section class="panel" data-testid="sng-create-panel">
      <h2>{S.sng.createTitle}</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send({ t: 'createSitGo', name: name.trim(), seats });
        }}
      >
        <label class="field">
          {S.tableName}
          <input value={name} maxLength={24} autoComplete="off" name="tableName" data-testid="sng-name-input" onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <div class="grid2">
          <label class="field">
            {S.sng.players}
            <select value={seats} name="seats" data-testid="sng-seats" onChange={(e) => setSeats(Number((e.target as HTMLSelectElement).value))}>
              {seatChoices.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p class="dim small">{S.sng.lobbyNote}</p>
        <button class="btn primary" data-testid="sng-create">
          {S.sng.create}
        </button>
      </form>
    </section>
  );
}

/** Status bar on the table: the table-chip stack while waiting; level, blinds, time to the next level and players left while running. */
export function SitGoBar({ t }: { t: any }) {
  const st = useStore();
  const g = t.sng;
  if (!g || g.status === 'cancelled') return null;
  const remaining = g.nextInMs == null ? null : Math.max(0, g.nextInMs - (Date.now() - st.tableAt));
  const endIn = g.endInMs == null ? null : Math.max(0, g.endInMs - (Date.now() - st.tableAt));
  return (
    <div class="sng-bar" data-testid="sng-bar" data-status={g.status} role="status" aria-label={S.sng.infoLabel}>
      {g.status === 'registering' ? (
        <>
          <div class="sng-line strong" data-testid="sng-stack-line">
            {S.sng.stackLine(g.stack)}
          </div>
          <div class="sng-line" data-testid="sng-table-chips-note">
            {S.sng.tableChipsNote}
          </div>
        </>
      ) : (
        <>
          <div class="sng-line strong">
            <span data-testid="sng-level">{S.sng.levelLine(g.level, g.levels)}</span>
            {' · '}
            <span data-testid="sng-left">{S.sng.leftLine(g.left, g.seats)}</span>
          </div>
          <div class="sng-line">
            <span data-testid="sng-blinds">{S.sng.blindsLine(g.sb, g.bb)}</span>
            {' · '}
            <span data-testid="sng-next">
              {g.status === 'finished' ? S.sng.finishTitle : g.paused ? S.sng.pausedShort : remaining != null && g.next ? S.sng.nextLevel(clock(remaining), g.next.sb, g.next.bb) : endIn != null ? S.sng.lastLevelEnds(clock(endIn)) : S.sng.lastLevel}
            </span>
          </div>
          {g.status === 'running' && g.me.place != null && (
            <div class="sng-line strong sng-out" data-testid="sng-out">
              {S.sng.youFinished(g.me.place)}. {S.sng.outNote}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Finish (or cancelled) screen. Final places only; nothing is paid out and no daily chips are used. */
export function SitGoFinish({ t, onClose }: { t: any; onClose: () => void }) {
  const g = t.sng;
  if (!g || (g.status !== 'finished' && g.status !== 'cancelled' && !g.paused)) return null;
  if (g.paused && g.status === 'running')
    return (
      <Modal title={S.sng.pausedTitle} onClose={onClose} testid="sng-paused-box">
        <p data-testid="sng-paused">{S.sng.paused}</p>
        <button class="btn primary" onClick={() => navigate('/')}>
          {S.sng.backToLobby}
        </button>
      </Modal>
    );
  if (g.status === 'cancelled')
    return (
      <Modal title={S.sng.tag} onClose={onClose} testid="sng-finish">
        <p data-testid="sng-cancelled">{g.endReason === 'idle' ? S.sng.idleCancelled(SNG_IDLE_HANDS) : S.sng.cancelled}</p>
        <button class="btn primary" onClick={() => navigate('/')}>
          {S.sng.backToLobby}
        </button>
      </Modal>
    );
  const me = g.me;
  return (
    <Modal title={S.sng.finishTitle} onClose={onClose} testid="sng-finish">
      {me.place != null && (
        <h3 data-testid="sng-you">{S.sng.youFinished(me.place)}</h3>
      )}
      {me.award && (
        <div class="sng-award" data-testid="sng-my-award">
          <AwardImg award={me.award} size={64} kind="big" />
          <div>
            <div>{S.sng.youEarned(S.sng.awardName[me.award] ?? '')}</div>
            <div class="dim small">{S.sng.awardsNote}</div>
          </div>
        </div>
      )}
      <p class="dim small" data-testid="sng-result-note">{S.sng.resultNote}</p>
      {g.endReason === 'timeCap' && <p class="dim small" data-testid="sng-timecap">{S.sng.timeCapNote}</p>}
      <h3>{S.sng.placesTitle}</h3>
      <ol class="sng-places" data-testid="sng-places">
        {g.finish.map((f: any) => (
          <li key={f.place} data-testid={`sng-place-${f.place}`}>
            {S.sng.placeRow(f.place, f.name)}
            {f.award && <AwardImg award={f.award} size={24} kind="badge" />}
          </li>
        ))}
      </ol>
      <button class="btn primary" data-testid="sng-back" onClick={() => navigate('/')}>
        {S.sng.backToLobby}
      </button>
    </Modal>
  );
}

/** A cosmetic award picture (art from the manifest by key, so a placeholder can be swapped with no code change). Name in alt and title. */
export function AwardImg({ award, size, kind }: { award: string; size: number; kind: 'big' | 'badge' }) {
  useArt();
  if (!isSngAward(award)) return null;
  const url = art(AWARD_ART[award][kind]);
  const name = S.sng.awardName[award];
  return url ? (
    <img class="award-img" src={url} width={size} height={size} alt={name} title={name} draggable={false} data-testid={`award-img-${award}`} />
  ) : (
    <span class="award-img" style={{ width: size + 'px', height: size + 'px' }} title={name} aria-label={name} />
  );
}

/** Profile badges on the player's profile (lobby card): one picture per award kind with a count. Hidden until the first one. */
export function ProfileBadges({ awards }: { awards: Record<string, number> | undefined }) {
  const have = SNG_AWARDS.filter((a) => (awards?.[a] ?? 0) > 0);
  if (!have.length) return null;
  return (
    <div class="profile-badges" data-testid="profile-badges" aria-label={S.sng.awardsTitle}>
      <span class="dim small">{S.sng.awardsTitle}</span>
      {have.map((a) => (
        <span class="profile-badge" key={a} data-testid={`profile-badge-${a}`} aria-label={S.sng.awardCountLabel(S.sng.awardName[a], awards![a])}>
          <AwardImg award={a} size={28} kind="badge" />
          <span class="small">{S.sng.awardCount(awards![a])}</span>
        </span>
      ))}
    </div>
  );
}
