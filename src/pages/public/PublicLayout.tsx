import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/ui';
import { phone as fmtPhone, telLink, waLink } from '../../lib/format';
import { useSettings } from '../../lib/settings';
import { ThemeSwitch } from '../../lib/theme';
import { ClientNotifPrompt } from '../../components/ClientNotifPrompt';

export function PublicLayout({ children }: { children: ReactNode }) {
  const s = useSettings();
  const call = s.call_phone || s.whatsapp;
  return (
    <div className="pub">
      <header className="pub-head">
        <div className="wrap">
          <Link to="/" aria-label={`Accueil ${s.shop_name}`}><img src="/logo-blanc.svg" alt={s.shop_name} /></Link>
          <div className="pub-actions">
            <ThemeSwitch />
            {s.whatsapp && <a className="wa" href={waLink(s.whatsapp)} target="_blank" rel="noreferrer"><Icon name="wa" size={18} /> <span>WhatsApp</span></a>}
          </div>
        </div>
      </header>
      <ClientNotifPrompt />
      <main className="pub-main">{children}</main>
      <footer className="pub-foot">
        <div className="wrap foot-grid">
          <div className="foot-brand">
            <img src="/logo-blanc.svg" alt={s.shop_name} />
            <p className="foot-slogan">Qui tarde, perd.</p>
            <p>Ventes flash chaque jour, livrées chez toi. {s.address}.</p>
          </div>
          <div className="foot-col">
            <h3>Besoin d'aide ?</h3>
            {call && <a className="foot-call" href={telLink(call)}><Icon name="phone" size={18} /><span><small>Appelle-nous</small><b className="tab">{fmtPhone(call)}</b></span></a>}
            {s.whatsapp && <a className="foot-link" href={waLink(s.whatsapp)} target="_blank" rel="noreferrer"><Icon name="wa" size={16} /> Écrire sur WhatsApp</a>}
            <p className="foot-muted"><Icon name="clock" size={14} /> {s.call_hours}</p>
          </div>
          <div className="foot-col">
            <h3>Comment commander</h3>
            <ol className="foot-steps">
              <li>Choisis ton produit et remplis le petit formulaire.</li>
              <li>On t'appelle pour confirmer.</li>
              <li>Tu es livré en 24 h et tu paies à la livraison.</li>
            </ol>
          </div>
          <div className="foot-col">
            <h3>Paiement et livraison</h3>
            <p className="foot-muted"><Icon name="wallet" size={14} /> Espèces, Wave ou Orange Money, à la réception</p>
            <p className="foot-muted"><Icon name="truck" size={14} /> {s.delivery_promise}</p>
            <p className="foot-muted"><Icon name="shield" size={14} /> Rien à payer en ligne</p>
            {(s.facebook_url || s.tiktok_url) && (
              <div className="foot-social">
                {s.facebook_url && <a href={s.facebook_url} target="_blank" rel="noreferrer">Facebook</a>}
                {s.tiktok_url && <a href={s.tiktok_url} target="_blank" rel="noreferrer">TikTok</a>}
              </div>
            )}
          </div>
        </div>
        <div className="wrap foot-bottom">© {new Date().getFullYear()} {s.shop_name} · Ventes flash à Dakar · <Link className="foot-admin" to="/connexion">Admin</Link></div>
      </footer>
    </div>
  );
}
