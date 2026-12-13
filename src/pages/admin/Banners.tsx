import { useEffect, useState } from 'react';
import { supabase, errorMessage, type Banner, type Product } from '../../lib/supabase';
import { compress } from '../../lib/image';
import { Empty, Modal } from '../../components/ui';
import { useLiveRefresh } from '../../lib/useLiveRefresh';

/** Les annonces : grandes bandes image en haut de la boutique (nouveau produit, promo du moment…) */
export default function Banners({ products }: { products: Product[] }) {
  const [list, setList] = useState<Banner[] | null>(null);
  const [edit, setEdit] = useState<Banner | 'new' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => supabase.from('banners').select('*').order('sort_order').order('created_at', { ascending: false })
    .then(({ data, error }) => { if (error) setErr(errorMessage(error)); setList((data ?? []) as Banner[]); });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLiveRefresh(load, { tables: ['banners'] });

  async function toggle(b: Banner) {
    const { error } = await supabase.from('banners').update({ active: !b.active }).eq('id', b.id);
    if (error) setErr(errorMessage(error)); else load();
  }
  async function move(i: number, dir: -1 | 1) {
    if (!list) return;
    const a = list[i], b = list[i + dir];
    if (!a || !b) return;
    await supabase.from('banners').update({ sort_order: i + dir }).eq('id', a.id);
    await supabase.from('banners').update({ sort_order: i }).eq('id', b.id);
    load();
  }
  const productName = (id: string | null) => products.find((p) => p.id === id)?.name;

  return (
    <div className="stack">
      <div className="card row" style={{ justifyContent: 'space-between' }}>
        <div style={{ flex: '1 1 260px' }}>
          <b>Grande bande en haut de la boutique</b>
          <p className="small muted">Une image large pour annoncer un nouveau produit ou une promo. S'il y en a plusieurs, elles défilent toutes seules. Format conseillé : 1600 × 500 px (image large).</p>
        </div>
        <button className="btn btn-buy btn-sm" onClick={() => setEdit('new')}>+ Nouvelle annonce</button>
      </div>
      {err && <div className="alert alert-ko">{err}</div>}
      {list === null ? null : list.length === 0 ? (
        <div className="card"><Empty title="Aucune annonce">Ajoute une image pour mettre un produit en avant dès l'arrivée du client.</Empty></div>
      ) : (
        <div className="banner-admin-list">
          {list.map((b, i) => {
            const expired = b.ends_at && new Date(b.ends_at) < new Date();
            return (
              <article key={b.id} className={`banner-admin ${!b.active || expired ? 'off' : ''}`}>
                <img src={b.image_url} alt="" />
                <div className="stack" style={{ gap: 4 }}>
                  <b>{b.title || 'Annonce sans titre'}</b>
                  <span className="small muted">{productName(b.product_id) ? `Ouvre : ${productName(b.product_id)}` : 'Sans lien vers un produit'}
                    {b.ends_at ? ` · jusqu'au ${new Date(b.ends_at).toLocaleDateString('fr-FR')}` : ''}</span>
                  <span>{expired ? <span className="pill st-annulee">Terminée</span> : b.active ? <span className="pill st-livree">En ligne</span> : <span className="pill st-annulee">Masquée</span>}</span>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn btn-soft btn-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Monter">↑</button>
                  <button className="btn btn-soft btn-sm" onClick={() => move(i, 1)} disabled={i === list.length - 1} aria-label="Descendre">↓</button>
                  <button className="btn btn-soft btn-sm" onClick={() => toggle(b)}>{b.active ? 'Masquer' : 'Afficher'}</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setEdit(b)}>Modifier</button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {edit && <BannerEditor banner={edit === 'new' ? null : edit} products={products} count={list?.length ?? 0}
        onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

function BannerEditor({ banner, products, count, onClose, onSaved }: { banner: Banner | null; products: Product[]; count: number; onClose: () => void; onSaved: () => void }) {
  const [image, setImage] = useState(banner?.image_url ?? '');
  const [title, setTitle] = useState(banner?.title ?? '');
  const [subtitle, setSubtitle] = useState(banner?.subtitle ?? '');
  const [button, setButton] = useState(banner?.button_text ?? '');
  const [productId, setProductId] = useState(banner?.product_id ?? '');
  const [endsAt, setEndsAt] = useState(banner?.ends_at ? banner.ends_at.slice(0, 10) : '');
  const [active, setActive] = useState(banner?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true); setErr(null);
    try {
      const blob = await compress(file, 1800, 0.85);
      const path = `annonces/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
      const { error } = await supabase.storage.from('produits').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (error) throw error;
      setImage(supabase.storage.from('produits').getPublicUrl(path).data.publicUrl);
    } catch (e) { setErr(errorMessage(e)); }
    finally { setBusy(false); }
  }
  async function save() {
    if (!image) { setErr("Ajoute l'image de l'annonce."); return; }
    setBusy(true); setErr(null);
    const row = {
      image_url: image, title: title.trim(), subtitle: subtitle.trim(), button_text: button.trim(),
      product_id: productId || null, active, ends_at: endsAt ? new Date(`${endsAt}T23:59:59`).toISOString() : null,
    };
    const { error } = banner
      ? await supabase.from('banners').update(row).eq('id', banner.id)
      : await supabase.from('banners').insert({ ...row, sort_order: count });
    setBusy(false);
    if (error) { setErr(errorMessage(error)); return; }
    onSaved();
  }
  async function remove() {
    if (!banner) return;
    setBusy(true);
    const { error } = await supabase.from('banners').delete().eq('id', banner.id);
    setBusy(false);
    if (error) { setErr(errorMessage(error)); return; }
    onSaved();
  }

  return (
    <Modal label={banner ? "Modifier l'annonce" : 'Nouvelle annonce'} onClose={onClose} wide>
      <h2>{banner ? "Modifier l'annonce" : 'Nouvelle annonce'}</h2>
      <div className="field"><span>Image (large)</span>
        {image
          ? <div className="banner-preview"><img src={image} alt="" />{(title || subtitle) && <div className="banner-copy"><b>{title}</b>{subtitle && <span>{subtitle}</span>}{button && <em>{button} →</em>}</div>}</div>
          : <div className="banner-preview empty-img">Aucune image</div>}
        <label className="btn btn-soft btn-sm" style={{ justifySelf: 'start' }}>{busy ? 'Envoi…' : image ? "Changer l'image" : 'Choisir une image'}
          <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => { void upload(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
        </label>
        <small>Conseil : 1600 × 500 px. Si l'image contient déjà ton texte, laisse le titre vide.</small>
      </div>
      <label className="field"><span>Titre sur l'image (facultatif)</span><input className="input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Nouveau : le ventilateur silencieux" /></label>
      <label className="field"><span>Petite phrase (facultatif)</span><input className="input" value={subtitle} maxLength={140} onChange={(e) => setSubtitle(e.target.value)} placeholder="Disponible aujourd'hui, livré en 24 h" /></label>
      <label className="field"><span>Produit ouvert quand on touche l'annonce</span>
        <select className="select" value={productId} onChange={(e) => setProductId(e.target.value)}>
          <option value="">Aucun (simple image)</option>
          {products.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {productId && <label className="field"><span>Texte du bouton (facultatif)</span><input className="input" value={button} maxLength={30} onChange={(e) => setButton(e.target.value)} placeholder="Je découvre" /></label>}
      <label className="field"><span>Afficher jusqu'au (facultatif)</span><input className="input" type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
        <small>L'annonce disparaît toute seule après cette date.</small></label>
      <label className="row"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Afficher sur la boutique</label>
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={save} disabled={busy}>{busy ? 'Un instant…' : 'Enregistrer'}</button>
      {banner && (!confirmDelete
        ? <button className="btn btn-ko btn-block" onClick={() => setConfirmDelete(true)} disabled={busy}>Supprimer cette annonce</button>
        : <div className="alert alert-ko row"><span>Supprimer définitivement cette annonce ?</span><button className="btn btn-ko btn-sm" onClick={remove} disabled={busy}>Oui</button><button className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>Non</button></div>)}
      <button className="btn btn-ghost btn-block" onClick={onClose}>Annuler</button>
    </Modal>
  );
}
