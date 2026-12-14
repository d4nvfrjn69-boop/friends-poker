import { useEffect } from 'preact/hooks';
import { S } from '../../../shared/strings.ts';
import { send, useStore } from '../store.ts';
import { Modal } from './bits.tsx';

export function HistoryPanel({ onClose }: { onClose: () => void }) {
  const st = useStore();
  useEffect(() => send({ t: 'history' }), []);
  const h = st.history;
  const download = () => {
    if (!h) return;
    const url = URL.createObjectURL(new Blob([h.text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = h.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Modal title={S.history} onClose={onClose} wide testid="history">
      {!h ? (
        <p>{S.connecting}</p>
      ) : h.count === 0 ? (
        <p class="dim">{S.historyEmpty}</p>
      ) : (
        <>
          <button class="btn primary" data-testid="history-download" onClick={download}>
            {S.download}
          </button>
          <pre class="history-text" data-testid="history-text">
            {h.text}
          </pre>
        </>
      )}
    </Modal>
  );
}
