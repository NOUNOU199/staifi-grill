import { Fragment, useEffect, useRef, useState } from 'react';
import { inService, lineProgress } from '../shared/order.js';
import { money, orderStatus, time } from './shared.jsx';

export const roleLabels = { manager: 'Gérant', cashier: 'Caissier', floor: 'Salle', both: 'Salle et caisse', kitchen: 'Cuisine' };
export const actions = {
  ready: 'Marquer prête', serve: 'Marquer servie', pay: 'Confirmer le paiement',
  cancel: 'Annuler la commande', reverse: 'Corriger l’encaissement'
};
export const statuses = {
  preparation: 'En préparation', partiellement_prete: 'Partiellement prête', prete: 'Prête',
  partiellement_servie: 'Partiellement servie', servie: 'À encaisser', annulee: 'Annulée', paid: 'Encaissée'
};
const isActive = order => inService(order.status);
export const formData = form => Object.fromEntries(new FormData(form));

export function Pill({ order }) {
  const status = orderStatus(order);
  return <span className="status-pill" data-order-status={status}>{statuses[status]}</span>;
}

export function Login({ demo, onLogin, busy, error }) {
  return <main className="login-layout">
    <section className="login-art">
      <a className="brand" href="/"><img src="/assets/logo.webp" alt="" width="60" height="60" /><span>Staifi Grill</span></a>
      <div><p lang="ar" dir="rtl">شواي السطايفي</p><h1>Espace<br />équipe.</h1></div>
      <img className="login-plate" src="/assets/hero.webp" alt="" width="450" height="450" />
    </section>
    <section className="login-panel"><div className="login-content">
      <a className="text-button menu-return" href="/">Voir le menu public</a>
      <h2>Connexion</h2>
      <p>Accédez aux tables, aux commandes et à la caisse.</p>
      <form onSubmit={event => { event.preventDefault(); onLogin(formData(event.currentTarget)); }}>
        <label>Adresse électronique<input name="email" type="email" autoComplete="username" required /></label>
        <label>Mot de passe<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="button button-red full" disabled={busy}>Se connecter</button>
        <p className="inline-error" role="alert">{error}</p>
      </form>
      {demo && <div className="demo-logins"><strong>Comptes de démonstration</strong><div>
        {demo.accounts.map(account => <button key={account.email} type="button" className="chip" disabled={busy}
          onClick={() => onLogin({ email: account.email, password: demo.password })}>{account.name}</button>)}
      </div></div>}
    </div></section>
  </main>;
}

function PageHeading({ title, summary, children }) {
  return <header className="admin-heading"><div><h1>{title}</h1><p>{summary}</p></div>{children}</header>;
}

function ScanButton({ onClick }) {
  return <button type="button" className="button button-red" onClick={onClick}>Scanner un ticket</button>;
}

function OrderRow({ order, openOrder, kitchen = false }) {
  return <button className="order-row" type="button" onClick={() => openOrder(order.number)}>
    <span><strong>{order.number}</strong><small>{order.room} · Table {order.tableLabel} · {time(order.createdAt)}</small></span>
    <Pill order={order} />
    {kitchen ? <strong>{order.lines.reduce((sum, line) => sum + lineProgress(line).pending, 0)} à préparer</strong>
      : <strong>{money(order.total)}</strong>}
  </button>;
}

export function Kitchen({ orders, openOrder }) {
  const queue = orders.filter(order => isActive(order) && order.lines.some(line => lineProgress(line).pending > 0))
    .sort((a, b) => a.createdAt - b.createdAt);
  return <>
    <PageHeading title="Cuisine" summary={queue.length + ' commande(s) à préparer'} />
    <div className="orders-panel">
      {queue.length ? queue.map(order => <OrderRow key={order.id} order={order} openOrder={openOrder} kitchen />)
        : <p className="empty">Aucune commande à préparer.</p>}
    </div>
  </>;
}

export function Tables({ snapshot, cash, openScanner, openOrder }) {
  const { rooms, tables, orders } = snapshot;
  const [roomId, setRoomId] = useState(null);
  const [tableId, setTableId] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const detail = useRef(null);
  const room = rooms.find(entry => entry.id === roomId) ?? rooms[0];
  const roomTables = tables.filter(table => table.room_id === room?.id);
  const activeOrders = orders.filter(order => isActive(order) || orderStatus(order) === 'servie');
  const tableOrders = id => activeOrders.filter(order => order.tableId === id);
  const visible = cash && !showAll ? roomTables.filter(table => tableOrders(table.id).length) : roomTables;
  const selected = roomTables.find(table => table.id === tableId);
  const selectedOrders = selected ? tableOrders(selected.id) : [];
  const pending = activeOrders.filter(order => order.roomId === room?.id && orderStatus(order) === 'servie').length;
  useEffect(() => {
    if (tableId && innerWidth < 850) detail.current?.scrollIntoView({
      block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    });
  }, [tableId]);

  return <>
    <PageHeading title={cash ? 'Caisse' : 'Tables'}
      summary={(room?.name ?? '') + ' · ' + roomTables.length + ' tables' + (cash ? ' · ' + pending + ' à encaisser' : '')}>
      {!cash && <ScanButton onClick={openScanner} />}
    </PageHeading>
    {cash && <div className="cash-lookup">
      <form className="lookup-form" onSubmit={event => { event.preventDefault(); openOrder(formData(event.currentTarget).number); }}>
        <label htmlFor="lookup-number">Numéro de commande</label>
        <div><input id="lookup-number" name="number" placeholder="SG-0001" required /><button className="button button-dark">Ouvrir</button></div>
      </form>
      <ScanButton onClick={openScanner} />
    </div>}
    <nav className="room-tabs" aria-label="Salles">
      {rooms.map(entry => <button className={'chip' + (entry.id === room?.id ? ' chip-current' : '')} type="button"
        aria-pressed={entry.id === room?.id} key={entry.id} onClick={() => { setRoomId(entry.id); setTableId(null); }}>{entry.name}</button>)}
    </nav>
    {cash && <div className="cash-table-controls">
      <h2>{showAll ? 'Toutes les tables' : 'Commandes par table'}</h2>
      <button className="text-button" type="button" aria-pressed={showAll} onClick={() => {
        if (showAll && !tableOrders(tableId).length) setTableId(null);
        setShowAll(!showAll);
      }}>
        {showAll ? 'Masquer les tables sans commande' : 'Voir toutes les tables'}
      </button>
    </div>}
    <div className={'floor-layout' + (selected ? ' has-detail' : '')}>
      <div className="table-grid">{visible.length ? visible.map(table => {
        const active = tableOrders(table.id);
        const payable = active.filter(order => orderStatus(order) === 'servie').length;
        const inProgress = active.length - payable;
        const firstStatus = active[0]?.status;
        const uniform = active.every(order => order.status === firstStatus);
        const tone = payable ? 'servie' : uniform ? firstStatus : 'preparation';
        const label = payable || uniform && tone ? statuses[tone] : inProgress ? 'En cours' : table.active ? 'Disponible' : 'Désactivée';
        return <button key={table.id} className={'table-card' + (table.id === tableId ? ' table-selected' : '')} data-order-status={tone}
          type="button" aria-pressed={table.id === tableId} onClick={() => setTableId(table.id)}>
          <span className="table-number">{table.label}</span><span className="table-state">{label}</span>
          {active.length > 0 && <small>{inProgress} en cours · {payable} à régler</small>}
        </button>;
      }) : <p className="empty">{cash ? 'Aucune commande ouverte dans cette salle. Utilisez un numéro de commande ou scannez un ticket pour retrouver un client.' : 'Aucune table dans cette salle.'}</p>}</div>
      {selected && <section className="table-detail" ref={detail}>
        <div className="detail-heading"><div><h2>Table {selected.label}</h2><p>{room.name}</p></div>
          <button type="button" className="icon-close" aria-label="Fermer la table" onClick={() => setTableId(null)}>×</button>
        </div>
        {selectedOrders.length ? selectedOrders.map(order => <OrderRow key={order.id}
          order={order} openOrder={openOrder} />) : <p className="empty">Aucune commande ouverte.</p>}
      </section>}
    </div>
  </>;
}

export function Orders({ orders, openScanner, openOrder }) {
  const [filter, setFilter] = useState('all');
  const filters = [['all', 'Toutes'], ...Object.entries(statuses)];
  const visible = orders.filter(order => filter === 'all' || filter === orderStatus(order)).sort((a, b) => {
    if (isActive(a) !== isActive(b)) return isActive(a) ? -1 : 1;
    return isActive(a) ? a.createdAt - b.createdAt : b.createdAt - a.createdAt;
  });
  return <>
    <PageHeading title="Commandes" summary={orders.filter(isActive).length + ' commandes en cours'}><ScanButton onClick={openScanner} /></PageHeading>
    <div className="room-tabs">{filters.map(([key, label]) => <button key={key} type="button" aria-pressed={key === filter}
      className={'chip' + (key === filter ? ' chip-current' : '')} data-order-status={key === 'all' ? undefined : key}
      onClick={() => setFilter(key)}>{label}</button>)}</div>
    <div className="orders-panel">{visible.length ? visible.map(order => <OrderRow key={order.id} order={order} openOrder={openOrder} />)
      : <p className="empty">Aucune commande pour ce statut.</p>}</div>
  </>;
}

const categories = { plats: 'Plats', salades: 'Salades', grillades: 'Grillades', pizzas: 'Pizzas', sandwichs: 'Sandwichs', boissons: 'Boissons' };
const settingsTabs = [['tables', 'Tables et QR'], ['menu', 'Disponibilités'], ['team', 'Équipe'], ['info', 'Restaurant']];

function SalesTable({ headers, rows }) {
  if (!rows.length) return <p className="empty">Aucune vente pour cette sélection.</p>;
  return <div className="data-table"><table>
    <thead><tr>{headers.map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
    <tbody>{rows.map(({ key, cells }) => <tr key={key}>{cells.map((cell, column) => <td key={headers[column]}>{cell}</td>)}</tr>)}</tbody>
  </table></div>;
}

export function Sales({ stats, busy, loadStats }) {
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('qty');
  const items = stats?.items.filter(item => !category || item.category === category).sort((a, b) => b[sort] - a[sort]);
  return <>
    <PageHeading title="Ventes" summary="Règlements enregistrés · heure d’Alger" />
    {!stats ? <p className="loading-screen" role="status">{busy ? 'Chargement des ventes…' : 'Ventes indisponibles.'}</p> : <>
      <form className="date-form" key={stats.from + stats.to} onSubmit={event => {
        event.preventDefault(); loadStats(formData(event.currentTarget));
      }}>
        <label>Du<input name="from" type="date" defaultValue={stats.from} required /></label>
        <label>Au<input name="to" type="date" defaultValue={stats.to} required /></label>
        <button className="button button-dark" disabled={busy}>Afficher</button>
      </form>
      <div className="sales-summary"><div><span>Montant encaissé</span><strong>{money(stats.total)}</strong></div>
        <div><span>Commandes encaissées</span><strong>{stats.orders.length}</strong></div></div>
      <div className="section-header"><h2>Articles vendus</h2><div className="filters">
        <label>Catégorie<select value={category} onChange={event => setCategory(event.target.value)}><option value="">Toutes</option>
          {Object.entries(categories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Trier par<select value={sort} onChange={event => setSort(event.target.value)}>
          <option value="qty">Quantité</option><option value="total">Montant</option>
        </select></label>
      </div></div>
      <SalesTable headers={['Article', 'Catégorie', 'Qté', 'Montant']} rows={items.map(item => ({
        key: item.id ?? item.name, cells: [item.name, categories[item.category], item.qty, money(item.total)]
      }))} />
      <h2 className="sales-heading">Suppléments</h2>
      <SalesTable headers={['Article', 'Supplément', 'Qté', 'Montant']} rows={stats.supplements.map(extra => ({
        key: extra.item + ':' + extra.name, cells: [extra.item, extra.name, extra.qty, money(extra.total)]
      }))} />
      <h2 className="sales-heading">Commandes encaissées</h2>
      <SalesTable headers={['Commande', 'Table', 'Jour', 'Montant']} rows={stats.orders.map(order => ({
        key: order.number, cells: [order.number, order.tableLabel, order.day, money(order.total)]
      }))} />
    </>}
  </>;
}

export function Settings({ snapshot, user, manage, busy, openQR }) {
  const { rooms, tables, catalogue, accounts, settings } = snapshot;
  const [tab, setTab] = useState('tables');
  function submit(event, action) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = formData(form);
    if (action === 'table') input.roomId = Number(input.roomId);
    manage({ ...input, action }).then(saved => {
      if (saved && action !== 'settings') form.reset();
    });
  }
  return <>
    <PageHeading title="Réglages" summary="Accès du gérant" />
    <div className="room-tabs">{settingsTabs.map(([id, label]) => <button key={id} type="button" aria-pressed={id === tab}
      className={'chip' + (id === tab ? ' chip-current' : '')} onClick={() => setTab(id)}>{label}</button>)}</div>
    {tab === 'tables' && <>
      <div className="settings-pair">
        <form className="settings-form" onSubmit={event => submit(event, 'room')}><h2>Ajouter une salle</h2>
          <label>Nom<input name="name" maxLength="40" required /></label><button className="button button-dark" disabled={busy}>Ajouter la salle</button>
        </form>
        <form className="settings-form" onSubmit={event => submit(event, 'table')}><h2>Ajouter une table</h2>
          <label>Salle<select required name="roomId">{rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}</select></label>
          <label>Numéro ou nom<input name="label" maxLength="30" required /></label><button className="button button-dark" disabled={busy}>Ajouter la table</button>
        </form>
      </div>
      {rooms.map(room => <Fragment key={room.id}><h2 className="sales-heading">{room.name}</h2><div className="settings-list">
        {tables.filter(table => table.room_id === room.id).map(table => <div key={table.id}>
          <strong>Table {table.label}</strong><button className="chip" type="button" onClick={() => openQR(table, room)}>QR imprimable</button>
          <button className="text-button" type="button" disabled={busy} onClick={() => manage({ action: 'table-active', id: table.id, active: !table.active })}>
            {table.active ? 'Désactiver' : 'Activer'}
          </button>
        </div>)}
      </div></Fragment>)}
    </>}
    {tab === 'menu' && <div className="settings-list">{catalogue.map(item => <div key={item.id}>
      <span><strong>{item.fr}</strong><small>{money(item.price)}</small></span>
      <button className={'chip' + (item.available ? '' : ' chip-current')} type="button" disabled={busy}
        onClick={() => manage({ action: 'stock', itemId: item.id, available: !item.available })}>{item.available ? 'Disponible' : 'Épuisé'}</button>
    </div>)}</div>}
    {tab === 'team' && <>
      <form className="settings-form staff-form" onSubmit={event => submit(event, 'account')}><h2>Nouveau compte</h2>
        <label>Nom<input name="name" required maxLength="90" /></label><label>Adresse électronique<input name="email" type="email" required /></label>
        <label>Rôle<select name="role">{['cashier', 'floor', 'kitchen', 'both', 'manager'].map(role => <option key={role} value={role}>{roleLabels[role]}</option>)}</select></label>
        <label>Mot de passe<input name="password" type="password" required minLength="12" maxLength="128" autoComplete="new-password" /></label>
        <button className="button button-dark" disabled={busy}>Créer le compte</button>
      </form>
      <div className="settings-list">{accounts.map(account => <div key={account.id}>
        <span><strong>{account.name}</strong><small>{account.email} · {roleLabels[account.role]}</small></span>
        {account.id === user.id ? <span className="chip">Votre compte</span> : <button className="chip" type="button" disabled={busy}
          onClick={() => manage({ action: 'account-active', id: account.id, active: !account.active })}>{account.active ? 'Désactiver' : 'Activer'}</button>}
      </div>)}</div>
    </>}
    {tab === 'info' && <form className="settings-form" onSubmit={event => submit(event, 'settings')}><h2>Informations publiques</h2>
      <label>Horaires et fermetures<textarea name="hours" rows="3" defaultValue={settings.hours} /></label>
      <label>Téléphone<input name="phone" type="tel" defaultValue={settings.phone} /></label>
      <label>Itinéraire<input name="directions" type="url" defaultValue={settings.directions} /></label>
      <label>Instagram<input name="instagram" type="url" defaultValue={settings.instagram} /></label>
      <button className="button button-dark" disabled={busy}>Enregistrer</button>
    </form>}
  </>;
}
