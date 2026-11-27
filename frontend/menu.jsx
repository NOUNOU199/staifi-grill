import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, Dialog, DishThumbnail, money, orderStatus, readStorage, TicketLines, Toast, uid, useNotice } from './shared.jsx';

const words = {
  fr: {
    navMenu:'La carte', ticket:'Mon ticket', hero:['Le goût', 'du gril.'],
    intro:'Grillades, mélanges et spécialités maison. Composez votre ticket directement à table.',
    browse:'Voir la carte', houseMix:'Le Mélange', catalogue:'La carte', location:'Les Eucalyptus, Alger', team:'Espace équipe',
    featured:'Plats et grillades à la une',
    search:'Rechercher un plat', unavailable:'Épuisé', add:'Ajouter', empty:'Votre ticket est vide.', all:'Tout',
    noResults:'Aucun plat ne correspond à cette recherche.', table:'Table', scanFirst:'Scannez le QR de votre table pour créer un ticket.',
    create:'Créer mon ticket', ticketTotal:'Total', choices:'Suppléments', quantity:'Quantité', close:'Fermer',
    decrease:'Diminuer la quantité', increase:'Augmenter la quantité',
    scan:'Montrez ce QR à l’équipe de salle pour vérifier et confirmer la commande.', created:'Commande prise en charge',
    edit:'Modifier mon ticket', newOrder:'Nouvelle commande', remove:'Retirer', expired:'Ce ticket a expiré ou a été remplacé.',
    demoTable:'Essayer la table 01', call:'Appeler', directions:'Itinéraire', added:'Article ajouté au ticket.', code:'Code de secours',
    failed:'La carte est momentanément indisponible.', preparing:'En préparation', partialReady:'Partiellement prête',
    ready:'Prête', partialServed:'Partiellement servie', served:'Servie', cancelled:'Annulée', paid:'Encaissée', deducted:'non reçu(s)'
  },
  ar: {
    navMenu:'القائمة', ticket:'طلبي', hero:['نكهة', 'الشواء.'],
    intro:'مشاوي وأطباق وتخصصات الدار. حضّر تذكرتك مباشرة من طاولتك.',
    browse:'عرض القائمة', houseMix:'الميلونج', catalogue:'القائمة', location:'الكاليتوس، الجزائر', team:'فضاء الفريق',
    featured:'أطباق ومشاوي مميزة',
    search:'ابحث عن طبق', unavailable:'نفد', add:'أضف', empty:'تذكرتك فارغة.', all:'الكل',
    noResults:'لم نجد طبقاً مطابقاً.', table:'الطاولة', scanFirst:'امسح رمز طاولتك لإنشاء تذكرة.',
    create:'أنشئ تذكرتي', ticketTotal:'المجموع', choices:'إضافات', quantity:'الكمية', close:'إغلاق',
    decrease:'قلّل الكمية', increase:'زد الكمية',
    scan:'اعرض هذا الرمز على فريق الصالة لمراجعة الطلب وتأكيده.', created:'تم استلام الطلب',
    edit:'عدّل تذكرتي', newOrder:'طلب جديد', remove:'احذف', expired:'انتهت صلاحية التذكرة أو تم استبدالها.',
    demoTable:'جرّب الطاولة 01', call:'اتصل', directions:'الاتجاهات', added:'تمت إضافة الطبق.', code:'الرمز البديل',
    failed:'القائمة غير متاحة مؤقتًا.', preparing:'قيد التحضير', partialReady:'جاهز جزئيًا',
    ready:'جاهز', partialServed:'تم التقديم جزئيًا', served:'تم التقديم', cancelled:'ملغى', paid:'تم الدفع', deducted:'لم تُقدّم'
  }
};

const tableToken = new URLSearchParams(location.search).get('table');
const featuredIds = ['melange', 'carte-24', 'carte-40', 'carte-01', 'carte-26',
  'carte-11', 'carte-21', 'carte-09', 'carte-37', 'carte-42'];
const fallbackDish = { id: 'melange', image: '/assets/hero.webp', price: 300 };
const statusNames = {
  preparation: 'preparing', partiellement_prete: 'partialReady', prete: 'ready', partiellement_servie: 'partialServed',
  servie: 'served', annulee: 'cancelled', paid: 'paid'
};
const slug = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[أإآ]/g, 'ا').trim();
const cartKey = line => line.itemId + ':' + line.extras.join(',');
const selectedExtras = (item, ids) => item.extras.filter(extra => ids.includes(extra.id));
const lineTotal = (item, extras, quantity) => quantity * (item.price + extras.reduce((sum, extra) => sum + extra.price, 0));

function Featured({ dishes, copy, name }) {
  const section = useRef(null);
  const [index, setIndex] = useState(0);
  const [inView, setInView] = useState(true);
  const [canAnimate, setCanAnimate] = useState(false);
  const count = dishes.length;
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setCanAnimate(!motion.matches && !document.hidden);
    sync();
    motion.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    observer.observe(section.current);
    return () => {
      observer.disconnect();
      motion.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);
  useEffect(() => {
    if (!canAnimate || !inView || count < 2) return;
    const timer = setInterval(() => setIndex(previous => (previous + 1) % (count + 1)), 5000);
    return () => clearInterval(timer);
  }, [canAnimate, inView, count]);

  const dish = dishes[index] ?? dishes[0];
  const slides = count > 1 ? [...dishes, dishes[0]] : dishes;
  return <section className="hero-plate" id="featured-carousel" ref={section} aria-label={copy.featured}>
    <div className="hero-plate-art" aria-hidden="true">
      <div className="featured-track" dir="ltr" style={{
        transform: 'translateX(' + (-index * 100) + '%)',
        transitionDuration: index === 0 ? '0s' : undefined
      }} onTransitionEnd={event => {
        if (event.target === event.currentTarget && event.propertyName === 'transform' && index === count) setIndex(0);
      }}>
        {slides.map((item, position) => <div className="featured-slide" key={position === count ? 'loop-start' : item.id}>
          <img src={(position === 0 || position === count) && item.id === 'melange' ? '/assets/hero.webp' : item.image}
            alt="" draggable={false} width="620" height="620" loading={position < 2 ? 'eager' : 'lazy'} decoding="async"
            fetchPriority={position === 0 ? 'high' : undefined} />
        </div>)}
      </div>
    </div>
    <div className="featured-caption">
      <strong className="featured-name">{dish.id === 'melange' ? copy.houseMix : name(dish)}</strong>
      <span className="featured-price" dir="ltr">{money(dish.price)}</span>
    </div>
  </section>;
}

function DishCard({ item, lang, copy, name, open }) {
  const secondary = lang === 'fr' ? 'ar' : 'fr';
  return <article className="dish">
    <button type="button" className="dish-photo" onClick={open} aria-label={name(item)} disabled={!item.available}>
      {item.image ? <img src={item.image} loading="lazy" decoding="async" alt="" width="320" height="240" /> : <span className="photo-mark">SG</span>}
    </button>
    <div className="dish-copy">
      <div><h3>{name(item)}</h3><p className="dish-other" lang={secondary}>{item[secondary]}</p></div>
      <div className="dish-bottom"><strong>{money(item.price)}</strong>
        <button className="dish-add" type="button" onClick={open} disabled={!item.available}>{item.available ? copy.add : copy.unavailable}</button>
      </div>
    </div>
  </article>;
}

function ProductForm({ item, copy, name, onAdd }) {
  const [quantity, setQuantity] = useState(1);
  const [extras, setExtras] = useState([]);
  const count = Math.max(1, Math.min(30, Number(quantity) || 1));
  return <>
    {item.image && <div className="detail-photo"><img src={item.image} alt="" width="260" height="200" /></div>}
    <form className="dialog-body" onSubmit={event => {
      event.preventDefault();
      onAdd({ itemId: item.id, quantity: count, extras: [...extras].sort() });
    }}>
      {item.extras.length > 0 && <fieldset><legend>{copy.choices}</legend>
        {item.extras.map(extra => <label className="check-row" key={extra.id}>
          <input type="checkbox" checked={extras.includes(extra.id)} onChange={event => setExtras(
            event.target.checked ? [...extras, extra.id] : extras.filter(id => id !== extra.id)
          )} />
          <span>{name(extra)}</span><strong>+{money(extra.price)}</strong>
        </label>)}
      </fieldset>}
      <div className="product-quantity">
        <label htmlFor="dish-quantity">{copy.quantity}</label>
        <div className="stepper" dir="ltr">
          <button type="button" onClick={() => setQuantity(count - 1)} aria-label={copy.decrease} disabled={count <= 1}>−</button>
          <input id="dish-quantity" type="number" inputMode="numeric" min="1" max="30" value={quantity} onChange={event => setQuantity(event.target.value)} required />
          <button type="button" onClick={() => setQuantity(count + 1)} aria-label={copy.increase} disabled={count >= 30}>+</button>
        </div>
      </div>
      <button className="button button-red full" type="submit">{copy.add} · {money(lineTotal(item, selectedExtras(item, extras), count))}</button>
    </form>
  </>;
}

function Cart({ cart, product, table, tableLabel, copy, name, change, create, busy, error }) {
  const rows = cart.filter(line => product(line.itemId)).map(line => {
    const item = product(line.itemId);
    const extras = selectedExtras(item, line.extras);
    return { line, item, extras, total: lineTotal(item, extras, line.quantity) };
  });
  return <div className="dialog-body">
    <p className="muted">{tableLabel}</p>
    {rows.map(({ line, item, extras, total }) => <div className="cart-line" key={cartKey(line)}>
      <div className="line-dish">
        <DishThumbnail src={item.image} />
        <div><strong>{name(item)}</strong><p>{extras.map(name).join(', ')}</p>
          <div className="stepper" dir="ltr">
            <button type="button" onClick={() => change(line, -1)} disabled={busy} aria-label={copy.decrease + ' · ' + name(item)}>−</button>
            <span aria-live="polite">{line.quantity}</span>
            <button type="button" onClick={() => change(line, 1)} disabled={busy || line.quantity >= 30} aria-label={copy.increase + ' · ' + name(item)}>+</button>
          </div>
        </div>
      </div>
      <div className="cart-line-end"><strong className="line-price">{money(total)}</strong>
        <button type="button" className="text-button" onClick={() => change(line, -line.quantity)} disabled={busy}>{copy.remove}</button>
      </div>
    </div>)}
    {rows.length ? <div className="bill-total"><span>{copy.ticketTotal}</span><strong>{money(rows.reduce((sum, row) => sum + row.total, 0))}</strong></div> : <p>{copy.empty}</p>}
    <button className="button button-red full" type="button" onClick={create} disabled={!table?.active || !rows.length || busy}>{copy.create}</button>
    <p role="alert" className="inline-error">{error}</p>
  </div>;
}

const isExpired = ticket => !ticket.order && (ticket.replaced || ticket.expiresAt <= Date.now());

function CustomerTicket({ ticket, copy, name, product, edit, busy, expired, error }) {
  const { order } = ticket;
  const status = order && orderStatus(order);
  return <div className="dialog-body ticket-body">
    <p className="ticket-ref">{copy.table} {ticket.tableLabel}{order && ' · ' + order.number}</p>
    {status && <strong className="status-pill ticket-status" data-order-status={status}>{copy[statusNames[status]]}</strong>}
    {expired ? <p className="inline-error">{copy.expired}</p> : <>
      <img className="ticket-qr" width="220" height="220" alt="QR ticket" src={'/api/tickets/' + ticket.token + '/qr'} />
      {!order && <p>{copy.scan}</p>}
      <p className="ticket-code">{copy.code} <strong>{ticket.code}</strong></p>
    </>}
    <TicketLines lines={order?.lines ?? ticket.lines} name={name} image={id => product(id)?.image}
      deductedText={quantity => quantity + ' ' + copy.deducted} />
    <div className="bill-total"><span>{copy.ticketTotal}</span><strong>{money(order?.total ?? ticket.total)}</strong></div>
    <button className="button button-dark full" type="button" onClick={edit} disabled={busy}>{copy[order ? 'newOrder' : 'edit']}</button>
    <p className="inline-error" role="alert">{error}</p>
  </div>;
}

function Menu() {
  const [lang, setLang] = useState(() => localStorage.getItem('staifi-language') === 'ar' ? 'ar' : 'fr');
  const [menu, setMenu] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [category, setCategory] = useState('plats');
  const [query, setQuery] = useState('');
  const [cart, setCart] = useState(() => {
    const saved = readStorage(localStorage, 'staifi-cart', []);
    return Array.isArray(saved) ? saved.filter(line => line && Array.isArray(line.extras) &&
      Number.isInteger(line.quantity) && line.quantity > 0 && line.quantity <= 30) : [];
  });
  const [ticket, setTicket] = useState(() => readStorage(sessionStorage, 'staifi-ticket', null));
  const [panel, setPanel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  const [message, notify] = useNotice();
  const priorTicket = useRef(null);
  const requestId = useRef(null);
  const submitting = useRef(false);
  const copy = words[lang];
  const name = item => item[lang] ?? item.fr;
  const product = id => menu?.products.find(item => item.id === id);
  const tableLabel = menu?.table?.active ? menu.table.room + ' · ' + copy.table + ' ' + menu.table.label : copy.scanFirst;
  const count = cart.reduce((sum, line) => sum + line.quantity, 0);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('staifi-language', lang);
  }, [lang]);
  useEffect(() => { localStorage.setItem('staifi-cart', JSON.stringify(cart)); }, [cart]);
  useEffect(() => {
    if (ticket) sessionStorage.setItem('staifi-ticket', JSON.stringify(ticket));
    else sessionStorage.removeItem('staifi-ticket');
  }, [ticket]);
  useEffect(() => {
    async function load() {
      const data = await api('/api/menu' + (tableToken ? '?table=' + encodeURIComponent(tableToken) : ''));
      let saved = readStorage(sessionStorage, 'staifi-ticket', null);
      if (saved && saved.tableId === undefined) {
        try { saved = await api('/api/tickets/' + saved.token); } catch {}
      }
      if (saved && data.table?.active && data.table.id !== saved.tableId) {
        priorTicket.current = saved.token;
        api('/api/tickets/' + saved.token + '/invalidate', {}).catch(() => {});
        saved = null;
      }
      setTicket(saved);
      setCart(lines => lines.filter(line => data.products.some(item => item.id === line.itemId)));
      setMenu(data);
    }
    load().catch(() => setLoadFailed(true));
  }, []);

  const token = ticket?.token;
  const terminal = Boolean(ticket?.order?.paidAt || ticket?.order?.status === 'annulee');
  useEffect(() => {
    if (panel?.type !== 'ticket' || !token || busy || terminal) return;
    let active = true;
    let timer;
    async function refresh() {
      try {
        const latest = await api('/api/tickets/' + token);
        if (active) {
          setTicket(previous => previous?.token === token && JSON.stringify(previous) !== JSON.stringify(latest) ? latest : previous);
          setExpired(isExpired(latest));
        }
      } catch {
        setExpired(previous => active && !ticket?.order && ticket?.expiresAt <= Date.now() ? true : previous);
      }
      if (active) timer = setTimeout(refresh, 3500);
    }
    refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [panel?.type, token, busy, terminal, ticket?.expiresAt, Boolean(ticket?.order)]);

  function open(type, item) {
    if (type === 'ticket' && ticket) setExpired(isExpired(ticket));
    setError('');
    setPanel({ type, item });
  }

  function add(line) {
    setCart(lines => {
      if (!lines.some(existing => cartKey(existing) === cartKey(line))) return [...lines, line];
      return lines.map(existing => cartKey(existing) === cartKey(line) ?
        { ...existing, quantity: Math.min(30, existing.quantity + line.quantity) } : existing);
    });
    requestId.current = null;
    setPanel(null);
    notify(copy.added);
  }

  function change(line, delta) {
    setCart(lines => lines.map(existing => cartKey(existing) === cartKey(line) ?
      { ...existing, quantity: Math.min(30, existing.quantity + delta) } : existing).filter(entry => entry.quantity > 0));
    requestId.current = null;
    setError('');
  }

  async function submit(operation) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try { await operation(); }
    catch (failure) { setError(failure.message); }
    finally { submitting.current = false; setBusy(false); }
  }

  function create() {
    submit(async () => {
      requestId.current ??= uid();
      const created = await api('/api/tickets', {
        table: tableToken, requestId: requestId.current, items: cart, previousToken: priorTicket.current
      });
      requestId.current = null;
      priorTicket.current = null;
      setTicket(created);
      setExpired(isExpired(created));
      open('ticket');
    });
  }

  function edit() {
    submit(async () => {
      if (ticket.order) setCart([]);
      else if (!isExpired(ticket)) {
        const latest = await api('/api/tickets/' + ticket.token + '/invalidate', {});
        if (latest.order) { setTicket(latest); return; }
      }
      priorTicket.current = ticket.order ? null : ticket.token;
      requestId.current = null;
      setTicket(null);
      open('cart');
    });
  }

  const featured = featuredIds.map(product).filter(item => item?.image);
  const groups = [{ id: 'all', fr: words.fr.all, ar: words.ar.all }, ...(menu?.categories ?? [])];
  const needle = slug(query);
  const dishes = menu?.products.filter(item => needle ? slug(item.fr + ' ' + item.ar).includes(needle)
    : category === 'all' || item.category === category);
  const modalTitle = panel?.type === 'product' ? name(panel.item) : panel?.type === 'ticket' && ticket?.order ? copy.created : copy.ticket;
  return <>
    <header className="menu-header">
      <a className="brand" href="#accueil" aria-label="Staifi Grill"><img src="/assets/logo.webp" alt="" width="53" height="53" /><span>Staifi<span> Grill</span></span></a>
      <nav className="menu-nav" aria-label={copy.navMenu}><a href="#carte">{copy.navMenu}</a></nav>
      <div className="header-controls"><button className="lang-switch" type="button" lang={lang === 'fr' ? 'ar' : 'fr'}
        onClick={() => setLang(lang === 'fr' ? 'ar' : 'fr')}>{lang === 'fr' ? 'العربية' : 'Français'}</button></div>
    </header>
    <main id="accueil">
      <section className="menu-hero">
        <div className="hero-copy">
          <p className="hero-ar" lang="ar" dir="rtl">شواي السطايفي</p>
          <h1>{copy.hero[0]}<br />{copy.hero[1]}</h1>
          <p className="hero-description">{copy.intro}</p>
          <div className="hero-actions">
            <a className="button button-red" href="#carte">{copy.browse}</a>
            {menu && <span className="hero-table">{menu.demoTable ? <a className="demo-link" href={'/?table=' + menu.demoTable}>{copy.demoTable}</a> : tableLabel}</span>}
          </div>
        </div>
        <Featured dishes={featured.length ? featured : [fallbackDish]} copy={copy} name={name} />
      </section>
      <section id="carte" className="catalogue">
        <div className="catalogue-title">
          <div><h2>{copy.catalogue}</h2>{menu && <p>{tableLabel}</p>}</div>
          <label className="search"><span aria-hidden="true">⌕</span>
            <input type="search" autoComplete="off" placeholder={copy.search} aria-label={copy.search} value={query}
              onChange={event => {
                setQuery(event.target.value);
                if (event.target.value) setCategory('all');
              }} />
          </label>
        </div>
        {menu && <nav className="categories" aria-label={lang === 'ar' ? 'الفئات' : 'Catégories'}>
          {groups.map(group => <button type="button" className={'category' + (category === group.id ? ' selected' : '')} aria-pressed={category === group.id}
            onClick={() => { setCategory(group.id); setQuery(''); }} key={group.id}>{name(group)}</button>)}
        </nav>}
        <div className="dish-grid">{dishes?.length ? dishes.map(item => <DishCard key={item.id} item={item} copy={copy}
          lang={lang} name={name} open={() => ticket ? open('ticket') : open('product', item)} />) :
          <p role="status" className="empty">{loadFailed ? copy.failed : menu ? copy.noResults : lang === 'ar' ? 'جارٍ تحميل القائمة…' : 'Chargement de la carte…'}</p>}</div>
      </section>
    </main>
    <footer id="restaurant" className="menu-footer">
      <div><h2>Staifi Grill</h2><p>{copy.location}</p></div>
      <div id="contact">{menu?.settings.hours && <p>{menu.settings.hours}</p>}
        {menu?.settings.phone && <a href={'tel:' + menu.settings.phone}>{copy.call}</a>}
        {menu?.settings.directions && <a href={menu.settings.directions}>{copy.directions}</a>}
        {menu?.settings.instagram && <a href={menu.settings.instagram}>Instagram</a>}
      </div>
      <a href="/admin">{copy.team}</a>
    </footer>
    {menu && (count > 0 || ticket) && <button className="button button-red mobile-ticket" id="mobile-ticket" type="button" onClick={() => open(ticket ? 'ticket' : 'cart')}>
      <span>{copy.ticket}</span><span className="count">{count}</span>
    </button>}
    <Dialog id="menu-dialog" title={modalTitle} open={Boolean(panel)} closeLabel={copy.close} onClose={() => { if (!submitting.current) setPanel(null); }}>
      {panel?.type === 'product' && <ProductForm key={panel.item.id} item={panel.item} copy={copy} name={name} onAdd={add} />}
      {panel?.type === 'cart' && <Cart cart={cart} product={product} table={menu.table} tableLabel={tableLabel} copy={copy} name={name}
        change={change} create={create} busy={busy} error={error} />}
      {panel?.type === 'ticket' && ticket && <CustomerTicket ticket={ticket} copy={copy} name={name} product={product} expired={expired}
        error={error} busy={busy} edit={edit} />}
    </Dialog>
    <Toast message={message} />
  </>;
}

createRoot(document.getElementById('menu-app')).render(<Menu />);
