import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/ui';
import { waLink } from '../../lib/format';
import { useSettings } from '../../lib/settings';
import { ThemeSwitch } from '../../lib/theme';

export function PublicLayout({ children }: { children: ReactNode }) {
  const s = useSettings();
  return (
    <div className="pub">
      <header className="pub-head">
        <div className="wrap">
          <Link to="/" aria-label={`Accueil ${s.shop_name}`}><img src="/logo-blanc.svg" alt={s.shop_name} /></Link>
          {s.whatsapp && <a className="wa" href={waLink(s.whatsapp)} target="_blank" rel="noreferrer"><Icon name="wa" size={18} /> <span>WhatsApp</span></a>}
        </div>
      </header>
      <main className="pub-main">{children}</main>
      <footer className="pub-foot">
        <div className="wrap">
          <p>{s.shop_name} · Ventes flash · Paiement à la livraison · {s.delivery_promise}</p>
          <p style={{ marginTop: 6 }}>Qui tarde, perd.</p>
          <ThemeSwitch />
        </div>
      </footer>
    </div>
  );
}
