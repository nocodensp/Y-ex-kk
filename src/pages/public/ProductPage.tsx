import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { supabase, errorMessage, type Product, type Zone } from '../../lib/supabase';
import { fcfa, normalizePhone, phone as fmtPhone, waLink } from '../../lib/format';
import { Countdown, FlashBadge, Icon, Modal, StockMeter } from '../../components/ui';
import { PublicLayout } from './PublicLayout';
import { useSettings } from '../../lib/settings';
import { toEmbed } from '../../lib/video';

const OTHER = '__autre__';

interface Form { name: string; phone: string; zone: string; zoneOther: string; landmark: string; message: string }
const EMPTY: Form = { name: '', phone: '', zone: '', zoneOther: '', landmark: '', message: '' };

export default function ProductPage() {
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const source = (params.get('src') || params.get('utm_source') || 'direct').slice(0, 30);

  const [product, setProduct] = useState<Product | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');
  const [photo, setPhoto] = useState(0);
  const [qty, setQty] = useState(1);
  const [form, setForm] = useState<Form>(EMPTY);
  const [touched, setTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ ref: string; total: number } | null>(null);
  const [ended, setEnded] = useState(false);
  const [showVideo, setShowVideo] = useState(false);
  const settings = useSettings();

  useEffect(() => {
    (async () => {
      const [p, z] = await Promise.all([
        supabase.from('products').select('*').eq('slug', slug).eq('active', true).maybeSingle(),
        supabase.from('zones').select('*').eq('active', true).order('sort_order'),
      ]);
      if (!p.data) { setState('missing'); return; }
      setProduct(p.data as Product);
      setZones((z.data ?? []) as Zone[]);
      setState('ready');
      document.title = `${(p.data as Product).name} — Yéex Ñàkk`;
    })();
  }, [slug]);

  const available = product ? Math.max(0, product.stock - product.reserved) : 0;
  const zone = zones.find((z) => z.id === form.zone);
  const fee = zone?.delivery_fee ?? 0;
  const subtotal = (product?.price ?? 0) * qty;
  const flashOver = ended || Boolean(product?.flash_ends_at && new Date(product.flash_ends_at) < new Date());
  const soldOut = available <= 0;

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
    setConfirming(true);
  }

  async function send() {
    if (!product) return;
    setSending(true);
    setError(null);
    const { data, error } = await supabase.rpc('place_order', {
      p_slug: product.slug, p_quantity: qty, p_name: form.name, p_phone: form.phone,
      p_zone_id: form.zone === OTHER ? null : form.zone, p_zone_other: form.zone === OTHER ? form.zoneOther : null,
      p_landmark: form.landmark, p_message: form.message, p_source: source,
    });
    setSending(false);
    if (error) { setConfirming(false); setError(errorMessage(error)); return; }
    setConfirming(false);
    setDone(data as { ref: string; total: number });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (state === 'loading') return <PublicLayout><div className="wrap empty">Chargement…</div></PublicLayout>;
  if (state === 'missing' || !product) {
    return (
      <PublicLayout>
        <div className="wrap empty" style={{ minHeight: '50vh' }}>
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
          <div className="panel thanks">
            <div className="check"><Icon name="check" size={34} /></div>
            <h1 style={{ fontStyle: 'italic', fontWeight: 800, fontSize: 26, color: 'var(--violet)', fontFamily: 'var(--display)' }}>Merci, c'est noté !</h1>
            <span className="ref">Commande {done.ref}</span>
            <p>On t'appelle dans les <b>30 minutes</b> au <b>{fmtPhone(normalizePhone(form.phone) ?? form.phone)}</b> pour confirmer ta commande.</p>
            <p className="muted">Rien à payer maintenant. Tu paies <b>{fcfa(done.total)}</b> au livreur, en espèces, Wave ou Orange Money.</p>
            {settings.whatsapp && <a className="btn btn-ok btn-block" href={waLink(settings.whatsapp, `Bonjour Yéex Ñàkk, je viens de passer la commande ${done.ref} (${product.name}).`)} target="_blank" rel="noreferrer">
              <Icon name="wa" /> Écrire sur WhatsApp
            </a>}
            <Link className="btn btn-ghost btn-block" to="/">Voir les autres offres</Link>
          </div>
        </div>
      </PublicLayout>
    );
  }

  const photos = product.photos.length ? product.photos : [];
  const video = toEmbed(product.video_url);
  const discount = product.old_price && product.old_price > product.price
    ? Math.round((1 - product.price / product.old_price) * 100) : 0;

  return (
    <PublicLayout>
      <div className="wrap" style={{ paddingTop: 14 }}>
        <Link to={`/?categorie=${encodeURIComponent(product.category)}${source !== 'direct' ? `&src=${encodeURIComponent(source)}` : ''}`} className="small" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none', fontWeight: 600 }}>
          <Icon name="back" size={16} /> Boutique · {product.category}
        </Link>
      </div>
      <div className="wrap product" style={{ paddingTop: 10 }}>
        <div className="gallery">
          <div className="main">
            {photos.length ? <img src={photos[photo]} alt={product.name} /> : <span className="muted">Photo bientôt disponible</span>}
            {product.flash_ends_at && !flashOver && <FlashBadge />}
            {video && (
              <button className="video-btn" onClick={() => setShowVideo(true)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg> Voir la vidéo
              </button>
            )}
          </div>
          {photos.length > 1 && (
            <div className="thumbs">
              {photos.map((src, i) => (
                <button key={src} className={i === photo ? 'on' : ''} onClick={() => setPhoto(i)} aria-label={`Photo ${i + 1}`}>
                  <img src={src} alt="" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="stack" style={{ gap: 16 }}>
          <div className="panel">
            <h1>{product.name}</h1>
            <div className="row" style={{ alignItems: 'baseline' }}>
              <span className="price">{fcfa(product.price).replace(' F CFA', '')} <small>F CFA</small></span>
              {product.old_price ? <span className="old">{fcfa(product.old_price)}</span> : null}
              {discount > 0 && <span className="remise">−{discount}&nbsp;%</span>}
            </div>
            {product.flash_ends_at && !flashOver && (
              <div className="stack" style={{ gap: 6 }}>
                <span className="small muted">La vente se termine dans</span>
                <Countdown until={product.flash_ends_at} onEnd={() => setEnded(true)} />
              </div>
            )}
            <StockMeter available={available} total={product.stock} />
          </div>

          {flashOver || soldOut ? (
            <div className="panel" style={{ textAlign: 'center' }}>
              <h2 style={{ fontStyle: 'italic', fontWeight: 800 }}>Trop tard pour celui-là !</h2>
              <p className="muted">{soldOut ? 'Tout est parti.' : 'La vente flash est terminée.'} Yéex ñàkk : la prochaine, tu seras plus rapide.</p>
              <Link className="btn btn-primary" to="/">Voir les offres du moment</Link>
            </div>
          ) : (
            <form className="panel" onSubmit={openConfirm} noValidate>
              <h2 style={{ fontSize: 19 }}>Commander</h2>
              <div className="field">
                <span>Quantité</span>
                <div className="qty">
                  <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Moins">−</button>
                  <output aria-live="polite">{qty}</output>
                  <button type="button" onClick={() => setQty((q) => Math.min(Math.min(20, available), q + 1))} aria-label="Plus">+</button>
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
                <div><span>Livraison</span><span>{form.zone === OTHER ? 'à confirmer' : zone ? fcfa(fee) : '—'}</span></div>
                <div className="tot"><span>À payer à la livraison</span><span>{fcfa(subtotal + fee)}</span></div>
              </div>

              {error && <div className="alert alert-ko" role="alert">{error}</div>}
              <button className="btn btn-buy btn-block" type="submit" style={{ minHeight: 54, fontSize: 17 }}>Passer la commande</button>
              <div className="trust">
                <div><Icon name="wallet" /><span><b>Rien à payer maintenant.</b> Tu paies à la livraison : espèces, Wave ou Orange Money.</span></div>
                <div><Icon name="phone" /><span>On t'appelle pour confirmer avant d'envoyer le livreur.</span></div>
                <div><Icon name="truck" /><span>Livraison en 24 h à Dakar.</span></div>
              </div>
            </form>
          )}

          {product.description && (
            <div className="panel">
              <h2 style={{ fontSize: 17 }}>Description</h2>
              <p className="desc">{product.description}</p>
            </div>
          )}
          {product.usage_notes && (
            <div className="panel">
              <h2 style={{ fontSize: 17 }}>Comment l'utiliser</h2>
              <p className="desc">{product.usage_notes}</p>
              {video && <button className="btn btn-soft" onClick={() => setShowVideo(true)}>Voir la démonstration en vidéo</button>}
            </div>
          )}
        </div>
      </div>

      {showVideo && video && (
        <Modal label="Vidéo du produit" onClose={() => setShowVideo(false)}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ fontSize: 18 }}>{product.name}</h2>
            <button className="icon-btn" style={{ background: 'var(--lavande)', color: 'var(--violet)' }} onClick={() => setShowVideo(false)} aria-label="Fermer la vidéo"><Icon name="x" /></button>
          </div>
          <div className="video-frame" style={{ aspectRatio: video.vertical ? '9 / 16' : '16 / 9', maxHeight: '70vh', marginInline: 'auto', width: video.vertical ? 'min(100%, 40vh)' : '100%' }}>
            <iframe src={video.src} title={`Vidéo ${product.name}`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen loading="lazy" />
          </div>
          <button className="btn btn-buy btn-block" onClick={() => { setShowVideo(false); document.querySelector('form.panel')?.scrollIntoView({ behavior: 'smooth' }); }}>Je le commande</button>
        </Modal>
      )}

      {confirming && (
        <Modal label="Confirmer la commande" onClose={() => !sending && setConfirming(false)}>
          <h2>Tu confirmes ta commande ?</h2>
          <div className="sum tab">
            <div><span>Produit</span><b style={{ textAlign: 'right' }}>{product.name}</b></div>
            <div><span>Quantité</span><b>{qty}</b></div>
            <div><span>Livraison à</span><b style={{ textAlign: 'right' }}>{form.zone === OTHER ? form.zoneOther : zone?.name}</b></div>
            <div><span>Téléphone</span><b>{fmtPhone(normalizePhone(form.phone) ?? '')}</b></div>
            <div className="tot"><span>À payer à la livraison</span><span>{fcfa(subtotal + fee)}{form.zone === OTHER ? ' + livraison' : ''}</span></div>
          </div>
          <p className="small muted">En confirmant, ta commande est envoyée. On t'appelle ensuite pour organiser la livraison.</p>
          <button className="btn btn-buy btn-block" onClick={send} disabled={sending} style={{ minHeight: 54 }}>
            {sending ? 'Envoi…' : 'Oui, je confirme ma commande'}
          </button>
          <button className="btn btn-ghost btn-block" onClick={() => setConfirming(false)} disabled={sending}>Non, revenir</button>
        </Modal>
      )}
    </PublicLayout>
  );
}
