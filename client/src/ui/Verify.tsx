import { useState } from 'preact/hooks';
import { S } from '../../../shared/strings.ts';
import { verifyShownCards } from '../../../shared/fairness.ts';
import { Modal, Card } from './bits.tsx';

export function VerifyPanel({ t, onClose }: { t: any; onClose: () => void }) {
  const [res, setRes] = useState<null | 'busy' | { ok: boolean; problems: string[]; handNo: number }>(null);
  const r = t.lastFair;
  const run = async () => {
    if (!r) return;
    setRes('busy');
    try {
      const v = await verifyShownCards(crypto.subtle, r);
      setRes({ ok: v.ok, problems: v.problems, handNo: r.handNo });
    } catch {
      setRes({ ok: false, problems: ['error'], handNo: r.handNo });
    }
  };
  return (
    <Modal title={S.fairTitle} onClose={onClose} testid="verify">
      <p>{S.fairExplain}</p>
      <p class="mono small">
        {S.fairNextCommit}: <span data-testid="next-commit">{t.nextCommit || '—'}</span>
      </p>
      {t.hand?.live && (
        <p class="mono small">
          {S.fairThisCommit}: {t.hand.commit} · {S.fairSeedsIn(t.hand.seedsMixed)}
        </p>
      )}
      {!r && <p class="dim">{S.fairNoHand}</p>}
      {r && (
        <>
          <p class="mono small">
            #{r.handNo} · {S.fairSeed}: {(r.positionCommits ?? []).length} card commitments
          </p>
          <div class="row">
            {r.board.map((c: string) => (
              <Card c={c} size="sm" key={c} />
            ))}
          </div>
          <button class="btn primary" data-testid="verify-run" onClick={run} disabled={res === 'busy'}>
            {res === 'busy' ? S.fairChecking : S.fairVerifyBtn}
          </button>
        </>
      )}
      {res && res !== 'busy' && (
        <p class={res.ok ? 'ok' : 'bad'} data-testid="verify-result">
          {res.ok ? S.fairOk(res.handNo) : S.fairBad(res.handNo) + ' ' + res.problems.join(', ')}
        </p>
      )}
      <p class="small dim">{S.fairNote}</p>
    </Modal>
  );
}
