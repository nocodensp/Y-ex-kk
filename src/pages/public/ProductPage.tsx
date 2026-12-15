import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { supabase, errorMessage, type Product, type Zone } from '../../lib/supabase';
import { fcfa, normalizePhone, phone as fmtPhone, waLink } from '../../lib/format';
import { setSeo, snippet } from '../../lib/seo';
import { Countdown, FlashBadge, Icon, Modal, StockMeter } from '../../components/ui';
import { PublicLayout } from './PublicLayout';
import { useSettings, shopName } from '../../lib/settings';
import { toEmbed } from '../../lib/video';
import { arrivalText, freeItemsFor, offerOf } from '../../lib/price';
import { isNetworkError, OUTBOX_RESULT, queueOrder, registerOrderBackgroundSync, signalOutboxChanged, type OrderPayload, type SentOrder } from '../../lib/offlineOrders';
import { cacheProducts, isFresh, markFresh, readCachedProduct, readCachedZones, replaceCachedZones, TTL } from '../../lib/publicCatalogCache';
import { trackStoreEvent } from '../../lib/storeAnalytics';
import { watchProduct } from '../../lib/device';
import { pixelInitiateCheckout, pixelPurchase, pixelViewContent } from '../../lib/metaPixel';

const OTHER = '__autre__';

interface Form { name: string; phone: string; zone: string; zoneOther: string; landmark: string; message: string }
const EMPTY: Form = { name: '', phone: '', zone: '', zoneOther: '', landmark: '', message: '' };

export default function ProductPage() {
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const source = (params.get('src') || params.get('utm_source') || 'direct').slice(0, 30);

  const [product, setProduct] = useState<Product | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'offline'>('loading');
  const [photo, setPhoto] = useState(0);
  const [qty, setQty] = useState(1);
  const [form, setForm] = useState<Form>(EMPTY);
  const [touched, setTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ status: 'sent'; ref: string; total: number; preorder?: boolean } | { status: 'pending'; id: string; total: number } | { status: 'rejected'; message: string } | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [ended, setEnded] = useState(false);
  const [tab, setTab] = useState<'desc' | 'usage' | 'video'>('desc');
  const settings = useSettings();

  const viewed = useRef(false);
  useEffect(() => {
    viewed.current = false;
    trackStoreEvent('page_view', slug);
    let active = true;
    const show = (prod: Product, z: Zone[]) => {
      setProduct(prod); setZones([...z].sort((a, b) => a.sort_order - b.sort_order)); setState('ready');
      const price = prod.flash_ends_at && new Date(prod.flash_ends_at) < new Date() && prod.flash_end_action === 'prix_normal' && prod.old_price ? prod.old_price : prod.price;
      const pct = price === prod.price && prod.old_price && prod.old_price > prod.price && !(prod.flash_ends_at && new Date(prod.flash_ends_at) < new Date()) ? Math.round((1 - prod.price / prod.old_price) * 100) : 0;
      if (!viewed.current) { viewed.current = true; pixelViewContent({ slug: prod.slug, name: prod.name, price }); }
      setSeo({ title: `${prod.name} à ${fcfa(price)}${pct ? ` (−${pct} %)` : ''} — Dakar | ${shopName()}`, description: snippet(`${prod.name} à ${fcfa(price)}. ${prod.description} Livraison en 24 h à Dakar, paiement à la livraison.`), path: `/p/${prod.slug}` });
    };
    // 1) affichage immédiat depuis le téléphone ; 2) la base n'est consultée que si les données ont vieilli
    const load = async (force = false) => {
      if (!slug) return;
      const [cachedP, cachedZ] = await Promise.all([readCachedProduct(slug).catch(() => null), readCachedZones().catch(() => [] as Zone[])]);
      if (!active) return;
      if (cachedP) show(cachedP, cachedZ);
      const productFresh = !force && cachedP && isFresh('products', TTL.products);
      const zonesFresh = !force && cachedZ.length > 0 && isFresh('zones', TTL.zones);
      if (productFresh && zonesFresh) return;
      if (!navigator.onLine) { if (!cachedP) setState('offline'); return; }
      const [p, z] = await Promise.all([
        productFresh ? Promise.resolve({ data: cachedP, error: null }) : supabase.from('products').select('*').eq('slug', slug).eq('active', true).maybeSingle(),
        zonesFresh ? Promise.resolve({ data: cachedZ, error: null }) : supabase.from('zones').select('*').eq('active', true).order('sort_order'),
      ]);
      if (!active) return;
      const savedProduct = (p.data as Product | null) ?? (p.error ? cachedP : null);
      if (!savedProduct) { setState(p.error ? 'offline' : 'missing'); return; }
      const savedZones = (z.data as Zone[] | null) ?? cachedZ;
      if (!productFresh && p.data) void cacheProducts([savedProduct]).catch(() => {});
      if (!zonesFresh && z.data) void replaceCachedZones(z.data as Zone[]).then(() => markFresh('zones')).catch(() => {});
      show(savedProduct, savedZones);
    };
    void load();
    const onOnline = () => { setOnline(true); void load(true); };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    // stock, prix et fin de vente flash relus au retour sur la page et chaque minute tant qu'elle est affichée
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    const tick = window.setInterval(onVisible, 60_000);
    return () => { active = false; window.clearInterval(tick); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline); };
  }, [slug]);

  useEffect(() => {
    if (done?.status !== 'pending') return;
    const id = done.id;
    const onResult = (event: Event) => {
      const detail = (event as CustomEvent<{ id: string; status: string; result?: SentOrder; message?: string }>).detail;
      if (detail.id !== id) return;
      if (detail.status === 'sent' && detail.result) setDone({ status: 'sent', ref: detail.result.ref, total: detail.result.total });
      else if (detail.status === 'rejected') setDone({ status: 'rejected', message: detail.message ?? 'La commande doit être corrigée avant envoi.' });
    };
    window.addEventListener(OUTBOX_RESULT, onResult);
    signalOutboxChanged();
    void registerOrderBackgroundSync();
    return () => window.removeEventListener(OUTBOX_RESULT, onResult);
  }, [done]);

  // commande enregistrée par la plateforme (tout de suite, ou plus tard si elle attendait le réseau) = « Achat » pour Meta
  useEffect(() => {
    if (done?.status !== 'sent' || !product) return;
    pixelPurchase({ ref: done.ref, slug: product.slug, name: product.name, value: done.total, quantity: qty, preorder: done.preorder || product.availability === 'bientot' });
  }, [done, product, qty]);

  const available = product ? Math.max(0, product.stock - product.reserved) : 0;
  const zone = zones.find((z) => z.id === form.zone);
  const offer = product ? offerOf(product, ended ? Date.now() + 1000 : Date.now()) : null;
  const pre = Boolean(offer?.preorder);
  const fee = offer?.freeDelivery ? 0 : zone?.delivery_fee ?? 0;
  const subtotal = (offer?.price ?? 0) * qty;
  const free = offer ? freeItemsFor(offer, qty) : 0;
  // pièces offertes comprises : le stock doit couvrir quantité + cadeaux
  let maxQty = pre ? 20 : 1;
  if (!pre && offer) for (let n = 1; n <= 20; n++) if (n + freeItemsFor(offer, n) <= available) maxQty = n;
  const flashOver = Boolean(offer?.closed);
  const soldOut = !pre && available <= 0;
  const verb = pre ? 'réservation' : 'commande';
  // téléphone : barre « Commander » collée en bas tant que le formulaire n'est pas à l'écran
  const formRef = useRef<HTMLFormElement>(null);
  const [formSeen, setFormSeen] = useState(false);
  useEffect(() => {
    const el = formRef.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setFormSeen(e.isIntersecting || e.boundingClientRect.top < 0), { rootMargin: '0px 0px -30% 0px' });
    io.observe(el); return () => io.disconnect();
  }, [product?.id, flashOver, soldOut]);

  const problems = useMemo(() => {
    const p: Partial<Record<keyof Form, string>> = {};
    if (form.name.trim().length < 2) p.name = 'Écris ton prénom et ton nom.';
    if (!normalizePhone(form.phone)) p.phone = 'Numéro sénégalais attendu, par exemple 77 123 45 67.';
    if (!form.zone) p.zone = 'Choisis ton quartier.';
    if (form.zone === OTHER && form.zoneOther.trim().length < 2) p.zoneOther = 'Indique ton quartier.';
    return p;
  }, [form]);

  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function openConfirm(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    setError(null);
    if (Object.keys(problems).length) return;
    if (product) pixelInitiateCheckout({ slug: product.slug, name: product.name, value: subtotal + fee, quantity: qty });
    setConfirming(true);
  }

  async function send() {
    if (!product) return;
    setSending(true);
    setError(null);
    const requestId = crypto.randomUUID();
    const payload: OrderPayload = {
      p_slug: product.slug, p_quantity: qty, p_name: form.name, p_phone: form.phone,
      p_zone_id: form.zone === OTHER ? null : form.zone, p_zone_other: form.zone === OTHER ? form.zoneOther : null,
      p_landmark: form.landmark, p_message: form.message, p_source: source,
    };
    const keepOffline = async () => {
      const id = await queueOrder(payload, product.name, subtotal + fee, requestId);
      setConfirming(false);
      setDone({ status: 'pending', id, total: subtotal + fee });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    // réservation : cet appareil sera prévenu quand le produit arrive
    if (product.availability === 'bientot') void watchProduct(product.id);
    try {
      if (!navigator.onLine) { await keepOffline(); return; }
      const { data, error } = await supabase.rpc('place_order', { ...payload, p_client_request_id: requestId });
      if (error) {
        if (isNetworkError(error)) { await keepOffline(); return; }
        setConfirming(false); setError(errorMessage(error)); return;
      }
      setConfirming(false);
      setDone({ status: 'sent', ...(data as SentOrder) });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError(isNetworkError(e)
        ? 'Impossible d’enregistrer la commande sur cet appareil. Réessaie quand le réseau est revenu.'
        : !navigator.onLine ? 'Le stockage hors connexion de cet appareil est indisponible. Réessaie avec une connexion.'
        : errorMessage(e));
    } finally { setSending(false); }
  }

  if (state === 'loading') return <PublicLayout><div className="wrap empty">Chargement…</div></PublicLayout>;
  if (state === 'offline') return <PublicLayout><div className="wrap empty" style={{ minHeight: 'calc(50vh / var(--z, 1))' }}><b>Ce produit n’est pas encore disponible hors connexion</b><p>Ouvre cette page une fois avec une connexion internet pour enregistrer ses informations sur cet appareil.</p><Link className="btn btn-primary" to="/">Retour à la boutique</Link></div></PublicLayout>;
  if (state === 'missing' || !product) {
    return (
      <PublicLayout>
        <div className="wrap empty" style={{ minHeight: 'calc(50vh / var(--z, 1))' }}>
          <b>Ce produit n'est plus disponible</b>
          <p>Il a peut-être déjà été vendu. Yéex ñàkk !</p>
          <Link className="btn btn-primary" to="/">Voir les offres du moment</Link>
        </div>
      </PublicLayout>
    );
  }

  if (done) {
    return (
      <PublicLayout>
        <div className="wrap" style={{ paddingBlock: 28 }}>
          {done.status === 'pending' ? (
            <div className="panel thanks">
              <div className="check" style={{ background: 'var(--lavande)', color: 'var(--violet)' }}><Icon name="clock" size={34} /></div>
              <h1 style={{ fontStyle: 'italic', fontWeight: 800, fontSize: 26, color: 'var(--violet)', fontFamily: 'var(--display)' }}>Ta commande est bien enregistrée</h1>
              <span className="ref">Pas de connexion pour le moment · envoi automatique</span>
              <p>Tu n’as pas de connexion internet en ce moment. <b>Ta commande est gardée sur ton téléphone et partira toute seule dès que la connexion reviendra</b>, même si tu fermes l’application.</p>
              <p>Ensuite, on t’appelle pour confirmer la livraison. Tu n’as rien d’autre à faire.</p>
              <p className="muted">Le stock et le montant seront vérifiés au moment de l’envoi.</p>
              <Link className="btn btn-ghost btn-block" to="/">Retour à la boutique</Link>
            </div>
          ) : done.status === 'rejected' ? (
            <div className="panel thanks">
              <h1 style={{ fontStyle: 'italic', fontWeight: 800, fontSize: 26, color: 'var(--violet)', fontFamily: 'var(--display)' }}>Commande non transmise</h1>
              <div className="alert alert-ko">{done.message}</div>
              <p>Vérifie les informations puis réessaie. Rien n’a été confirmé auprès de la boutique.</p>
              <button className="btn btn-primary btn-block" onClick={() => setDone(null)}>Reprendre le formulaire</button>
            </div>
          ) : (
            <div className="panel thanks">
              <div className="check"><Icon name="check" size={34} /></div>
              <h1 style={{ fontStyle: 'italic', fontWeight: 800, fontSize: 26, color: 'var(--violet)', fontFamily: 'var(--display)' }}>Merci, c'est noté !</h1>
              <span className="ref">{done.preorder ? 'Réservation' : 'Commande'} {done.ref}</span>
              {done.preorder
                ? <p>Ta commande est <b>réservée</b>. Dès que le produit arrive ({arrivalText(product).toLowerCase()}), on t'appelle au <b>{fmtPhone(normalizePhone(form.phone) ?? form.phone)}</b> pour organiser la livraison. Les réservations sont servies dans l'ordre.</p>
                : <p>On t'appelle dans les <b>30 minutes</b> au <b>{fmtPhone(normalizePhone(form.phone) ?? form.phone)}</b> pour confirmer ta commande.</p>}
              <p className="muted">Rien à payer maintenant. Tu paieras <b>{fcfa(done.total)}</b> au livreur, en espèces, Wave ou Orange Money.</p>
              {settings.whatsapp && <a className="btn btn-ok btn-block" href={waLink(settings.whatsapp, `Bonjour ${shopName()}, je viens de passer la ${done.preorder ? 'réservation' : 'commande'} ${done.ref} (${product.name}).`)} target="_blank" rel="noreferrer">
                <Icon name="wa" /> Écrire sur WhatsApp
              </a>}
              <Link className="btn btn-ghost btn-block" to="/">Voir les autres offres</Link>
            </div>
          )}
        </div>
      </PublicLayout>
    );
  }

  const photos = product.photos.length ? product.photos : [];
  const video = toEmbed(product.video_url);
  // La vidéo est un élément de la galerie, juste après la première photo
  const media: ({ kind: 'photo'; src: string } | { kind: 'video' })[] = photos.map((src) => ({ kind: 'photo' as const, src }));
  if (video) media.splice(Math.min(1, media.length), 0, { kind: 'video' });
  const videoIndex = media.findIndex((m) => m.kind === 'video');
  const current = media[Math.min(photo, Math.max(0, media.length - 1))];
  const watchVideo = () => { setPhoto(videoIndex); document.querySelector('.gallery')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const sections = [
    ...(product.description ? [{ key: 'desc' as const, label: 'Description' }] : []),
    ...(product.usage_notes ? [{ key: 'usage' as const, label: "Comment l'utiliser" }] : []),
  ];
  const activeTab = sections.find((s) => s.key === tab) ? tab : sections[0]?.key;
  const discount = offer?.discount ?? 0;

  return (
    <PublicLayout>
      <div className="wrap" style={{ paddingTop: 14 }}>
        <Link to={`/?categorie=${encodeURIComponent(product.category)}${source !== 'direct' ? `&src=${encodeURIComponent(source)}` : ''}`} className="small" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none', fontWeight: 600 }}>
          <Icon name="back" size={16} /> Boutique · {product.category}
        </Link>
      </div>
      <div className="wrap product" style={{ paddingTop: 10 }}>
        <div className="pmedia">
        <div className="gallery">
          <div className={`main ${current?.kind === 'video' ? (video?.vertical ? 'is-video tall' : 'is-video wide') : ''}`}>
            {current?.kind === 'video' && video ? (
              <div className="gallery-video">
                <iframe src={video.src} title={`Vidéo ${product.name}`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen loading="lazy" />
              </div>
            ) : current?.kind === 'photo' ? <img src={current.src} alt={product.name} /> : <span className="muted">Photo bientôt disponible</span>}
            {current?.kind !== 'video' && (pre ? <span className="badge-soon">Bientôt disponible</span> : offer?.flashLive && !ended && <FlashBadge />)}
            {video && current?.kind !== 'video' && (
              <button className="video-btn" onClick={watchVideo}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg> Voir le produit en vidéo
              </button>
            )}
          </div>
          {media.length > 1 && (
            <div className="thumbs">
              {media.map((m, i) => (
                <button key={m.kind === 'photo' ? m.src : 'video'} className={`${i === photo ? 'on' : ''} ${m.kind === 'video' ? 'thumb-video' : ''}`} onClick={() => setPhoto(i)} aria-label={m.kind === 'video' ? 'Vidéo du produit' : `Photo ${i + 1}`}>
                  {m.kind === 'photo' ? <img src={m.src} alt={`${product.name} — miniature`} /> : <><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg><span>Vidéo</span></>}
                </button>
              ))}
            </div>
          )}
        </div>
        {(sections.length > 0 || video) && (
          <section className="panel pdetails" aria-label="Détails du produit">
            {sections.length > 1 ? (
              <div className="segmented" role="tablist">
                {sections.map((s) => <button key={s.key} role="tab" aria-selected={activeTab === s.key} className={activeTab === s.key ? 'on' : ''} onClick={() => setTab(s.key)}>{s.label}</button>)}
              </div>
            ) : sections.length === 1 ? <h2 style={{ fontSize: 17 }}>{sections[0].label}</h2> : null}
            {activeTab && <p className="desc">{activeTab === 'usage' ? product.usage_notes : product.description}</p>}
            {video && (
              <button className="btn btn-soft" onClick={watchVideo}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg> Voir la vidéo pour mieux découvrir le produit
              </button>
            )}
          </section>
        )}
        </div>

        <div className="stack pbuy" style={{ gap: 16 }}>
          <div className="panel">
            <h1>{product.name}</h1>
            <div className="row" style={{ alignItems: 'baseline' }}>
              <span className="price">{fcfa(offer!.price).replace(' F CFA', '')} <small>F CFA</small></span>
              {offer?.old ? <span className="old">{fcfa(offer.old)}</span> : null}
              {discount > 0 && <span className="remise">−{discount}&nbsp;%</span>}
            </div>
            {offer?.flashLive && !ended && product.flash_ends_at && (
              <div className="stack" style={{ gap: 6 }}>
                <span className="small muted">La vente se termine dans</span>
                <Countdown until={product.flash_ends_at} onEnd={() => setEnded(true)} />
              </div>
            )}
            {offer && offer.badges.length > 0 && (
              <div className="offer-tags">{offer.badges.map((b) => <span key={b} className={`offer-tag ${b.startsWith('Cadeau') ? 'gift' : ''}`}>{b}</span>)}</div>
            )}
            {pre ? (
              <div className="soon-box"><b>Pas encore arrivé · {arrivalText(product)}</b><span className="small">Réserve maintenant sans rien payer : on t'appelle dès que le produit arrive, avant tout le monde.</span></div>
            ) : <StockMeter available={available} total={product.stock} />}
          </div>

          {flashOver || soldOut ? (
            <div className="panel" style={{ textAlign: 'center' }}>
              <h2 style={{ fontStyle: 'italic', fontWeight: 800 }}>Trop tard pour celui-là !</h2>
              <p className="muted">{soldOut ? 'Tout est parti.' : 'La vente flash est terminée.'} Yéex ñàkk : la prochaine, tu seras plus rapide.</p>
              <Link className="btn btn-primary" to="/">Voir les offres du moment</Link>
            </div>
          ) : (
            <form className="panel" id="commander" ref={formRef} onSubmit={openConfirm} noValidate>
              <h2 style={{ fontSize: 19 }}>{pre ? 'Réserver le mien' : 'Commander'}</h2>
              <div className="field">
                <span>Quantité</span>
                <div className="qty">
                  <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Moins">−</button>
                  <output aria-live="polite">{qty}</output>
                  <button type="button" onClick={() => setQty((q) => Math.min(maxQty, q + 1))} aria-label="Plus">+</button>
                </div>
              </div>
              <label className="field">
                <span>Prénom et nom</span>
                <input className={`input ${touched && problems.name ? 'invalid' : ''}`} value={form.name} onChange={set('name')} autoComplete="name" placeholder="Awa Diop" />
                {touched && problems.name && <span className="err">{problems.name}</span>}
              </label>
              <label className="field">
                <span>Numéro de téléphone (WhatsApp de préférence)</span>
                <input className={`input ${touched && problems.phone ? 'invalid' : ''}`} value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" placeholder="77 123 45 67" />
                {touched && problems.phone && <span className="err">{problems.phone}</span>}
              </label>
              <label className="field">
                <span>Quartier de livraison</span>
                <select className={`select ${touched && problems.zone ? 'invalid' : ''}`} value={form.zone} onChange={set('zone')}>
                  <option value="">Choisis ton quartier</option>
                  {zones.map((z) => <option key={z.id} value={z.id}>{z.name} — livraison {fcfa(z.delivery_fee)}</option>)}
                  <option value={OTHER}>Autre quartier ou région</option>
                </select>
                {touched && problems.zone && <span className="err">{problems.zone}</span>}
              </label>
              {form.zone === OTHER && (
                <label className="field">
                  <span>Ton quartier ou ta ville</span>
                  <input className={`input ${touched && problems.zoneOther ? 'invalid' : ''}`} value={form.zoneOther} onChange={set('zoneOther')} placeholder="Thiès, Mbour…" />
                  <small>On t'indique les frais de livraison au téléphone.</small>
                  {touched && problems.zoneOther && <span className="err">{problems.zoneOther}</span>}
                </label>
              )}
              <label className="field">
                <span>Point de repère <span className="muted" style={{ fontWeight: 400 }}>(facultatif)</span></span>
                <input className="input" value={form.landmark} onChange={set('landmark')} placeholder="En face de la pharmacie, à côté de la mosquée…" />
              </label>
              <label className="field">
                <span>Un message pour nous <span className="muted" style={{ fontWeight: 400 }}>(facultatif)</span></span>
                <textarea className="textarea" value={form.message} onChange={set('message')} maxLength={500} placeholder="Couleur, horaire de livraison…" />
              </label>

              <div className="sum tab">
                <div><span>{product.name} × {qty}</span><span>{fcfa(subtotal)}</span></div>
                {free > 0 && <div><span>+ {free} offert{free > 1 ? 's' : ''}</span><span>0 F CFA</span></div>}
                <div><span>Livraison</span><span>{offer?.freeDelivery ? 'Offerte' : form.zone === OTHER ? 'à confirmer par téléphone' : zone ? fcfa(fee) : '—'}</span></div>
                <div className="tot"><span>{form.zone === OTHER && !offer?.freeDelivery ? 'Montant final' : form.zone ? 'À payer à la livraison' : 'Montant final'}</span><span>{form.zone === OTHER && !offer?.freeDelivery ? 'À confirmer par téléphone' : form.zone ? fcfa(subtotal + fee) : 'Choisis un quartier'}</span></div>
              </div>

              {error && <div className="alert alert-ko" role="alert">{error}</div>}
              <button className="btn btn-buy btn-block" type="submit" style={{ minHeight: 54, fontSize: 17 }}>{pre ? 'Réserver ma commande' : 'Passer la commande'}</button>
              <div className="trust">
                <div><Icon name="wallet" /><span><b>Rien à payer maintenant.</b> Tu paies à la livraison : espèces, Wave ou Orange Money.</span></div>
                <div><Icon name="phone" /><span>{pre ? 'On t’appelle dès l’arrivée du produit pour organiser la livraison.' : 'On t\'appelle pour confirmer avant d\'envoyer le livreur.'}</span></div>
                <div><Icon name="truck" /><span>Livraison en 24 h à Dakar.</span></div>
              </div>
            </form>
          )}
          {!(flashOver || soldOut) && offer && !formSeen && (
            <div className="buy-bar" role="region" aria-label="Commander">
              <div className="buy-bar-price"><b>{fcfa(offer.price)}</b>{product.old_price && product.old_price > offer.price && <s>{fcfa(product.old_price)}</s>}</div>
              <button type="button" className="btn btn-buy" onClick={() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{pre ? 'Réserver' : 'Commander'}</button>
            </div>
          )}

        </div>
      </div>

      {confirming && (
        <Modal label="Confirmer la commande" onClose={() => !sending && setConfirming(false)}>
          <h2>Tu confirmes ta {verb} ?</h2>
          <div className="sum tab">
            <div><span>Produit</span><b style={{ textAlign: 'right' }}>{product.name}</b></div>
            <div><span>Quantité</span><b>{qty}{free > 0 ? ` + ${free} offert${free > 1 ? 's' : ''}` : ''}</b></div>
            <div><span>Livraison à</span><b style={{ textAlign: 'right' }}>{form.zone === OTHER ? form.zoneOther : zone?.name}</b></div>
            <div><span>Téléphone</span><b>{fmtPhone(normalizePhone(form.phone) ?? '')}</b></div>
            <div className="tot"><span>{form.zone === OTHER && !offer?.freeDelivery ? 'Montant final' : 'À payer à la livraison'}</span><span>{form.zone === OTHER && !offer?.freeDelivery ? 'À confirmer par téléphone' : fcfa(subtotal + fee)}</span></div>
          </div>
          <p className="small muted">{online && navigator.onLine
            ? pre ? `Ta réservation est gardée. Rien à payer maintenant : on t'appelle dès l'arrivée du produit (${arrivalText(product).toLowerCase()}).` : "En confirmant, ta commande est envoyée à la boutique. On t'appelle ensuite pour organiser la livraison."
            : "Tu es hors connexion. La commande sera conservée sur cet appareil, puis envoyée automatiquement au retour du réseau. Elle n'est pas encore reçue par la boutique."}</p>
          <button className="btn btn-buy btn-block" onClick={send} disabled={sending} style={{ minHeight: 54 }}>
            {sending ? 'Envoi…' : online && navigator.onLine ? `Oui, je confirme ma ${verb}` : 'Enregistrer en attente'}
          </button>
          <button className="btn btn-ghost btn-block" onClick={() => setConfirming(false)} disabled={sending}>Non, revenir</button>
        </Modal>
      )}
    </PublicLayout>
  );
}
