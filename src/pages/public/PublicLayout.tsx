import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/ui';
import { waLink } from '../../lib/format';

/** Numéro WhatsApp de la boutique (9 chiffres, sans +221). À renseigner dans .env */
export const SHOP_WHATSAPP = (import.meta.env.VITE_SHOP_WHATSAPP as string | undefined) || '770000000';

export function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className="pub-head">
        <div className="wrap">
          <Link to="/" aria-label="Accueil Yéex Ñàkk"><img src="/logo-blanc.svg" alt="Yéex Ñàkk" /></Link>
          <a className="wa" href={waLink(SHOP_WHATSAPP)} target="_blank" rel="noreferrer"><Icon name="wa" size={18} /> WhatsApp</a>
        </div>
      </header>
      <main style={{ flex: 1 }}>{children}</main>
      <footer className="pub-foot">
        <p>Yéex Ñàkk · Ventes flash à Dakar · Paiement à la livraison</p>
        <p style={{ marginTop: 6 }}>Qui tarde, perd.</p>
      </footer>
    </div>
  );
}
