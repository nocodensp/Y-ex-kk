import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';

/** Aperçu de mise en page, uniquement en développement local (jamais inclus dans le site en ligne). */
export function Apercu({ children }: { children: ReactNode }) {
  const pages = ['tendances', 'abonnement', 'fournisseurs', 'marges', 'clients', 'rapport', 'rentabilite', 'boutique'];
  return (
    <div className="app">
      <header className="topbar"><div className="wrap"><b>Aperçu local</b></div></header>
      <nav className="nav"><div className="wrap">{pages.map((p) => <NavLink key={p} to={`/apercu/${p}`}>{p}</NavLink>)}</div></nav>
      <main className="wrap page" style={{ flex: 1 }}>{children}</main>
    </div>
  );
}
