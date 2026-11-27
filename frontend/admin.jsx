import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import jsQR from 'jsqr';
import { api, Dialog, money, Toast, useNotice } from './shared.jsx';
import { capabilities } from '../shared/order.js';
import { DeductItem, EditOrder, OrderDetails } from './admin-order.jsx';
import { actions, formData, Kitchen, Login, Orders, roleLabels, Sales, Settings, Tables } from './admin-views.jsx';


const pages = [
  ['tables', 'Tables', 'Plan de salle', role => role !== 'kitchen'],
  ['orders', 'Commandes', 'Préparation et service', role => role !== 'kitchen'],
  ['kitchen', 'Cuisine', 'À préparer', role => capabilities(role).kitchen],
  ['cash', 'Caisse', 'Encaissements', role => capabilities(role).cashier],
  ['sales', 'Ventes', 'Statistiques', role => role === 'manager'],
  ['settings', 'Réglages', 'Tables, équipe et menu', role => role === 'manager']
];

function Scanner({ scan, busy, error }) {
  const video = useRef(null);
  const camera = useRef(null);
  const [cameraState, setCameraState] = useState('');
  const [cameraError, setCameraError] = useState('');
  const scanLatest = useRef(scan);
  useEffect(() => { scanLatest.current = scan; }, [scan]);
  function stop() {
    const current = camera.current;
    if (!current) return;
    camera.current = null;
    cancelAnimationFrame(current.frame);
    current.stream?.getTracks().forEach(track => track.stop());
  }
  useEffect(() => stop, []);

  async function startCamera() {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Caméra indisponible. Saisissez le code de secours.');
      return;
    }
    stop();
    const current = {};
    camera.current = current;
    setCameraState('starting');
    const player = video.current;
    try {
      current.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (camera.current !== current) {
        current.stream.getTracks().forEach(track => track.stop());
        return;
      }
      player.srcObject = current.stream;
      setCameraState('playing');
      await player.play();
    } catch {
      if (camera.current !== current) return;
      stop();
      setCameraState('');
      setCameraError('Accès caméra indisponible. Saisissez le code de secours.');
      return;
    }
    if (camera.current !== current) return;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    let last = 0;
    function frame(now) {
      if (camera.current !== current) return;
      if (now - last > 120 && player.readyState >= 2 && player.videoWidth) {
        last = now;
        canvas.width = Math.min(player.videoWidth, 560);
        canvas.height = Math.round(canvas.width * player.videoHeight / player.videoWidth);
        context.drawImage(player, 0, 0, canvas.width, canvas.height);
        const image = context.getImageData(0, 0, canvas.width, canvas.height);
        const found = jsQR(image.data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
        if (found?.data) {
          stop();
          setCameraState('');
          scanLatest.current(found.data);
          return;
        }
      }
      current.frame = requestAnimationFrame(frame);
    }
    current.frame = requestAnimationFrame(frame);
  }

  return <>
    <video ref={video} className="scan-video" playsInline muted hidden={cameraState !== 'playing'} />
    <p className="muted">Utilisez le QR du ticket client ou son code de secours.</p>
    <button className="button button-dark" type="button" onClick={startCamera} disabled={busy || cameraState !== ''}>Activer la caméra</button>
    <form className="scan-form" onSubmit={event => {
      event.preventDefault();
      stop();
      setCameraState('');
      setCameraError('');
      scan(formData(event.currentTarget).code);
    }}>
      <label>Code du ticket<input name="code" required maxLength="140" placeholder="Code de secours" autoComplete="off" /></label>
      <button className="button button-red" disabled={busy}>Ouvrir le ticket</button>
    </form>
    <p className="inline-error" role="alert">{error || cameraError}</p>
  </>;
}

function ConfirmOrder({ order, action, perform, busy, error, back }) {
  return <form className="settings-form confirmation" onSubmit={event => {
    event.preventDefault();
    perform(action, { reason: formData(event.currentTarget).reason });
  }}>
    <p>{order.number} · Table {order.tableLabel} · <strong>{money(order.total)}</strong></p>
    {action !== 'pay' && <label>Motif<textarea name="reason" maxLength="300" required rows="3" /></label>}
    <button className="button button-red" disabled={busy}>Confirmer</button>
    <button className="button button-light" type="button" onClick={back} disabled={busy}>Retour à la commande</button>
    <p role="alert" className="inline-error">{error}</p>
  </form>;
}

function TableQR({ table, room }) {
  const src = '/api/tables/' + table.token + '/qr';
  return <>
    <div className="printable-qr"><p>{room.name}</p><h3>Table {table.label}</h3>
      <img src={src} width="270" height="270" alt={'QR de la table ' + table.label} /><p>Scannez pour ouvrir la carte</p>
    </div>
    <div className="action-list">
      <a className="button button-dark" href={src} download={'staifi-table-' + table.label + '.png'}>Télécharger le QR</a>
      <button className="button button-light" type="button" onClick={() => window.print()}>Imprimer</button>
      <a className="text-button" href={'/?table=' + table.token}>Ouvrir la carte</a>
    </div>
  </>;
}

function Admin() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [demo, setDemo] = useState(null);
  const [view, setView] = useState('tables');
  const [snapshot, setSnapshot] = useState(null);
  const [stats, setStats] = useState(null);
  const [panel, setPanel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, notify] = useNotice();
  const pending = useRef(false);
  const overviewRequest = useRef(0);

  function clearSession(message = '') {
    overviewRequest.current++;
    setUser(null);
    setSnapshot(null);
    setStats(null);
    setPanel(null);
    setError(message);
  }

  async function refresh() {
    const request = ++overviewRequest.current;
    const data = await api('/api/overview');
    if (request !== overviewRequest.current) return;
    setSnapshot(data);
    setPanel(current => {
      if (current?.type !== 'order') return current;
      const latest = data.orders.find(order => order.id === current.order.id);
      return latest?.revision > current.order.revision ? { ...current, order: latest } : current;
    });
  }

  async function begin(account) {
    await refresh();
    setView(account.role === 'kitchen' ? 'kitchen' : account.role === 'cashier' ? 'cash' : 'tables');
    setUser(account);
  }

  useEffect(() => {
    async function initialize() {
      const session = await api('/api/session');
      setDemo(session.demo);
      if (session.user) await begin(session.user);
    }
    initialize().catch(error => setError(error.message)).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!user || !['tables', 'cash', 'orders', 'kitchen'].includes(view)) return;
    let active = true;
    const timer = setInterval(() => {
      if (pending.current) return;
      refresh().catch(error => {
        if (active && error.status === 401) clearSession(error.message);
      });
    }, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [user, view]);

  async function run(operation, destination = 'toast') {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    setError('');
    try { await operation(); return true; }
    catch (error) {
      if (error.status === 401 && user) clearSession(error.message);
      else if (destination === 'inline') setError(error.message);
      else notify(error.message, true);
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function show(next) { setError(''); setPanel(next); }
  function openScanner() { if (!pending.current) show({ type: 'scan' }); }
  const orderByNumber = async number => (await api('/api/orders/find?number=' + encodeURIComponent(number))).order;
  function openOrder(number) {
    return run(async () => show({ type: 'order', order: await orderByNumber(number) }));
  }
  function login(input) {
    return run(async () => begin((await api('/api/login', input)).user), 'inline');
  }
  function loadStats(input = {}) {
    return run(async () => setStats(await api('/api/stats?' + new URLSearchParams(input))));
  }
  function selectView(next) {
    if (pending.current) return;
    setView(next);
    if (next === 'sales') loadStats();
  }
  function scan(code) {
    return run(async () => {
      const { order, ticket } = await api('/api/scan', { code });
      if (order) {
        show({ type: 'order', order });
        notify('Commande retrouvée.');
      } else if (capabilities(user.role).floor) {
        show({ type: 'review', ticket });
      } else {
        setError('Ce ticket attend la confirmation de la salle.');
      }
    }, 'inline');
  }
  function launch(changes) {
    return run(async () => {
      const { order, existing } = await api('/api/orders/launch', { token: panel.ticket.token, ...changes });
      show({ type: 'order', order });
      notify(existing ? 'Commande déjà lancée.' : 'Commande envoyée en cuisine · Table ' + order.tableLabel);
      await refresh();
    }, 'inline');
  }
  function perform(action, fields = {}) {
    const current = panel.order;
    return run(async () => {
      let result;
      try {
        result = await api('/api/orders/' + current.id, { action, revision: current.revision, ...fields });
      } catch (error) {
        if (error.status !== 409) throw error;
        show({ type: 'order', order: await orderByNumber(current.number) });
        setError(error.message);
        return;
      }
      show({ type: 'order', order: result.order });
      notify(action === 'pay' ? 'Paiement confirmé · ' + money(result.order.total) : 'Commande mise à jour.');
      await refresh();
    }, 'inline');
  }
  function manage(input) {
    return run(async () => {
      await api('/api/manage', input);
      await refresh();
      notify('Modification enregistrée.');
    });
  }

  const order = panel?.order;
  const titles = {
    scan: 'Scanner un ticket', order: order?.number, edit: 'Modifier ' + order?.number,
    review: 'Vérifier la commande', deduct: 'Article non reçu',
    confirm: actions[panel?.action], print: 'Table ' + panel?.table?.label
  };
  return <>
    <div id="admin-content">
      {loading ? <p className="loading-screen" role="status">Chargement de l’espace équipe…</p> :
        !user ? <Login demo={demo} error={error} busy={busy} onLogin={login} /> :
        <div className="dashboard">
          <aside className="sidebar">
            <a className="brand" href="/"><img src="/assets/logo.webp" alt="" width="46" height="46" /><span>Staifi Grill</span></a>
            <nav className="admin-nav" aria-label="Espace équipe">
              {pages.filter(([, , , allowed]) => !allowed || allowed(user.role)).map(([id, label, hint]) =>
                <button type="button" key={id} aria-current={view === id ? 'page' : undefined} onClick={() => selectView(id)}>
                  <span>{label}</span><small>{hint}</small>
                </button>)}
            </nav>
            <div className="sidebar-user"><b>{user.name}</b><span>{roleLabels[user.role]}</span>
              <button className="text-button" type="button" disabled={busy} onClick={() => run(async () => {
                await api('/api/logout', {});
                clearSession();
              })}>Déconnexion</button>
            </div>
          </aside>
          <main className="admin-main">
            {['cash', 'tables'].includes(view) && <Tables key={view} snapshot={snapshot}
              cash={view === 'cash'} openScanner={openScanner} openOrder={openOrder} />}
            {view === 'orders' && <Orders orders={snapshot.orders} openScanner={openScanner} openOrder={openOrder} />}
            {view === 'kitchen' && <Kitchen orders={snapshot.orders} openOrder={openOrder} />}
            {view === 'sales' && <Sales stats={stats} busy={busy} loadStats={loadStats} />}
            {view === 'settings' && <Settings snapshot={snapshot} user={user} manage={manage} busy={busy}
              openQR={(table, room) => show({ type: 'print', table, room })} />}
          </main>
        </div>}
    </div>
    <Dialog id="admin-dialog" className="admin-dialog" open={Boolean(panel)} title={titles[panel?.type]}
      onClose={() => { if (!pending.current) show(null); }}>
      {panel && <div className="dialog-body" key={panel.type}>
        {panel.type === 'scan' && <Scanner scan={scan} busy={busy} error={error} />}
        {panel.type === 'order' && <OrderDetails order={order} role={user.role} busy={busy} error={error} perform={perform}
          showEdit={() => show({ type: 'edit', order })} confirm={action => show({ type: 'confirm', order, action })}
          showDeduct={lineId => show({ type: 'deduct', order, lineId })} />}
        {panel.type === 'edit' && <EditOrder order={order} busy={busy} error={error} save={changes => perform('edit', changes)} back={() => show({ type: 'order', order })} />}
        {panel.type === 'review' && <EditOrder order={panel.ticket} review busy={busy} error={error} save={launch}
          back={openScanner} />}
        {panel.type === 'deduct' && <DeductItem order={order} line={order.lines.find(line => line.id === panel.lineId)}
          busy={busy} error={error} perform={perform} back={() => show({ type: 'order', order })} />}
        {panel.type === 'confirm' && <ConfirmOrder order={order} action={panel.action} busy={busy} error={error}
          perform={perform} back={() => show({ type: 'order', order })} />}
        {panel.type === 'print' && <TableQR table={panel.table} room={panel.room} />}
      </div>}
    </Dialog>
    <Toast message={message} />
  </>;
}

createRoot(document.getElementById('admin-app')).render(<Admin />);
