import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase, errorMessage } from '../../lib/supabase';
import { normalizePhone, phone as fmtPhone } from '../../lib/format';
import { DEFAULT_LOGO, loadSettings, useSettings, type Settings } from '../../lib/settings';
import {
  applyBrand, BRAND_PRESETS, brandFromLogo, brandState, contrast, darkenForWhite, DEFAULT_BRAND, isHex, lightenForDark, logoColors, mix,
  normalizeBrand, sameBrand, type Brand,
} from '../../lib/brand';
import { Icon } from '../../components/ui';
import { DangerConfirm, Note, PageHeader, Panel } from '../../components/kit';

type Slot = keyof Brand;
const SLOTS: { k: Slot; label: string; help: string }[] = [
  { k: 'primary', label: 'Couleur principale', help: 'Barre du haut, boutons, titres' },
  { k: 'accent', label: 'Couleur d’action', help: 'Bouton « Commander », prix' },
  { k: 'accent2', label: 'Seconde couleur d’action', help: 'Fin des dégradés, remises' },
  { k: 'flash', label: 'Couleur flash', help: 'Badges vente flash, étoiles' },
];

interface Draft {
  shop_name: string; tagline: string; slogan: string; about: string; whatsapp: string; call_phone: string; contact_email: string; address: string;
  facebook_url: string; tiktok_url: string; call_hours: string; delivery_promise: string;
  logo_url: string | null; icon_url: string | null; brand: Brand;
}
const fromSettings = (s: Settings): Draft => ({
  shop_name: s.shop_name, tagline: s.tagline, slogan: s.slogan, about: s.about, whatsapp: s.whatsapp ? fmtPhone(s.whatsapp) : '', call_phone: s.call_phone ? fmtPhone(s.call_phone) : '', contact_email: s.contact_email ?? '',
  address: s.address, facebook_url: s.facebook_url ?? '', tiktok_url: s.tiktok_url ?? '', call_hours: s.call_hours, delivery_promise: s.delivery_promise,
  logo_url: s.logo_url, icon_url: s.icon_url, brand: normalizeBrand(s.brand),
});
const sameDraft = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

const MAX_FILE = 2 * 1024 * 1024;
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

/** Image prête à envoyer : SVG tel quel, sinon PNG redimensionné (logo) ou carré 512 × 512 (icône). */
async function prepare(file: File, kind: 'logo' | 'icone'): Promise<{ blob: Blob; ext: string; type: string }> {
  if (kind === 'logo' && file.type === 'image/svg+xml') return { blob: file, ext: 'svg', type: file.type };
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const w = img.naturalWidth || 512, h = img.naturalHeight || 512;
    const cv = document.createElement('canvas');
    const ctx = cv.getContext('2d')!;
    if (kind === 'icone') {
      cv.width = cv.height = 512;
      const side = Math.min(w, h);
      ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 512, 512);
    } else {
      const scale = Math.min(1, 900 / w, 300 / h);
      cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
    }
    const blob = await new Promise<Blob>((ok, ko) => cv.toBlob((b) => (b ? ok(b) : ko(new Error('Image illisible'))), 'image/png'));
    return { blob, ext: 'png', type: 'image/png' };
  } finally { URL.revokeObjectURL(url); }
}

/** chemin du fichier dans le dossier « marque », si l'adresse vient de ce dossier */
const storagePath = (url: string | null) => url?.split('/storage/v1/object/public/marque/')[1] ?? null;

/** Réglages › Boutique : tout ce qui personnalise la plateforme (nom, logo, couleurs, contact, livraison). */
export function ShopSettings() {
  const s = useSettings();
  const saved = useMemo(() => fromSettings(s), [s]);
  const [d, setD] = useState<Draft>(saved);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = !sameDraft(d, saved);
  // les réglages enregistrés changent (chargement, autre appareil, enregistrement) : on repart d'eux s'il n'y avait rien en cours
  const prevSaved = useRef(saved);
  useEffect(() => {
    const before = prevSaved.current; prevSaved.current = saved;
    setD((cur) => (sameDraft(cur, before) ? saved : cur));
  }, [saved]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => { setD((x) => ({ ...x, [k]: v })); setMsg(null); };

  // aperçu en direct sur toute la page ; on remet les couleurs enregistrées en quittant
  useEffect(() => {
    brandState.previewing = true;
    applyBrand(d.brand, d.icon_url, false);
  }, [d.brand, d.icon_url]);
  const savedRef = useRef(saved); savedRef.current = saved;
  useEffect(() => () => { brandState.previewing = false; applyBrand(savedRef.current.brand, savedRef.current.icon_url); }, []);
  // prévenir avant de fermer la page avec des modifications non enregistrées
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function save() {
    setMsg(null);
    if (d.shop_name.trim().length < 2) { setMsg({ ok: false, t: 'Le nom de la boutique doit faire au moins 2 caractères.' }); return; }
    if (d.tagline.trim().length < 2) { setMsg({ ok: false, t: 'L’activité doit faire au moins 2 caractères.' }); return; }
    if (d.slogan.trim().length < 2) { setMsg({ ok: false, t: 'L’accroche doit faire au moins 2 caractères.' }); return; }
    const w = d.whatsapp.trim() ? normalizePhone(d.whatsapp) : null;
    if (d.whatsapp.trim() && !w) { setMsg({ ok: false, t: 'Numéro WhatsApp sénégalais attendu : 77 123 45 67.' }); return; }
    const c = d.call_phone.trim() ? normalizePhone(d.call_phone) : null;
    if (d.call_phone.trim() && !c) { setMsg({ ok: false, t: 'Numéro à appeler : numéro sénégalais attendu, ex. 77 123 45 67.' }); return; }
    const mail = d.contact_email.trim().toLowerCase();
    if (mail && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(mail)) { setMsg({ ok: false, t: 'Adresse e-mail invalide, ex. contact@maboutique.com.' }); return; }
    const url = (v: string) => { const x = v.trim(); return !x ? null : /^https?:\/\//i.test(x) ? x : `https://${x}`; };
    setBusy(true);
    const { error } = await supabase.from('settings').update({
      shop_name: d.shop_name.trim(), tagline: d.tagline.trim(), slogan: d.slogan.trim(), about: d.about.trim(), whatsapp: w, call_phone: c, contact_email: mail || null, address: d.address.trim(),
      facebook_url: url(d.facebook_url), tiktok_url: url(d.tiktok_url), call_hours: d.call_hours.trim(), delivery_promise: d.delivery_promise.trim(),
      logo_url: d.logo_url, icon_url: d.icon_url, brand: sameBrand(d.brand, DEFAULT_BRAND) ? {} : d.brand,
    }).eq('id', 1);
    if (error) { setBusy(false); setMsg({ ok: false, t: errorMessage(error) }); return; }
    // les anciens fichiers remplacés ou retirés sont effacés du dossier
    const old = [saved.logo_url !== d.logo_url && storagePath(saved.logo_url), saved.icon_url !== d.icon_url && storagePath(saved.icon_url)].filter(Boolean) as string[];
    if (old.length) await supabase.storage.from('marque').remove(old);
    brandState.previewing = false;
    await loadSettings(true);
    brandState.previewing = true;
    setBusy(false);
    setMsg({ ok: true, t: 'Enregistré. Toute la plateforme affiche déjà ces réglages.' });
  }

  function cancel() { setD(saved); setMsg(null); }

  return (
    <div className="brand-layout">
      <div className="stack brand-forms">
        <Panel icon="store" title="Identité" subtitle="Le nom, les phrases, le logo et l’icône de ta plateforme.">
          <div className="fgrid c2">
            <label className="field"><span>Nom de la boutique</span><input className="input" value={d.shop_name} maxLength={60} onChange={(e) => set('shop_name', e.target.value)} /></label>
            <label className="field"><span>Activité</span><input className="input" value={d.tagline} maxLength={80} onChange={(e) => set('tagline', e.target.value)} placeholder="Ventes flash à Dakar" />
              <small>Titre des pages dans Google et bas de page.</small></label>
            <label className="field"><span>Accroche</span><input className="input" value={d.slogan} maxLength={60} onChange={(e) => set('slogan', e.target.value)} placeholder="Qui tarde, perd." />
              <small>En grand dans le pied de page.</small></label>
            <label className="field"><span>Présentation</span><input className="input" value={d.about} maxLength={160} onChange={(e) => set('about', e.target.value)} placeholder="Ventes flash chaque jour, livrées chez toi." />
              <small>Sous l’accroche, suivie de l’adresse.</small></label>
          </div>
          <div className="fgrid c2">
            <ImageField kind="logo" label="Logo" help="Sur la barre du haut. PNG transparent ou SVG, clair sur fond foncé."
              url={d.logo_url} fallback={DEFAULT_LOGO} bg={d.brand.primary} onChange={(v) => set('logo_url', v)} />
            <ImageField kind="icone" label="Icône" help="Onglet du navigateur et raccourci du téléphone. Image carrée."
              url={d.icon_url} fallback="/favicon.svg" bg="#FFFFFF" onChange={(v) => set('icon_url', v)} />
          </div>
        </Panel>

        <ColorsPanel brand={d.brand} logo={d.logo_url} onChange={(b) => set('brand', b)} />

        <Panel icon="phone" title="Contact" subtitle="Comment les clients te joignent.">
          <div className="fgrid c2">
            <label className="field"><span>Numéro WhatsApp</span><input className="input" value={d.whatsapp} inputMode="tel" placeholder="77 123 45 67" onChange={(e) => set('whatsapp', e.target.value)} />
              <small>Affiché sur la boutique et après chaque commande.</small></label>
            <label className="field"><span>Numéro à appeler</span><input className="input" value={d.call_phone} inputMode="tel" placeholder="Vide = numéro WhatsApp" onChange={(e) => set('call_phone', e.target.value)} />
              <small>Bas de page : « Besoin d’aide ? Appelle-nous ».</small></label>
            <label className="field"><span>E-mail de contact</span><input className="input" type="email" value={d.contact_email} placeholder="contact@yeexnakk.com" onChange={(e) => set('contact_email', e.target.value)} />
              <small>Bas de page : les clients peuvent t’écrire. Vide = pas d’e-mail affiché.</small></label>
            <label className="field full"><span>Adresse ou zone couverte</span><input className="input" value={d.address} placeholder="Dakar, Sénégal" onChange={(e) => set('address', e.target.value)} /></label>
            <label className="field"><span>Page Facebook <em className="muted">(facultatif)</em></span><input className="input" value={d.facebook_url} placeholder="facebook.com/ma-boutique" onChange={(e) => set('facebook_url', e.target.value)} /></label>
            <label className="field"><span>Compte TikTok <em className="muted">(facultatif)</em></span><input className="input" value={d.tiktok_url} placeholder="tiktok.com/@ma-boutique" onChange={(e) => set('tiktok_url', e.target.value)} /></label>
          </div>
        </Panel>

        <Panel icon="truck" title="Livraison et horaires" subtitle="Les promesses affichées aux clients.">
          <div className="fgrid c2">
            <label className="field"><span>Promesse de livraison</span><input className="input" value={d.delivery_promise} onChange={(e) => set('delivery_promise', e.target.value)} /></label>
            <label className="field"><span>Horaires d’appel</span><input className="input" value={d.call_hours} onChange={(e) => set('call_hours', e.target.value)} /></label>
          </div>
        </Panel>

        <Note tone="info">Le nom de l’application déjà installée sur les téléphones et l’aperçu des liens partagés (WhatsApp, Facebook) gardent le nom d’origine : ils changent à la prochaine mise à jour du site.</Note>
        {msg && !dirty && <Note tone={msg.ok ? 'ok' : 'ko'}>{msg.t}</Note>}
      </div>

      <aside className="brand-side">
        <Preview d={d} />
      </aside>

      {dirty && (
        <div className="save-bar" role="region" aria-label="Modifications non enregistrées">
          <div className="save-bar-in">
            <span className="save-bar-txt">{msg && !msg.ok ? <b className="err">{msg.t}</b> : <><b>Modifications non enregistrées.</b> L’aperçu est appliqué à cette page seulement.</>}</span>
            <div className="row">
              <button type="button" className="btn btn-ghost btn-sm" onClick={cancel} disabled={busy}>Annuler</button>
              <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Envoi d'un logo ou d'une icône, avec aperçu, remplacement et retrait confirmé */
function ImageField({ kind, label, help, url, fallback, bg, onChange }: {
  kind: 'logo' | 'icone'; label: string; help: string; url: string | null; fallback: string; bg: string; onChange: (v: string | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function pick(file: File | undefined) {
    if (!file) return;
    setErr(null);
    if (!TYPES.includes(file.type)) { setErr('Format accepté : PNG, JPG, WEBP ou SVG.'); return; }
    if (file.size > MAX_FILE) { setErr('Image trop lourde : 2 Mo au plus.'); return; }
    setBusy(true);
    try {
      const { blob, ext, type } = await prepare(file, kind);
      const path = `${kind}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from('marque').upload(path, blob, { contentType: type, cacheControl: '31536000' });
      if (error) throw error;
      onChange(supabase.storage.from('marque').getPublicUrl(path).data.publicUrl);
    } catch (e) { setErr(errorMessage(e as Error)); }
    setBusy(false);
    if (input.current) input.current.value = '';
  }
  return (
    <div className="field img-field">
      <span>{label}</span>
      <div className={`img-box ${kind}`} style={{ background: bg }}>
        <img src={url || fallback} alt="" />
        {!url && <em className="img-default">d’origine</em>}
      </div>
      <div className="row">
        <button type="button" className="btn btn-soft btn-sm" onClick={() => input.current?.click()} disabled={busy}>
          <Icon name="download" size={15} /> {busy ? 'Envoi…' : url ? 'Remplacer' : 'Choisir une image'}
        </button>
        {url && <DangerConfirm label="Retirer" question={`Retirer ce ${kind === 'logo' ? 'logo' : 'cette icône'} et revenir à celui d’origine ?`} confirmLabel="Oui, retirer" onConfirm={() => onChange(null)} />}
      </div>
      <input ref={input} type="file" accept={TYPES.join(',')} hidden onChange={(e) => void pick(e.target.files?.[0])} />
      <small>{help}</small>
      {err && <span className="err">{err}</span>}
    </div>
  );
}

/** Les 4 couleurs : modèles tout faits, couleurs du logo, réglage fin et contrôle de lisibilité */
function ColorsPanel({ brand, logo, onChange }: { brand: Brand; logo: string | null; onChange: (b: Brand) => void }) {
  const [slot, setSlot] = useState<Slot>('primary');
  const [fromLogo, setFromLogo] = useState<string[]>([]);
  const [logoErr, setLogoErr] = useState(false);
  useEffect(() => {
    let live = true;
    setLogoErr(false);
    logoColors(logo || DEFAULT_LOGO_COLOR_SRC).then((c) => { if (live) setFromLogo(c); }).catch(() => { if (live) { setFromLogo([]); setLogoErr(true); } });
    return () => { live = false; };
  }, [logo]);
  const setColor = (k: Slot, v: string) => onChange({ ...brand, [k]: v.toUpperCase() });
  const suggestion = useMemo(() => brandFromLogo(fromLogo), [fromLogo]);
  const dark = mix(brand.primary, '#000000', 0.55);
  const issues: { k: Slot; t: string; fix: string }[] = [];
  if (contrast(brand.primary, '#FFFFFF') < 4.5) issues.push({ k: 'primary', t: 'La couleur principale est trop claire : le texte blanc des boutons et de la barre du haut se lira mal.', fix: darkenForWhite(brand.primary) });
  if (contrast(brand.accent, dark) < 4.5) issues.push({ k: 'accent', t: 'La couleur d’action est trop foncée : le texte du bouton « Commander » se lira mal.', fix: lightenForDark(brand.accent, dark) });
  if (contrast(brand.flash, dark) < 4.5) issues.push({ k: 'flash', t: 'La couleur flash est trop foncée : le texte des badges se lira mal.', fix: lightenForDark(brand.flash, dark) });

  return (
    <Panel icon="spark" title="Couleurs" subtitle="Appliquées à tout le site et aux 3 thèmes (clair, gris, sombre).">
      <div className="stack">
        <div>
          <b className="mini-title">Modèles</b>
          <div className="presets">
            {BRAND_PRESETS.map((p) => (
              <button key={p.key} type="button" className={`preset ${sameBrand(p.brand, brand) ? 'on' : ''}`} onClick={() => onChange(p.brand)}>
                <span className="preset-dots">{(Object.keys(p.brand) as Slot[]).map((k) => <i key={k} style={{ background: p.brand[k] }} />)}</span>
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <b className="mini-title">Couleurs de ton logo</b>
          {fromLogo.length ? (
            <div className="logo-colors">
              <div className="swatches" role="group" aria-label="Couleurs trouvées dans le logo">
                {fromLogo.map((c) => <button key={c} type="button" className="swatch" style={{ background: c }} title={`${c} → ${SLOTS.find((x) => x.k === slot)!.label}`} aria-label={`Utiliser ${c}`} onClick={() => setColor(slot, c)} />)}
              </div>
              {suggestion && !sameBrand(suggestion, brand) && (
                <button type="button" className="btn btn-soft btn-sm" onClick={() => onChange(suggestion)}><Icon name="spark" size={15} /> Tout reprendre du logo</button>
              )}
            </div>
          ) : <p className="small muted">{logoErr ? 'Couleurs du logo illisibles (un SVG peut bloquer la lecture) : choisis-les à la main.' : 'Lecture du logo…'}</p>}
          <p className="small muted">Choisis une case ci-dessous, puis touche une couleur du logo.</p>
        </div>

        <div className="color-slots">
          {SLOTS.map((x) => (
            <div key={x.k} className={`color-slot ${slot === x.k ? 'on' : ''}`} onClick={() => setSlot(x.k)}>
              <label className="color-chip" style={{ background: brand[x.k] }} aria-label={`Choisir la ${x.label.toLowerCase()}`}>
                <input type="color" value={brand[x.k]} onChange={(e) => setColor(x.k, e.target.value)} onFocus={() => setSlot(x.k)} />
              </label>
              <div className="color-txt">
                <b>{x.label}</b>
                <small>{x.help}</small>
                <HexInput value={brand[x.k]} onChange={(v) => setColor(x.k, v)} onFocus={() => setSlot(x.k)} />
              </div>
            </div>
          ))}
        </div>

        {issues.map((i) => (
          <Note key={i.k} tone="warn">{i.t} <button type="button" className="btn-link" onClick={() => setColor(i.k, i.fix)}>Corriger automatiquement</button></Note>
        ))}

        {!sameBrand(brand, DEFAULT_BRAND) && (
          <DangerConfirm label="Revenir aux couleurs d’origine" question="Remettre les 4 couleurs d’origine de Yéex Ñàkk ? Rien n’est enregistré tant que tu ne touches pas « Enregistrer »." confirmLabel="Oui, revenir" onConfirm={() => onChange(DEFAULT_BRAND)} />
        )}
      </div>
    </Panel>
  );
}
/** logo d'origine en couleur, pour proposer ses couleurs quand aucun logo n'est envoyé */
const DEFAULT_LOGO_COLOR_SRC = '/logo.svg';

function HexInput({ value, onChange, onFocus }: { value: string; onChange: (v: string) => void; onFocus: () => void }) {
  const [t, setT] = useState(value);
  useEffect(() => setT(value), [value]);
  return (
    <input className="input hex-in" value={t} maxLength={7} spellCheck={false} aria-label="Code couleur" onFocus={onFocus}
      onChange={(e) => { let v = e.target.value.trim(); if (v && !v.startsWith('#')) v = `#${v}`; setT(v); if (isHex(v)) onChange(v); }}
      onBlur={() => setT(value)} />
  );
}

/** Aperçu de la boutique avec les réglages en cours */
function Preview({ d }: { d: Draft }) {
  const b = d.brand;
  const nuit = mix(b.primary, '#000000', 0.55);
  return (
    <div className="card brand-preview">
      <b className="mini-title">Aperçu</b>
      <div className="mock">
        <div className="mock-head" style={{ background: b.primary }}>
          <img src={d.logo_url || DEFAULT_LOGO} alt={d.shop_name} />
          <span className="mock-wa">WhatsApp</span>
        </div>
        <div className="mock-body" style={{ background: mix(b.primary, '#FFFFFF', 0.06) }}>
          <div className="mock-card">
            <div className="mock-img"><span className="mock-flash" style={{ background: `linear-gradient(100deg, ${b.flash}, ${b.accent})`, color: nuit }}>⚡ Vente flash</span>
              <span className="mock-off" style={{ background: b.accent2, color: nuit }}>−30 %</span></div>
            <div className="mock-info">
              <b style={{ color: b.primary }}>Ventilateur rechargeable</b>
              <span className="mock-price" style={{ color: b.primary }}>14 900 <small>F CFA</small></span>
              <span className="mock-btn" style={{ background: `linear-gradient(90deg, ${b.accent}, ${b.accent2})`, color: nuit }}>Commander</span>
              <span className="mock-btn" style={{ background: b.primary, color: '#fff' }}>Voir le produit</span>
            </div>
          </div>
        </div>
        <div className="mock-foot" style={{ background: nuit }}><b>{d.slogan}</b> · © {d.shop_name} · {d.tagline}</div>
      </div>
      <div className="mock-tab">
        <img src={d.icon_url || '/favicon.svg'} alt="" />
        <span>{d.shop_name} — {d.tagline}</span>
      </div>
      <p className="small muted">Toute la page prend déjà ces couleurs pendant que tu modifies.</p>
    </div>
  );
}


/** Page Réglages › Personnalisation */
export default function BoutiquePage() {
  return (
    <>
      <PageHeader icon="store" title="Personnalisation" subtitle="Le nom, le logo, les couleurs et les informations de contact du site." />
      <ShopSettings />
    </>
  );
}
