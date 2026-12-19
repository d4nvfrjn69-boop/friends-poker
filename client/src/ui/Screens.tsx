import { useState } from 'preact/hooks';
import { S } from '../../../shared/strings.ts';
import { send, set, useStore, confirmAge, navigate } from '../store.ts';
import { Badge, Footer, Avatar, Modal } from './bits.tsx';
import { SitGoCreate, ProfileBadges } from './SitGo.tsx';
import { chooseStyle, useStyles } from './style.ts';
import { TIP_CENTS, fmtPrice, CHECKOUT_ENABLED } from '../../../shared/prices.ts';
import { DEFAULT_SETTINGS } from '../../../server/engine/settings.ts';

export function AgeGate() {
  return (
    <div class="gate" role="main" data-testid="age-gate">
      <div class="gate-card">
        <h1 class="logo">{S.appName}</h1>
        <p class="notice" data-testid="notice">
          {S.notice}
        </p>
        <p class="nobots" data-testid="nobots">
          {S.noBots}
        </p>
        <button class="btn primary big" data-testid="age-ok" onClick={confirmAge}>
          {S.ageConfirm}
        </button>
        <p class="dim small">{S.ageNote}</p>
      </div>
      <Footer />
    </div>
  );
}

// The reserved-name (or bad-name) toast belongs to the name that was submitted; editing the name ends it.
function clearNameError() {
  set({ error: null });
}

export function Signup() {
  const st = useStore();
  const [name, setName] = useState('');
  return (
    <div class="gate" role="main">
      <form
        class="gate-card"
        onSubmit={(e) => {
          e.preventDefault();
          send({ t: 'signup', name: name.trim() });
        }}
      >
        <h1 class="logo">{S.appName}</h1>
        <h2>{S.nicknameTitle}</h2>
        <input value={name} maxLength={16} placeholder={S.nicknamePlaceholder} aria-label={S.nicknamePlaceholder} autoComplete="off" name="nickname" data-testid="nickname" onInput={(e) => { setName((e.target as HTMLInputElement).value); clearNameError(); }} />
        <p class="dim small">{S.nicknameHint}</p>
        <button class="btn primary big" data-testid="signup" disabled={st.conn !== 'open'}>
          {st.conn === 'open' ? S.continue : S.connecting}
        </button>
        <Badge />
      </form>
      <Footer />
    </div>
  );
}

export function SupportPanel({ onClose }: { onClose: () => void }) {
  return (
    <Modal title={S.support} onClose={onClose} testid="support">
      <p>{S.supportBody}</p>
      <p class="dim small">{S.supportOwnerOnly}</p>
      <div class="row">
        {TIP_CENTS.map((c) => (
          <button key={c} class="btn primary" data-testid={`tip-${c}`} disabled={!CHECKOUT_ENABLED} aria-disabled={!CHECKOUT_ENABLED} onClick={() => send({ t: 'tip', cents: c })}>
            {S.supportTip(fmtPrice(c))}
          </button>
        ))}
      </div>
      {!CHECKOUT_ENABLED && (
        <p class="small" data-testid="tip-off-note">
          {S.supportOffNote}
        </p>
      )}
      <p class="dim small">
        {S.draftPrices} · {S.supportBadge}
      </p>
    </Modal>
  );
}

export function Lobby() {
  const st = useStore();
  const me = st.me;
  const [tname, setTname] = useState(S.tableNameDefault);
  const [code, setCode] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [support, setSupport] = useState(false);
  const [stats, setStats] = useState(false);
  if (!me) return <div class="center-msg">{S.connecting}</div>;
  return (
    <div class="lobby">
      <header class="topbar">
        <h1 class="logo small-logo">{S.appName}</h1>
        <div class="tb-right">
          <Badge />
        </div>
      </header>
      <main class="lobby-main">
        <section class="panel hello">
          <button class="ava-btn" onClick={() => navigate('/avatar')} aria-label={S.editAvatar}>
            <Avatar id={me.locker.equipped.avatar} frame={me.locker.equipped.frame} size={72} />
          </button>
          <div class="grow">
            <h2 data-testid="hello">{S.lobbyHello(me.name)}</h2>
            <div class="pill chips-pill" data-testid="wallet">
              {S.chipCount(me.chips)}
            </div>
            <ProfileBadges awards={me.awards} />
          </div>
          <div class="col">
            {me.canClaim ? (
              <button class="btn primary" data-testid="daily" onClick={() => send({ t: 'claimDaily' })}>
                {S.dailyClaim(5000)}
              </button>
            ) : (
              <span class="dim small" data-testid="daily-done">
                {S.dailyDone}
              </span>
            )}
          </div>
        </section>
        <div class="lobby-grid">
          <section class="panel">
            <h2>{S.createTitle}</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send({ t: 'createTable', name: tname.trim(), settings: DEFAULT_SETTINGS });
              }}
            >
              <label class="field">
                {S.tableName}
                <input value={tname} maxLength={24} autoComplete="off" name="tableName" data-testid="table-name-input" onInput={(e) => setTname((e.target as HTMLInputElement).value)} />
              </label>
              <button class="btn primary" data-testid="create">
                {S.create}
              </button>
            </form>
          </section>
          <SitGoCreate />
          <section class="panel">
            <h2>{S.joinTitle}</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send({ t: 'useInvite', code: code.trim() });
              }}
            >
              <input value={code} maxLength={12} placeholder={S.joinPlaceholder} aria-label={S.joinPlaceholder} autoComplete="off" name="inviteCode" data-testid="code-input" autoCapitalize="characters" onInput={(e) => setCode((e.target as HTMLInputElement).value)} />
              <button class="btn" data-testid="join">
                {S.join}
              </button>
            </form>
            {st.pending && (
              <p class="ok" data-testid="pending">
                {S.requestSent}
              </p>
            )}
          </section>
          <section class="panel">
            <h2>{S.myTables}</h2>
            {me.tables.length === 0 && <p class="dim">{S.noTables}</p>}
            {me.tables.map((t: any) => (
              <div class="row" key={t.id}>
                <span class="grow">
                  {t.name} {t.sng ? <span class="pill tiny">{S.sng.tag}</span> : null} {t.host ? <span class="pill tiny">{S.hostTag}</span> : null} {t.status === 'pending' ? <span class="pill tiny">{S.pendingTag}</span> : null}
                </span>
                {t.status === 'approved' && (
                  <button class="btn small" onClick={() => navigate('/t/' + t.id)}>
                    {S.open}
                  </button>
                )}
              </div>
            ))}
          </section>
          <section class="panel">
            <h2>{S.settings}</h2>
            <div class="col">
              <button class="btn" data-testid="open-avatar" onClick={() => navigate('/avatar')}>
                {S.editAvatar}
              </button>
              <button class="btn" data-testid="open-shop" onClick={() => navigate('/shop')}>
                {S.shopTitle}
              </button>
              <button class="btn" data-testid="open-stats" onClick={() => (send({ t: 'stats' }), setStats(true))}>
                {S.stats}
              </button>
              <button class="btn" data-testid="open-support" onClick={() => setSupport(true)}>
                {S.support}
              </button>
              <button class="btn ghost" onClick={() => setRenaming(true)}>
                {S.rename}
              </button>
            </div>
            <StyleSwitcher />
          </section>
        </div>
      </main>
      <Footer />
      {renaming && <RenameModal onClose={() => setRenaming(false)} />}
      {support && <SupportPanel onClose={() => setSupport(false)} />}
      {stats && <StatsPanel onClose={() => setStats(false)} />}
    </div>
  );
}

function StatsPanel({ onClose }: { onClose: () => void }) {
  const st = useStore();
  const s = st.stats;
  return (
    <Modal title={S.statsTitle} onClose={onClose} testid="stats">
      {!s ? (
        <p>{S.connecting}</p>
      ) : (
        <div class="grid2">
          <span class="dim">{S.statsHands}</span>
          <strong>{s.handsPlayed}</strong>
          <span class="dim">{S.statsWon}</span>
          <strong>{s.handsWon}</strong>
          <span class="dim">{S.statsRate}</span>
          <strong>{s.winRate}%</strong>
          <span class="dim">{S.statsBest}</span>
          <strong>{s.bestHand ? S.hands[s.bestHand] : '—'}</strong>
        </div>
      )}
      <p class="dim small">{S.statsNote}</p>
      <p class="dim small">{S.fairnessStats}</p>
    </Modal>
  );
}

function RenameModal({ onClose }: { onClose: () => void }) {
  const st = useStore();
  const [n, setN] = useState(st.me?.name ?? '');
  return (
    <Modal title={S.rename} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send({ t: 'rename', name: n.trim() });
          onClose();
        }}
      >
        <input name="nickname" autoComplete="off" value={n} maxLength={16} aria-label={S.nicknamePlaceholder} onInput={(e) => { setN((e.target as HTMLInputElement).value); clearNameError(); }} />
        <button class="btn primary">{S.save}</button>
      </form>
    </Modal>
  );
}

export function Legal({ page }: { page: 'privacy' | 'terms' | 'refunds' }) {
  const title = page === 'privacy' ? S.privacy : page === 'terms' ? S.terms : S.refunds;
  const body = page === 'privacy' ? S.privacyBody : page === 'terms' ? S.termsBody : S.refundsBody;
  return (
    <div class="legal" data-testid={`legal-${page}`}>
      <header class="topbar">
        <button class="btn ghost" onClick={() => (history.length > 1 ? history.back() : navigate('/'))}>
          {S.back}
        </button>
        <h1>{title}</h1>
        <Badge />
      </header>
      <main class="legal-main">
        <div class="draft-banner" data-testid="draft-banner">
          {S.legalDraft}
        </div>
        {body.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </main>
      <Footer />
    </div>
  );
}

/** Style switcher: one button per cartoon style from /styles/manifest.json; hidden when the manifest failed validation. */
function StyleSwitcher() {
  const { styles, current } = useStyles();
  if (styles.length === 0) return null;
  return (
    <div class="style-switch" data-testid="style-switcher" role="group" aria-label={S.styleTitle}>
      <h3>{S.styleTitle}</h3>
      <div class="row style-options">
        {styles.map((id) => (
          <button
            key={id}
            class={'btn small' + (id === current ? ' primary' : '')}
            data-testid={`style-${id}`}
            aria-pressed={id === current}
            onClick={() => chooseStyle(id)}
          >
            {S.styleNames[id] ?? id}
          </button>
        ))}
      </div>
      <p class="dim small">{S.styleSavedNote}</p>
    </div>
  );
}
