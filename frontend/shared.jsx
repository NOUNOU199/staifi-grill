import { useEffect, useId, useRef, useState } from 'react';

export const money = value => new Intl.NumberFormat('fr-DZ').format(value) + ' DA';
export const time = value => new Intl.DateTimeFormat('fr-DZ', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Algiers' }).format(value);
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
export const orderStatus = order => order.paidAt ? 'paid' : order.status;

export async function api(url, input) {
  const response = await fetch(url, input === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input)
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'Une erreur est survenue.'), { status: response.status });
  return data;
}

export function readStorage(storage, key, fallback) {
  try { return JSON.parse(storage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

export function useNotice() {
  const [message, setMessage] = useState(null);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 4400);
    return () => clearTimeout(timer);
  }, [message]);
  return [message, (text, warn = false) => setMessage({ text, warn })];
}

export function Toast({ message }) {
  return <div role="status" className={'toast' + (message?.warn ? ' warn' : '')} hidden={!message}>{message?.text}</div>;
}

export function Dialog({ id, className, open, title, closeLabel = 'Fermer', onClose, children }) {
  const ref = useRef(null);
  const opener = useRef(null);
  const headingId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog.open) {
      opener.current = document.activeElement;
      dialog.showModal();
    }
    if (!open && dialog.open) {
      dialog.close();
      opener.current?.focus();
    }
  }, [open]);
  return <dialog id={id} ref={ref} className={className} aria-labelledby={headingId} onCancel={event => {
    event.preventDefault();
    onClose();
  }}>
    {open && <>
      <div className="dialog-head">
        <h2 id={headingId}>{title}</h2>
        <button type="button" className="icon-close" aria-label={closeLabel} onClick={onClose}>×</button>
      </div>
      {children}
    </>}
  </dialog>;
}

export function DishThumbnail({ src }) {
  return <span className="dish-thumbnail" aria-hidden="true">
    {src ? <img src={src} alt="" width="64" height="64" decoding="async" /> : 'SG'}
  </span>;
}

export function TicketLines({ lines, name, image, deductedText }) {
  return <ul className="ticket-lines">{lines.map(line => <li key={line.id}>
    <div className="line-dish">
      <DishThumbnail src={line.image ?? image?.(line.itemId)} />
      <span>{line.quantity} × {name(line)}
        {line.extras.length > 0 && <small>{line.extras.map(name).join(', ')}</small>}
        {line.deducted > 0 && <small>{deductedText?.(line.deducted) ?? line.deducted + ' non reçu(s)'}</small>}
      </span>
    </div>
    <strong className="line-price">{money(line.total)}</strong>
  </li>)}</ul>;
}
