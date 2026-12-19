import { useEffect, useMemo, useState } from 'preact/hooks';
import { S } from '../../../shared/strings.ts';
import { send, useStore } from '../store.ts';
import { Modal } from './bits.tsx';
import { qrEncode, qrPath, qrTotal } from '../../../shared/qr.ts';
import { isLoopbackHost } from '../../../shared/net.ts';

export function InvitePanel({ t, onClose }: { t: any; onClose: () => void }) {
  const inv = t.hostPanel?.invite;
  const [copied, setCopied] = useState(false);
  const link = inv ? `${location.origin}/j/${inv.token}` : '';
  // The QR encodes exactly `link` (the same expiring invite link shown below and shared). Over capacity -> null -> no QR is drawn.
  const qr = useMemo(() => (link ? qrEncode(link) : null), [link]);
  // On http://localhost or http://127.x the link (and so the QR) only opens on this computer: say so.
  const loopback = isLoopbackHost(location.hostname);
  const share = async () => {
    const text = S.shareText(t.name);
    try {
      if (navigator.share) return await navigator.share({ title: S.appName, text, url: link });
    } catch {
      return;
    }
    copy();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {}
  };
  return (
    <Modal title={S.inviteTitle} onClose={onClose} testid="invite">
      {!t.isHost ? (
        <p>{S.errors.hostOnly}</p>
      ) : (
        <>
          {inv ? (
            <>
              <div class="invite-body">
                <div class="invite-fields">
                  <label class="field">
                    {S.inviteLink}
                    <input readOnly value={link} name="inviteLink" autoComplete="off" data-testid="invite-link" onFocus={(e) => (e.target as HTMLInputElement).select()} />
                  </label>
                  <p>
                    {S.inviteCode}: <strong class="code" data-testid="invite-code">{inv.code}</strong>
                  </p>
                  <p class="dim small">{S.inviteExpires(Math.max(1, Math.round((inv.expiresAt - Date.now()) / 3600000)))}</p>
                </div>
                {qr ? (
                  <figure class="invite-qr" data-testid="invite-qr" data-qr-version={qr.version}>
                    <svg viewBox={`0 0 ${qrTotal(qr)} ${qrTotal(qr)}`} shape-rendering="crispEdges" role="img" aria-label={S.inviteQrLabel}>
                      <rect width={qrTotal(qr)} height={qrTotal(qr)} fill="#fff" />
                      <path fill="#000" d={qrPath(qr)} />
                    </svg>
                    <figcaption class="dim small">{S.inviteQrCaption}</figcaption>
                  </figure>
                ) : (
                  <p class="dim small" data-testid="invite-qr-unavailable">
                    {S.inviteQrUnavailable}
                  </p>
                )}
              </div>
              {loopback && (
                <p class="warn small" role="alert" data-testid="invite-loopback-warning">
                  {S.inviteLoopbackWarning}
                </p>
              )}
              <div class="row">
                <button class="btn primary" data-testid="invite-share" onClick={share}>
                  {S.share}
                </button>
                <button class="btn" onClick={copy}>
                  {copied ? S.copied : S.copy}
                </button>
              </div>
            </>
          ) : (
            <p class="dim" data-testid="invite-none">
              {S.inviteNone}
            </p>
          )}
          <button class="btn ghost" data-testid="invite-new" onClick={() => send({ t: 'newInvite' })}>
            {S.newInvite}
          </button>
        </>
      )}
    </Modal>
  );
}

export function HostPanel({ t, onClose }: { t: any; onClose: () => void }) {
  const st = useStore();
  const cur = t.pending ?? t.settings;
  const [f, setF] = useState({ smallBlind: cur.smallBlind, bigBlind: cur.bigBlind, startingStack: cur.startingStack, maxSeats: cur.maxSeats, turnSeconds: cur.turnSeconds });
  useEffect(() => send({ t: 'review' }), []);
  const hp = t.hostPanel;
  // Lock table: show the host's own click at once. The box is controlled by the server's `locked`, and the table re-renders
  // every second, so until the server confirms, a re-render would snap it back to the old value (and a click landing in
  // that gap looked like it did nothing). `pendingLock` holds the host's choice until the server reports the same value.
  const serverLocked = !!t.locked;
  const [pendingLock, setPendingLock] = useState<boolean | null>(null);
  useEffect(() => {
    if (pendingLock !== null && serverLocked === pendingLock) setPendingLock(null);
  }, [serverLocked, pendingLock]);
  if (!hp) return null;
  const num = (k: keyof typeof f, label: string) => (
    <label class="field">
      {label}
      <input type="number" inputMode="numeric" value={f[k]} name={k} autoComplete="off" data-testid={`set-${k}`} onInput={(e) => setF({ ...f, [k]: Number((e.target as HTMLInputElement).value) })} />
    </label>
  );
  const rv = st.review;
  return (
    <Modal title={S.hostTools} onClose={onClose} wide testid="host">
      <section>
        <h3>{S.requests}</h3>
        {hp.requests.length === 0 && <p class="dim">—</p>}
        {hp.requests.map((r: any) => (
          <div class="row" key={r.playerId}>
            <span class="grow">{r.name}</span>
            <button class="btn primary small" data-testid={`approve-${r.name}`} onClick={() => send({ t: 'approve', playerId: r.playerId, ok: true })}>
              {S.approve}
            </button>
            <button class="btn small" onClick={() => send({ t: 'approve', playerId: r.playerId, ok: false })}>
              {S.deny}
            </button>
          </div>
        ))}
      </section>
      {t.sng ? (
        <section>
          <h3>{S.sng.tag}</h3>
          <p class="dim small" data-testid="sng-fixed-note">{S.sng.fixedNote}</p>
          <p class="dim small">{S.sng.awayNote}</p>
        </section>
      ) : (
      <section>
        <h3>{S.settings}</h3>
        <div class="grid2">
          {num('smallBlind', S.smallBlind)}
          {num('bigBlind', S.bigBlind)}
          {num('startingStack', S.startingStack)}
          {num('maxSeats', S.maxSeats)}
          {num('turnSeconds', S.turnSeconds)}
        </div>
        <p class="dim small">{S.appliesNextHand}</p>
        <button class="btn primary" data-testid="settings-save" onClick={() => send({ t: 'settings', settings: f })}>
          {S.save}
        </button>
      </section>
      )}
      <section>
        <div class="row">
          <label class="check">
            <input
                type="checkbox"
                checked={pendingLock ?? serverLocked}
                name="lock" autoComplete="off" data-testid="lock"
                onChange={(e) => {
                  const on = (e.target as HTMLInputElement).checked;
                  setPendingLock(on);
                  send({ t: 'lock', on });
                }}
              />
            {S.lockTable}
          </label>
          {!t.sng && (
            <button class="btn" data-testid="run-toggle" onClick={() => send({ t: 'run', on: !t.running })}>
              {t.running ? S.pause : S.resume}
            </button>
          )}
          {!t.sng && (
            <button class="btn danger" data-testid="end-session" disabled={!!t.hand?.live} onClick={() => send({ t: 'endSession' })}>
              {S.endSession}
            </button>
          )}
        </div>
      </section>
      <section>
        <h3>{S.players}</h3>
        {hp.members
          .filter((m: any) => m.playerId !== t.hostId)
          .map((m: any) => (
            <div class="row" key={m.playerId} data-testid={`member-${m.name}`}>
              <span class="grow">
                {m.name} {m.status === 'banned' ? `(${S.ban})` : ''}
              </span>
              <button class="btn small" onClick={() => send({ t: 'chatMute', playerId: m.playerId, on: !m.chatMuted })}>
                {m.chatMuted ? S.unmuteChat : S.muteChat}
              </button>
              <button class="btn small" data-testid={`kick-${m.name}`} onClick={() => send({ t: 'kick', playerId: m.playerId })}>
                {S.kick}
              </button>
              <button class="btn small danger" data-testid={`ban-${m.name}`} onClick={() => send({ t: 'ban', playerId: m.playerId })}>
                {S.ban}
              </button>
            </div>
          ))}
      </section>
      <section data-testid="review">
        <h3>{S.reviewFlags}</h3>
        {!rv || rv.flags.length === 0 ? <p class="dim">{S.noFlags}</p> : rv.flags.map((fl: any, i: number) => <p key={i}>{fl.kind === 'sameNetwork' ? S.flagSameNetwork(fl.a, fl.b) : S.flagChipFlow(fl.a, fl.b, fl.chips)}</p>)}
        <h3>{S.reports}</h3>
        {!rv || rv.reports.length === 0 ? (
          <p class="dim">{S.noReports}</p>
        ) : (
          rv.reports.map((r: any) => (
            <p key={r.id}>
              {S.reportLine(r.reporter, r.target)}: “{r.text}”
            </p>
          ))
        )}
        <button class="btn small" onClick={() => send({ t: 'review' })}>
          {S.review}
        </button>
      </section>
    </Modal>
  );
}
