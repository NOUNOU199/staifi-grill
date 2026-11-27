import { useEffect, useState } from 'react';
import { capabilities, inService, lineProgress, unitPrice } from '../shared/order.js';
import { actions, formData, Pill } from './admin-views.jsx';
import { api, DishThumbnail, money, TicketLines, uid } from './shared.jsx';

const frenchName = line => line.fr;

function QuantityOptions({ max, min = 1 }) {
  return Array.from({ length: max - min + 1 }, (_, index) => {
    const quantity = index + min;
    return <option key={quantity} value={quantity}>{quantity}</option>;
  });
}

function LineAction({ line, action, maximum, busy, perform }) {
  const kitchen = action === 'ready';
  return <form className="line-action" onSubmit={event => {
    event.preventDefault();
    const quantity = Number(formData(event.currentTarget).quantity);
    perform(action, { lineId: line.id, quantity });
  }}>
    <label>{kitchen ? 'Quantité prête' : 'Quantité à servir'}
      <select name="quantity" defaultValue={1} key={maximum}
        aria-label={(kitchen ? 'Quantité prête · ' : 'Quantité à servir · ') + line.fr}>
        <QuantityOptions max={maximum} />
      </select>
    </label>
    <button className="button button-dark" disabled={busy}>{kitchen ? 'Marquer prête' : 'Marquer servie'}</button>
    {maximum > 1 && <button className="button button-light" type="button" disabled={busy}
      onClick={() => perform(action, { lineId: line.id, quantity: maximum })}>
      {kitchen ? 'Tout marquer prêt' : 'Servir tout ce qui est prêt'}
    </button>}
  </form>;
}

export function OrderDetails({ order, role, busy, perform, showEdit, confirm, showDeduct, error }) {
  const permissions = capabilities(role);
  const open = inService(order.status);
  const awaitingService = order.status !== 'servie';
  const payment = permissions.cashier && !order.paidAt && order.status !== 'annulee';
  const progress = order.lines.map(lineProgress);
  const deducted = order.lines.reduce((sum, line, index) => sum + progress[index].deducted * unitPrice(line), 0);

  return <>
    <div className="order-meta"><span>{order.room} · <strong>Table {order.tableLabel}</strong></span><Pill order={order} /></div>
    {payment && <section className="order-payment" aria-label="Encaissement">
      {deducted > 0 && <p className="muted">Articles non reçus · −{money(deducted)}</p>}
      <div className="bill-total"><span>Total à encaisser</span><strong>{money(order.total)}</strong></div>
      <button className="button button-red full" type="button" disabled={busy || awaitingService}
        aria-describedby={awaitingService ? 'payment-help' : undefined} onClick={() => confirm('pay')}>{actions.pay}</button>
      {awaitingService && <p className="muted" id="payment-help">
        Le paiement est disponible une fois tous les articles restants servis.
      </p>}
    </section>}
    <ul className="order-progress">{order.lines.map((line, index) => {
      const { pending, ready, served, deducted, quantity } = progress[index];
      return <li key={line.id}>
        <div className="order-line-heading">
          <div className="line-dish">
            <DishThumbnail src={line.image} />
            <div><strong>{line.quantity} × {line.fr}</strong>
              {line.extras.length > 0 && <small>{line.extras.map(frenchName).join(', ')}</small>}
              <p className="line-progress" aria-live="polite">
                {[
                  pending > 0 && pending + ' en préparation',
                  ready > 0 && ready + ' à servir',
                  served > 0 && served + ' ' + (served === 1 ? 'servi' : 'servis'),
                  deducted > 0 && deducted + ' ' + (deducted === 1 ? 'non reçu' : 'non reçus')
                ].filter(Boolean).join(' · ')}
              </p>
            </div>
          </div>
          {role !== 'kitchen' && <strong className="line-price">{money(line.total)}</strong>}
        </div>
        {open && permissions.kitchen && pending > 0 && <LineAction line={line} action="ready" maximum={pending} busy={busy} perform={perform} />}
        {open && permissions.floor && ready > 0 && <LineAction line={line} action="serve" maximum={ready} busy={busy} perform={perform} />}
        {open && permissions.cashier && quantity > served && <button className="text-button deduct-button" type="button"
          aria-label={'Article non reçu · ' + line.fr} onClick={() => showDeduct(line.id)} disabled={busy}>Article non reçu</button>}
      </li>;
    })}</ul>
    {!payment && role !== 'kitchen' && <div className="bill-total"><span>Total</span><strong>{money(order.total)}</strong></div>}
    <div className="action-list">
      {open && permissions.floor && <>
        <button className="button button-light" type="button" onClick={showEdit} disabled={busy}>Modifier les articles</button>
        {!progress.some(line => line.served) &&
          <button className="button button-light" type="button" onClick={() => confirm('cancel')} disabled={busy}>{actions.cancel}</button>}
      </>}
      {order.paidAt && permissions.manage && <button className="button button-light" type="button"
        onClick={() => confirm('reverse')} disabled={busy}>{actions.reverse}</button>}
    </div>
    <p className="inline-error" role="alert">{error}</p>
  </>;
}

export function EditOrder({ order, busy, error, save, back, review = false }) {
  const [catalogue, setCatalogue] = useState([]);
  const [catalogueError, setCatalogueError] = useState('');
  const [removed, setRemoved] = useState({});
  const [added, setAdded] = useState([]);
  const [itemId, setItemId] = useState('');
  const [extras, setExtras] = useState([]);
  const [quantity, setQuantity] = useState(1);
  const [editing, setEditing] = useState(!review);

  useEffect(() => {
    let active = true;
    if (!editing) return;
    api('/api/menu').then(data => {
      if (active) setCatalogue(data.products.filter(item => item.available));
    }).catch(error => {
      if (active) setCatalogueError(error.message);
    });
    return () => { active = false; };
  }, [editing]);

  const item = catalogue.find(product => product.id === itemId);
  const remaining = order.lines.map(line => {
    const amount = removed[line.id] ?? 0;
    return { ...line, quantity: line.quantity - amount, total: line.total - amount * unitPrice(line) };
  }).filter(line => line.quantity);
  const preview = [...remaining, ...added];
  const total = preview.reduce((sum, line) => sum + line.total, 0);
  const removedItems = Object.entries(removed).filter(([, quantity]) => quantity > 0).map(([lineId, quantity]) => ({ lineId, quantity }));
  const changes = { remove: removedItems, add: added.map(line => ({
    itemId: line.itemId, quantity: line.quantity, extras: line.extras.map(extra => extra.id)
  })) };
  const unavailable = review && remaining.some(line => line.available === false);

  function addItem() {
    if (!item) return;
    const selected = item.extras.filter(extra => extras.includes(extra.id));
    const line = { ...item, id: 'added-' + uid(), itemId: item.id, quantity, extras: selected };
    setAdded(previous => [...previous, { ...line, total: quantity * unitPrice(line) }]);
    setItemId('');
    setQuantity(1);
    setExtras([]);
  }

  return <form className="adjust-form" onSubmit={event => {
    event.preventDefault();
    if (itemId || unavailable || !preview.some(line => lineProgress(line).quantity > 0)) return;
    if (!review && !removedItems.length && !added.length) back();
    else save(changes);
  }}>
    {review && <>
      <div className="order-meta"><span>{order.room} · <strong>Table {order.tableLabel}</strong></span></div>
      <p className="muted">Relisez ce récapitulatif avec le client avant d’envoyer la commande en cuisine.</p>
      {!editing && <button className="button button-light" type="button" onClick={() => setEditing(true)}>Modifier les articles</button>}
    </>}
    {editing && <>
      <fieldset><legend>Retirer des articles</legend>
        {order.lines.filter(line => lineProgress(line).pending > 0).map(line =>
          <label className="qty-label" key={line.id}>
            <span>{line.quantity} × {line.fr}{line.available === false && ' · Indisponible'}</span>
            <select aria-label={'Quantité à retirer · ' + line.fr} value={removed[line.id] ?? 0}
              onChange={event => setRemoved({ ...removed, [line.id]: Number(event.target.value) })}>
              <QuantityOptions max={lineProgress(line).pending} min={0} />
            </select>
          </label>
        )}
        {order.lines.every(line => lineProgress(line).pending === 0) && <p className="muted">Aucun article en attente de préparation.</p>}
      </fieldset>
      <label>Ajouter un article<select value={itemId} onChange={event => { setItemId(event.target.value); setExtras([]); }}>
        <option value="">Choisir un article</option>
        {catalogue.map(product => <option key={product.id} value={product.id}>{product.fr} · {money(product.price)}</option>)}
      </select></label>
      {item && <>
        {item.extras.map(extra => <label className="check-row" key={extra.id}>
          <input type="checkbox" checked={extras.includes(extra.id)} onChange={event => setExtras(
            event.target.checked ? [...extras, extra.id] : extras.filter(id => id !== extra.id)
          )} />
          <span>{extra.fr}</span><strong>+{money(extra.price)}</strong>
        </label>)}
        <label className="qty-label">Quantité à ajouter<select value={quantity} onChange={event => setQuantity(Number(event.target.value))}>
          <QuantityOptions max={30} />
        </select></label>
        <button className="button button-light" type="button" onClick={addItem} disabled={busy}>Ajouter au récapitulatif</button>
      </>}
      {added.map(line => <div className="order-meta" key={line.id}>
        <span>{line.quantity} × {line.fr}</span>
        <button type="button" className="text-button" aria-label={'Retirer l’ajout · ' + line.fr}
          onClick={() => setAdded(added.filter(entry => entry.id !== line.id))}>Retirer l’ajout</button>
      </div>)}
    </>}
    <TicketLines lines={preview} name={frenchName} />
    {unavailable && <p className="inline-error">Retirez les articles indisponibles avant de lancer la commande.</p>}
    <div className="bill-total"><span>Total</span><strong>{money(total)}</strong></div>
    <button className="button button-red full" disabled={busy || Boolean(itemId) || unavailable || !preview.some(line => lineProgress(line).quantity > 0)}>
      {review ? 'Lancer la commande' : 'Enregistrer les modifications'}
    </button>
    <button className="button button-light full" type="button" onClick={back} disabled={busy}>
      {review ? 'Retour au scan' : 'Retour à la commande'}
    </button>
    <p className="inline-error" role="alert">{error || catalogueError}</p>
  </form>;
}

export function DeductItem({ order, line, perform, busy, error, back }) {
  const [quantity, setQuantity] = useState(1);
  const { served, quantity: billable } = lineProgress(line);
  const amount = quantity * unitPrice(line);
  return <form className="adjust-form" onSubmit={event => {
    event.preventDefault();
    perform('deduct', { lineId: line.id, quantity, reason: formData(event.currentTarget).reason });
  }}>
    <p>{order.number} · Table {order.tableLabel} · <strong>{line.fr}</strong></p>
    <label>Quantité non reçue<select value={quantity} onChange={event => setQuantity(Number(event.target.value))}>
      <QuantityOptions max={billable - served} />
    </select></label>
    <label>Motif<textarea name="reason" maxLength="300" required rows="3" /></label>
    <p className="muted">Montant retiré · {money(amount)}</p>
    <div className="bill-total"><span>Nouveau total</span><strong>{money(order.total - amount)}</strong></div>
    <button className="button button-red" disabled={busy}>Confirmer la déduction</button>
    <button className="button button-light" type="button" onClick={back} disabled={busy}>Retour à la commande</button>
    <p className="inline-error" role="alert">{error}</p>
  </form>;
}
