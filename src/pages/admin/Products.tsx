import { useEffect, useRef, useState, type FormEvent } from 'react';
import { supabase, errorMessage, type Product } from '../../lib/supabase';
import { fcfa, publicOrigin, slugify } from '../../lib/format';
import { scoreOf, scoreProduct } from '../../lib/seoScore';
import { SeoBadge, SeoFieldHint, SeoScorePanel } from '../../components/SeoScore';
import { PRODUCT_CATEGORIES } from '../../lib/categories';
import { toEmbed } from '../../lib/video';
import { Empty, Icon, Modal, Spinner } from '../../components/ui';
import { PRODUCT_PHOTO, squareProductPhoto } from '../../lib/image';
import Banners from './Banners';
import { useLiveRefresh } from '../../lib/useLiveRefresh';
import { KitPub } from '../../components/KitPub';

const SOURCES = [{ k: 'fb', l: 'Facebook' }, { k: 'ig', l: 'Instagram' }, { k: 'wa', l: 'WhatsApp' }, { k: 'tt', l: 'TikTok' }];

export default function Products() {
  const [list, setList] = useState<Product[] | null>(null);
  const [edit, setEdit] = useState<Product | 'new' | null>(null);
  const [share, setShare] = useState<Product | null>(null);
  const [kit, setKit] = useState<Product | null>(null);
  const [shopShare, setShopShare] = useState(false);
  const [excelBusy, setExcelBusy] = useState(false);
  const [excelFeedback, setExcelFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [view, setView] = useState<'produits' | 'annonces'>('produits');

  const load = () => supabase.from('products').select('*').is('archived_at', null).order('created_at', { ascending: false })
    .then(({ data }) => setList((data ?? []) as Product[]));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLiveRefresh(load, { tables: ['products'] });

  async function templateExcel() {
    setExcelBusy(true); setExcelFeedback(null);
    try { const excel = await import('../../lib/productExcel'); await excel.downloadProductTemplate(); }
    catch (e) { setExcelFeedback({ ok: false, text: (e as Error).message || 'Le modèle Excel n’a pas pu être créé.' }); }
    finally { setExcelBusy(false); }
  }

  async function exportExcel() {
    if (!list?.length) return;
    setExcelBusy(true); setExcelFeedback(null);
    try { const excel = await import('../../lib/productExcel'); await excel.exportProducts(list); }
    catch (e) { setExcelFeedback({ ok: false, text: (e as Error).message || 'L’export Excel a échoué.' }); }
    finally { setExcelBusy(false); }
  }

  async function importExcel(file: File) {
    if (!/\.xlsx?$/i.test(file.name)) { setExcelFeedback({ ok: false, text: 'Choisis un fichier Excel .xlsx ou .xls.' }); return; }
    setExcelBusy(true); setExcelFeedback(null);
    try {
      const excel = await import('../../lib/productExcel');
      const rows = await excel.readProductsWorkbook(file, (list ?? []).map((p) => p.slug));
      const { error } = await supabase.from('products').insert(rows);
      if (error) throw new Error(errorMessage(error));
      setExcelFeedback({ ok: true, text: `${rows.length} produit${rows.length > 1 ? 's' : ''} importé${rows.length > 1 ? 's' : ''} en brouillon. Ajoute une photo et coche « Visible en ligne » dans Modifier pour publier.` });
      await load();
    } catch (e) {
      setExcelFeedback({ ok: false, text: (e as Error).message || 'L’import Excel a échoué.' });
    } finally { setExcelBusy(false); }
  }

  return (
    <>
      <div className="page-head">
        <h1>Produits et stock</h1>
        <div className="row product-actions">
          <button className="btn btn-soft btn-sm" onClick={() => setShopShare(true)}><Icon name="copy" size={16} /> Lien de la boutique</button>
          <button className="btn btn-soft btn-sm" onClick={templateExcel} disabled={excelBusy}>Modèle Excel</button>
          <button className="btn btn-soft btn-sm" onClick={exportExcel} disabled={excelBusy || !list?.length}>Exporter Excel</button>
          <label className={`btn btn-soft btn-sm ${excelBusy ? 'is-disabled' : ''}`}>
            {excelBusy ? 'Import…' : 'Importer Excel'}
            <input type="file" accept=".xlsx,.xls" hidden disabled={excelBusy} onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file) void importExcel(file); }} />
          </label>
          <button className="btn btn-buy btn-sm" onClick={() => setEdit('new')}><Icon name="plus" /> Nouveau produit</button>
        </div>
      </div>
      <div className="segmented seo-tabs" role="tablist">
        <button role="tab" aria-selected={view === 'produits'} className={view === 'produits' ? 'on' : ''} onClick={() => setView('produits')}>Produits</button>
        <button role="tab" aria-selected={view === 'annonces'} className={view === 'annonces' ? 'on' : ''} onClick={() => setView('annonces')}>Annonces de la boutique</button>
      </div>
      {view === 'annonces' ? <Banners products={list ?? []} /> : <>
      {excelFeedback && <div className={`alert ${excelFeedback.ok ? 'alert-ok' : 'alert-ko'} product-excel-feedback`} role="status">{excelFeedback.text}</div>}
      <p className="product-excel-help small muted">Télécharge le modèle vierge ou exporte le catalogue, puis importe le classeur rempli. Les produits arrivent en brouillon ; les photos sont facultatives à l’import (4 URL maximum) et peuvent être ajoutées depuis « Modifier » avant publication.</p>
      {!list ? <Spinner /> : list.length === 0 ? (
        <div className="card"><Empty title="Aucun produit">Ajoute ton premier produit pour obtenir son lien de commande.</Empty></div>
      ) : (
        <div className="tablewrap">
          <table className="t rt">
            <thead><tr><th>Produit</th><th>SEO</th><th>Prix</th><th>Stock</th><th>Réservé</th><th>Disponible</th><th>État</th><th></th></tr></thead>
            <tbody>
              {list.map((p) => {
                const avail = p.stock - p.reserved;
                const seo = scoreOf(p, list.filter((o) => o.id !== p.id).map((o) => o.description));
                return (
                  <tr key={p.id}>
                    <td className="head"><div className="row" style={{ flexWrap: 'nowrap' }}>
                      {p.photos[0] ? <img className="prod-thumb" src={p.photos[0]} alt="" /> : <span className="prod-thumb" />}
                      <span><b style={{ fontWeight: 600 }}>{p.name}</b>{p.featured && <span className="pill-vedette">★ Vedette</span>}<div className="muted small">/p/{p.slug}</div></span>
                    </div></td>
                    <td data-label="SEO"><button type="button" className="seo-badge-btn" onClick={() => setEdit(p)} aria-label={`Score SEO ${seo.total} sur 100 : voir les conseils`}><SeoBadge score={seo.total} level={seo.level} /></button></td>
                    <td data-label="Prix" className="tab" style={{ whiteSpace: 'nowrap' }}>{fcfa(p.price)}</td>
                    <td data-label="Stock" className="tab">{p.stock}</td>
                    <td data-label="Réservé" className="tab">{p.reserved}</td>
                    <td data-label="Disponible" className="tab"><b style={{ color: avail <= p.low_stock_alert ? 'var(--ko)' : 'var(--ok)' }}>{avail}</b></td>
                    <td data-label="État">{!p.active ? <span className="pill st-annulee">Masqué</span>
                      : p.availability === 'bientot' ? <span className="pill st-precommande">Bientôt dispo · réservations</span>
                      : p.flash_ends_at && new Date(p.flash_ends_at) < new Date() ? <span className="pill st-echec">Vente terminée</span>
                      : avail <= 0 ? <span className="pill st-echec">Épuisé</span> : <span className="pill st-livree">En ligne</span>}</td>
                    <td className="acts"><div className="row" style={{ flexWrap: 'nowrap' }}>
                      <button className="btn btn-soft btn-sm" onClick={() => setShare(p)}><Icon name="copy" size={16} /> Lien</button>
                      <button className="btn btn-soft btn-sm" onClick={() => setKit(p)}><Icon name="spark" size={16} /> Kit pub</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => setEdit(p)}>Modifier</button>
                    </div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      </>}
      {edit && <Editor product={edit === 'new' ? null : edit} others={(list ?? []).filter((o) => edit === 'new' || o.id !== edit.id).map((o) => o.description)} categories={[...new Set((list ?? []).map((p) => p.category))].sort()}
        onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      {kit && <KitPub p={kit} onClose={() => setKit(null)} />}
      {share && <Share title={`« ${share.name} »`} path={`/p/${share.slug}`} onClose={() => setShare(null)} />}
      {shopShare && <Share title="la boutique" path="/" onClose={() => setShopShare(false)} />}
    </>
  );
}

function Share({ title, path, onClose }: { title: string; path: string; onClose: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const url = (src: string) => `${publicOrigin()}${path}?src=${src}`;
  async function copy(src: string) {
    try { await navigator.clipboard.writeText(url(src)); setCopied(src); } catch { setCopied(null); }
  }
  return (
    <Modal label="Liens du produit" onClose={onClose}>
      <h2>Partager {title}</h2>
      <p className="small muted">Utilise le lien de chaque réseau : le tableau de bord saura d'où viennent les commandes.</p>
      {SOURCES.map((s) => (
        <div key={s.k} className="field"><span>{s.l}</span>
          <div className="link-copy">
            <input className="input" readOnly value={url(s.k)} onFocus={(e) => e.target.select()} />
            <button className="btn btn-primary btn-sm" onClick={() => copy(s.k)}>{copied === s.k ? 'Copié' : 'Copier'}</button>
          </div>
        </div>
      ))}
      <button className="btn btn-ghost btn-block" onClick={onClose}>Fermer</button>
    </Modal>
  );
}

/** Réduit une photo à 1200 px et la convertit en JPEG (léger, et lu par Facebook et WhatsApp pour l'aperçu des liens) */
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

const DEFAULT_CATEGORIES = PRODUCT_CATEGORIES;

function Editor({ product, others, categories, onClose, onSaved }: { product: Product | null; others: string[]; categories: string[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(product?.name ?? '');
  const [category, setCategory] = useState(product?.category ?? '');
  const [video, setVideo] = useState(product?.video_url ?? '');
  const [endAction, setEndAction] = useState<'fermer' | 'prix_normal'>(product?.flash_end_action ?? 'fermer');
  const [availability, setAvailability] = useState<'disponible' | 'bientot'>(product?.availability ?? 'disponible');
  const [expectedDate, setExpectedDate] = useState(product?.expected_date ?? '');
  const [expectedNote, setExpectedNote] = useState(product?.expected_note ?? '');
  const [preorderLimit, setPreorderLimit] = useState(product?.preorder_limit?.toString() ?? '');
  const [buyGetOn, setBuyGetOn] = useState(Boolean(product?.offer_buy));
  const [offerBuy, setOfferBuy] = useState(product?.offer_buy?.toString() ?? '1');
  const [offerGet, setOfferGet] = useState(product?.offer_get?.toString() ?? '1');
  const [freeDelivery, setFreeDelivery] = useState(product?.free_delivery ?? false);
  const [giftOn, setGiftOn] = useState(Boolean(product?.gift_text));
  const [gift, setGift] = useState(product?.gift_text ?? '');
  const [usage, setUsage] = useState(product?.usage_notes ?? '');
  const [slug, setSlug] = useState(product?.slug ?? '');
  const [price, setPrice] = useState(product?.price?.toString() ?? '');
  const [oldPrice, setOldPrice] = useState(product?.old_price?.toString() ?? '');
  const [stock, setStock] = useState(product?.stock?.toString() ?? '');
  const [alertAt, setAlertAt] = useState(product?.low_stock_alert?.toString() ?? '3');
  const [desc, setDesc] = useState(product?.description ?? '');
  const [keyword, setKeyword] = useState(product?.seo_keyword ?? '');
  const [flash, setFlash] = useState(toLocalInput(product?.flash_ends_at ?? null));
  const [active, setActive] = useState(product?.active ?? true);
  const [featured, setFeatured] = useState(product?.featured ?? false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [photoToRemove, setPhotoToRemove] = useState<string | null>(null);
  const [photos, setPhotos] = useState<string[]>(product?.photos ?? []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const remaining = Math.max(0, 4 - photos.length);
    if (!remaining) { setErr('Quatre photos maximum par produit. Retire une photo avant d’en ajouter une autre.'); return; }
    const selected = Array.from(files);
    const batch = selected.slice(0, remaining);
    const added: string[] = [];
    let tooSmall = 0;
    setBusy(true); setErr(null);
    try {
      const folder = slug || slugify(name) || 'produit';
      for (const f of batch) {
        const { blob, small } = await squareProductPhoto(f);
        if (small) tooSmall++;
        const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
        const { error } = await supabase.storage.from('produits').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
        if (error) throw error;
        added.push(supabase.storage.from('produits').getPublicUrl(path).data.publicUrl);
      }
      const notes: string[] = [];
      if (selected.length > remaining) notes.push(`Quatre photos maximum : les ${remaining} premières ont été ajoutées.`);
      if (tooSmall) notes.push(`${tooSmall > 1 ? `${tooSmall} photos sont petites` : 'Une photo est petite'} (moins de ${PRODUCT_PHOTO.min} px) : elle risque d’être floue. Utilise si possible une photo plus grande.`);
      setPhotoNotice(notes.length ? notes.join(' ') : null);
    } catch (e) { setErr(errorMessage(e)); }
    finally { if (added.length) setPhotos((p) => [...p, ...added]); setBusy(false); }
  }

  async function remove() {
    if (!product) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('delete_product', { p_product: product.id });
    setBusy(false);
    if (error) { setConfirmDelete(false); setErr(errorMessage(error)); return; }
    onSaved();
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    const s = slug || slugify(name);
    const row = {
      name: name.trim(), slug: s, price: Number(price), old_price: oldPrice ? Number(oldPrice) : null,
      stock: Number(stock || 0), low_stock_alert: Number(alertAt || 0), description: desc,
      category: category.trim() || 'Divers', usage_notes: usage, video_url: video.trim() || null,
      flash_end_action: endAction === 'prix_normal' && oldPrice ? 'prix_normal' : 'fermer',
      flash_ends_at: availability === 'disponible' && flash ? new Date(flash).toISOString() : null, active, photos, featured,
      availability, expected_date: availability === 'bientot' && expectedDate ? expectedDate : null,
      expected_note: availability === 'bientot' ? expectedNote.trim() : '',
      preorder_limit: availability === 'bientot' && preorderLimit ? Number(preorderLimit) : null,
      offer_buy: buyGetOn ? Number(offerBuy) : null, offer_get: buyGetOn ? Number(offerGet) : null,
      free_delivery: freeDelivery, gift_text: giftOn ? gift.trim() : '',
      seo_keyword: keyword.trim().slice(0, 80),
    };
    if (buyGetOn && (!(row.offer_buy! >= 1 && row.offer_buy! <= 20) || !(row.offer_get! >= 1 && row.offer_get! <= 20))) { setErr('Offre « achetez X, recevez Y » : indique des nombres entre 1 et 20.'); return; }
    if (giftOn && !row.gift_text) { setErr('Décris le cadeau offert, ou décoche l’option.'); return; }
    if (!row.name || !Number.isFinite(row.price) || row.price < 0) { setErr('Indique au moins le nom et le prix.'); return; }
    if (row.old_price !== null && row.old_price <= row.price) { setErr('Le prix barré doit être plus élevé que le prix de vente, sinon laisse-le vide.'); return; }
    if (photos.length === 0 && active) { setErr('Ajoute au moins une photo avant de publier le produit.'); return; }
    if (photos.length > 4) { setErr('Quatre photos maximum par produit. Retire les photos en trop avant d’enregistrer.'); return; }
    if (row.video_url && !toEmbed(row.video_url)) { setErr('Lien vidéo non reconnu : colle le lien d\'une vidéo Facebook, YouTube, TikTok ou Instagram.'); return; }
    if (product && row.stock < product.reserved) { setErr(`Le stock ne peut pas être inférieur aux ${product.reserved} pièce(s) réservée(s) par des commandes en cours.`); return; }
    setBusy(true);
    const { error } = product
      ? await supabase.from('products').update(row).eq('id', product.id)
      : await supabase.from('products').insert(row);
    setBusy(false);
    if (error) { setErr(error.message.includes('duplicate') ? 'Ce lien (slug) existe déjà : change-le.' : errorMessage(error)); return; }
    onSaved();
  }

  // score SEO recalculé à chaque frappe, affiché sous chaque champ concerné
  const seo = scoreProduct({ name, slug: slug || slugify(name), description: desc, usage_notes: usage, category, price: Number(price || 0), old_price: oldPrice ? Number(oldPrice) : null, photos: photos.length, video_url: video, keyword, others });

  return (
    <Modal label={product ? 'Modifier le produit' : 'Nouveau produit'} onClose={onClose} wide>
      <form className="product-editor-form" onSubmit={save}>
        <h2 className="product-editor-title">{product ? 'Modifier le produit' : 'Nouveau produit'}</h2>
        <div className="stack product-editor-body">
        <label className="field"><span>Nom du produit</span>
          <input className="input" value={name} onChange={(e) => { setName(e.target.value); if (!product) setSlug(slugify(e.target.value)); }} required placeholder="Ventilateur sur pied 16 pouces" />
          {name.trim() && <SeoFieldHint result={seo} keys={['nom']} />}
        </label>
        <label className="field"><span>Mot-clé principal (référencement)</span>
          <input className="input" value={keyword} maxLength={80} onChange={(e) => setKeyword(e.target.value)} placeholder="mixeur Moulinex" />
          <small>Les 2 à 4 mots qu'un client taperait sur Google pour trouver ce produit. Mets-les dans le nom et au début de la description.</small>
          {(keyword.trim() || name.trim()) && <SeoFieldHint result={seo} keys={['motcle']} />}
        </label>
        <CategoryField value={category} onChange={setCategory} options={[...new Set([...categories, ...DEFAULT_CATEGORIES])]} />
        <label className="field"><span>Lien</span>
          <input className="input" value={slug} onChange={(e) => setSlug(slugify(e.target.value))} placeholder="ventilateur-16" />
          <small>yeexnakk…/p/{slug || '…'}</small>
          {(slug || name.trim()) && <SeoFieldHint result={seo} keys={['lien']} />}
        </label>
        <div className="field"><span>Disponibilité</span>
          <div className="segmented seg-fit" role="radiogroup" aria-label="Disponibilité">
            <button type="button" role="radio" aria-checked={availability === 'disponible'} className={availability === 'disponible' ? 'on' : ''} onClick={() => setAvailability('disponible')}>Disponible maintenant</button>
            <button type="button" role="radio" aria-checked={availability === 'bientot'} className={availability === 'bientot' ? 'on' : ''} onClick={() => setAvailability('bientot')}>Bientôt disponible</button>
          </div>
          <small>{availability === 'bientot'
            ? 'Les clients réservent sans payer. Quand tu repasses le produit en « Disponible » avec du stock, les réservations arrivent automatiquement dans « À appeler », dans l’ordre.'
            : 'Vente normale : le stock est réservé à chaque commande.'}</small>
        </div>
        <div className="grid2 product-price-grid">
          <label className="field"><span>Prix de vente (F CFA)</span><input className="input" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} required /></label>
          <label className="field"><span>Prix barré (facultatif)</span><input className="input" inputMode="numeric" value={oldPrice} onChange={(e) => setOldPrice(e.target.value.replace(/\D/g, ''))} /></label>
          {availability === 'disponible' ? (
            <>
              <label className="field"><span>Stock total</span><input className="input" inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value.replace(/\D/g, ''))} /></label>
              <label className="field"><span>Alerte stock bas à</span><input className="input" inputMode="numeric" value={alertAt} onChange={(e) => setAlertAt(e.target.value.replace(/\D/g, ''))} /></label>
            </>
          ) : (
            <>
              <label className="field"><span>Date d'arrivée prévue (facultatif)</span><input className="input" type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} /></label>
              <label className="field"><span>Ou délai annoncé</span><input className="input" value={expectedNote} maxLength={60} onChange={(e) => setExpectedNote(e.target.value)} placeholder="d'ici 1 à 2 semaines" /></label>
              <label className="field"><span>Nombre de réservations maximum (facultatif)</span><input className="input" inputMode="numeric" value={preorderLimit} onChange={(e) => setPreorderLimit(e.target.value.replace(/\D/g, ''))} placeholder="Illimité" /></label>
              <label className="field"><span>Stock déjà reçu</span><input className="input" inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value.replace(/\D/g, ''))} placeholder="0" /></label>
            </>
          )}
        </div>
        {availability === 'disponible' && (
          <>
            <label className="field"><span>Fin de la vente flash (facultatif)</span>
              <input className="input" type="datetime-local" value={flash} onChange={(e) => setFlash(e.target.value)} />
              <small>Le compte à rebours s'affiche jusqu'à cette heure.</small>
            </label>
            {flash && (
              <div className="field"><span>À la fin de la vente flash</span>
                <div className="filters">
                  <button type="button" className={`chip ${endAction === 'fermer' ? 'on' : ''}`} onClick={() => setEndAction('fermer')}>Fermer la vente</button>
                  <button type="button" className={`chip ${endAction === 'prix_normal' ? 'on' : ''}`} onClick={() => setEndAction('prix_normal')} disabled={!oldPrice}>Revenir au prix normal</button>
                </div>
                <small>{endAction === 'prix_normal'
                  ? `Après la fin, le produit reste en vente au prix normal (${oldPrice ? fcfa(Number(oldPrice)) : 'prix barré'}).`
                  : 'Après la fin, le produit affiche « Trop tard » et ne peut plus être commandé.'}
                  {!oldPrice && ' Pour revenir au prix normal, renseigne d\'abord le prix barré.'}</small>
              </div>
            )}
          </>
        )}
        <fieldset className="offers">
          <legend>Offres pour rendre le produit plus attirant (facultatif, cumulables)</legend>
          <label className="right on-toggle">
            <input type="checkbox" checked={buyGetOn} onChange={(e) => setBuyGetOn(e.target.checked)} />
            <span><b>Achetez X, recevez Y offerts</b><br /><span className="small muted">Ex. « 1 acheté = 1 offert ». Les pièces offertes sont ajoutées automatiquement et sortent du stock.</span></span>
          </label>
          {buyGetOn && (
            <div className="row offer-inline">
              <span>Pour</span>
              <input className="input tab" inputMode="numeric" value={offerBuy} onChange={(e) => setOfferBuy(e.target.value.replace(/\D/g, '').slice(0, 2))} aria-label="Nombre de pièces achetées" />
              <span>acheté(s),</span>
              <input className="input tab" inputMode="numeric" value={offerGet} onChange={(e) => setOfferGet(e.target.value.replace(/\D/g, '').slice(0, 2))} aria-label="Nombre de pièces offertes" />
              <span>offert(s)</span>
            </div>
          )}
          <label className="right on-toggle">
            <input type="checkbox" checked={freeDelivery} onChange={(e) => setFreeDelivery(e.target.checked)} />
            <span><b>Livraison offerte</b><br /><span className="small muted">Le client paie seulement le prix du produit, quel que soit son quartier.</span></span>
          </label>
          <label className="right on-toggle">
            <input type="checkbox" checked={giftOn} onChange={(e) => setGiftOn(e.target.checked)} />
            <span><b>Cadeau offert</b><br /><span className="small muted">Un petit plus annoncé sur la fiche (housse, câble, échantillon…).</span></span>
          </label>
          {giftOn && <input className="input" value={gift} maxLength={80} onChange={(e) => setGift(e.target.value)} placeholder="Une housse de protection offerte" aria-label="Cadeau offert" />}
          <small className="muted">Pour une promotion, remplis le « Prix barré » ci-dessus : la réduction en % s'affiche toute seule.</small>
        </fieldset>
        <label className="field"><span>Description</span>
          <textarea className="textarea" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Marque, modèle, caractéristiques utiles, garantie…" />
          {desc.trim() && <SeoFieldHint result={seo} keys={['description']} />}
        </label>
        <label className="field"><span>Comment l'utiliser (facultatif)</span>
          <textarea className="textarea" value={usage} onChange={(e) => setUsage(e.target.value)} placeholder={'1. Brancher le ventilateur\n2. Choisir la vitesse…'} />
          {usage.trim() && <SeoFieldHint result={seo} keys={['usage']} />}
        </label>
        <label className="field"><span>Vidéo du produit (facultatif)</span>
          <input className="input" value={video} onChange={(e) => setVideo(e.target.value)} placeholder="https://www.facebook.com/…/videos/…" />
          <small>Colle le lien d'une vidéo déjà publiée sur Facebook, YouTube, TikTok ou Instagram. Elle se lit directement sur la page du produit ; rien n'est stocké dans la base.</small>
          {video.trim() && <small style={{ color: toEmbed(video) ? 'var(--ok)' : 'var(--ko)' }}>{toEmbed(video) ? `Vidéo ${toEmbed(video)!.platform} reconnue` : 'Lien non reconnu'}</small>}
        </label>
        <div className="field"><span>Photos <b className="required-mark">· obligatoire pour publier</b></span>
          <div className="row">
            {photos.map((src) => (
              <div key={src} style={{ position: 'relative' }}>
                <img className="prod-thumb" src={src} alt="" style={{ width: 72, height: 72 }} />
                <button type="button" aria-label="Retirer la photo" disabled={busy} onClick={() => setPhotoToRemove(src)}
                  style={{ position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: '50%', border: 0, background: 'var(--ko)', color: '#fff', cursor: 'pointer' }}>×</button>
                {photoToRemove === src && (
                  <div className="photo-confirm">
                    <span>Retirer ?</span>
                    <button type="button" className="btn btn-ko btn-sm" onClick={() => { setPhotos((p) => p.filter((x) => x !== src)); setPhotoToRemove(null); }}>Oui</button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPhotoToRemove(null)}>Non</button>
                  </div>
                )}
              </div>
            ))}
            {photos.length < 4
              ? <label className={`btn btn-soft btn-sm ${busy ? 'is-disabled' : ''}`} style={{ cursor: busy ? 'not-allowed' : 'pointer' }}>
                  + Ajouter<input type="file" accept="image/*" multiple hidden disabled={busy} onChange={(e) => { void upload(e.currentTarget.files); e.currentTarget.value = ''; }} />
                </label>
              : <span className="small muted">Maximum atteint</span>}
          </div>
          <small>{photos.length}/4 photo(s). Il faut au moins une photo pour publier. La première est la photo principale.<br /><b>Format recommandé : photo carrée de {PRODUCT_PHOTO.side} × {PRODUCT_PHOTO.side} px</b> (au moins {PRODUCT_PHOTO.min} × {PRODUCT_PHOTO.min}), produit bien centré sur fond uni. Les autres formats sont mis au carré automatiquement, sans être coupés.</small>
          {photoNotice && <small className="muted" role="status">{photoNotice}</small>}
          <SeoFieldHint result={seo} keys={['photos']} />
        </div>
        <SeoScorePanel result={seo}
          slug={slug || slugify(name)} name={name} price={Number(price || 0)} description={desc} />
        <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Visible en ligne</label>
        <label className="right" style={{ cursor: 'pointer' }}>
          <input type="checkbox" checked={featured} onChange={(e) => setFeatured(e.target.checked)} />
          <span><b>★ Mettre en vedette</b><br /><span className="small muted">Le produit s'affiche en haut de la boutique, dans « En vedette », avant les autres produits.</span></span>
        </label>
        {product && (!confirmDelete
          ? <button type="button" className="btn btn-ko btn-sm" style={{ justifySelf: 'start' }} onClick={() => setConfirmDelete(true)} disabled={busy}>Supprimer ce produit</button>
          : <div className="alert alert-ko stack">
              <span><b>Supprimer « {product.name} » ?</b> Il disparaît de la boutique et de cette liste. S'il a déjà été commandé, il reste visible dans l'historique des commandes.</span>
              <div className="row"><button type="button" className="btn btn-ko btn-sm" onClick={remove} disabled={busy}>Oui, supprimer</button><button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>Non</button></div>
            </div>)}
        {err && <div className="alert alert-ko">{err}</div>}
        </div>
        <div className="product-form-actions">
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Un instant…' : 'Enregistrer'}</button>
          <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>Annuler</button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Choix de la catégorie : une vraie liste qui se déroule de haut en bas.
 * (Sur iPhone, une liste de suggestions classique s'affiche en bande horizontale au-dessus du clavier.)
 */
function CategoryField({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: string[] }) {
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const q = value.trim().toLowerCase();
  const sorted = [...options].sort((a, b) => a.localeCompare(b, 'fr'));
  const list = q && !sorted.some((c) => c.toLowerCase() === q) ? sorted.filter((c) => c.toLowerCase().includes(q)) : sorted;
  const isNew = q.length > 0 && !options.some((c) => c.toLowerCase() === q);
  const pick = (c: string) => {
    onChange(c); setOpen(false);
    (document.activeElement as HTMLElement | null)?.blur?.();
  };
  const keep = () => window.clearTimeout(closeTimer.current);
  return (
    <div className="field cat-field">
      <span id="cat-field-label">Catégorie</span>
      <div className="cat-field-box">
        <input className="input" role="combobox" aria-labelledby="cat-field-label" aria-expanded={open} aria-controls="cat-field-list" autoComplete="off" enterKeyHint="done"
          value={value} placeholder="Choisis ou écris une catégorie"
          onChange={(e) => { onChange(e.target.value); setOpen(true); }}
          onFocus={() => { keep(); setOpen(true); }}
          onBlur={() => { closeTimer.current = window.setTimeout(() => setOpen(false), 180); }} />
        <button type="button" className="cat-field-toggle" aria-label={open ? 'Fermer la liste' : 'Voir toutes les catégories'}
          onPointerDown={(e) => { e.preventDefault(); keep(); }} onClick={() => setOpen(!open)}><Icon name="down" size={18} /></button>
      </div>
      {open && (
        <div className="cat-field-list" id="cat-field-list" role="listbox" aria-labelledby="cat-field-label" onPointerDown={keep}>
          {isNew && <button type="button" className="cat-field-new" onPointerDown={(e) => e.preventDefault()} onClick={() => pick(value.trim())}><Icon name="plus" size={16} /> Créer « {value.trim()} »</button>}
          {list.map((c) => (
            <button type="button" role="option" aria-selected={c === value} key={c} className={c === value ? 'on' : ''} onPointerDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
              <span>{c}</span>{c === value && <Icon name="check" size={16} />}
            </button>
          ))}
          {list.length === 0 && !isNew && <p className="cat-field-empty">Aucune catégorie.</p>}
        </div>
      )}
      <small>Choisis dans la liste ou écris une nouvelle catégorie. Le filtre client reprend les catégories qui ont des produits en ligne.</small>
    </div>
  );
}
