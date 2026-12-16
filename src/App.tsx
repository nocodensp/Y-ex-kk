import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { pixelPageView } from './lib/metaPixel';
import { AuthProvider } from './lib/auth';
import { isConfigured } from './lib/supabase';
import Home from './pages/public/Home';
import ProductPage from './pages/public/ProductPage';
import Login from './pages/staff/Login';
import Join from './pages/staff/Join';
import Pending from './pages/staff/Pending';
import Calls from './pages/staff/Calls';
import Deliveries from './pages/staff/Deliveries';
import { StaffLayout } from './pages/staff/StaffLayout';
import { PwaInstallPrompt } from './components/PwaInstallPrompt';
import { OfflineSupport } from './components/OfflineSupport';
import Dashboard from './pages/admin/Dashboard';
import Orders from './pages/admin/Orders';
import Products from './pages/admin/Products';
import Team from './pages/admin/Team';
import Zones from './pages/admin/Zones';
import DriverPayouts from './pages/admin/DriverPayouts';
import Seo from './pages/admin/Seo';
import Tendances from './pages/admin/Tendances';
import Abonnement from './pages/admin/Abonnement';
import Fournisseurs from './pages/admin/Fournisseurs';
import Marges from './pages/admin/Marges';
import ClientsRisque from './pages/admin/ClientsRisque';
import Credits from './pages/admin/Credits';
import CarteLivreurs from './pages/admin/CarteLivreurs';
import Rapport from './pages/admin/Rapport';
import Rentabilite from './pages/admin/Rentabilite';
import { useStaffNoindex } from './lib/seo';
import { Apercu } from './pages/dev/Apercu';
import BoutiquePage, { ShopSettings } from './pages/admin/Boutique';
import NotifsPage from './pages/admin/CustomerNotifs';

function SeoGuard() { useStaffNoindex(); return null; }

/** Pixel Meta : seulement sur la boutique publique (accueil et pages produit), jamais sur les pages de l'équipe. */
function MetaPixelPages() {
  const { pathname } = useLocation();
  useEffect(() => { if (pathname === '/' || pathname.startsWith('/p/')) pixelPageView(pathname); }, [pathname]);
  return null;
}

function NotConfigured() {
  return (
    <div className="auth">
      <div className="box">
        <div className="logo"><img src="/logo-blanc.svg" alt="Yéex Ñàkk" /></div>
        <h1 style={{ fontSize: 20 }}>Base de données non reliée</h1>
        <p className="muted small">Copie <code>.env.example</code> en <code>.env</code> et renseigne l'adresse et la clé publique du projet Supabase, puis relance l'application.</p>
      </div>
    </div>
  );
}

export default function App() {
  if (!isConfigured) return <NotConfigured />;
  return (
    <>
      <PwaInstallPrompt />
      <OfflineSupport />
      <AuthProvider>
        <BrowserRouter>
          <SeoGuard />
          <MetaPixelPages />
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/p/:slug" element={<ProductPage />} />
            <Route path="/connexion" element={<Login />} />
            <Route path="/rejoindre/:token" element={<Join />} />
            <Route path="/en-attente" element={<Pending />} />
            <Route path="/appels" element={<StaffLayout need="appels"><Calls /></StaffLayout>} />
            <Route path="/livraison" element={<StaffLayout need="livraison"><Deliveries /></StaffLayout>} />
            <Route path="/admin" element={<StaffLayout need="tableau_de_bord"><Dashboard /></StaffLayout>} />
            <Route path="/admin/commandes" element={<StaffLayout need="commandes"><Orders /></StaffLayout>} />
            <Route path="/admin/paiements" element={<StaffLayout need="commandes"><DriverPayouts /></StaffLayout>} />
            <Route path="/admin/produits" element={<StaffLayout need="produits"><Products /></StaffLayout>} />
            <Route path="/admin/equipe" element={<StaffLayout need="equipe"><Team /></StaffLayout>} />
            <Route path="/admin/seo" element={<StaffLayout need="seo"><Seo /></StaffLayout>} />
            <Route path="/admin/zones" element={<StaffLayout need="zones"><Zones /></StaffLayout>} />
            <Route path="/admin/tendances" element={<StaffLayout need="tendances"><Tendances /></StaffLayout>} />
            <Route path="/admin/abonnement" element={<StaffLayout need="abonnement"><Abonnement /></StaffLayout>} />
            <Route path="/admin/boutique" element={<StaffLayout need="boutique"><BoutiquePage /></StaffLayout>} />
            <Route path="/admin/notifications" element={<StaffLayout need="notifs_clients"><NotifsPage /></StaffLayout>} />
            <Route path="/admin/fournisseurs" element={<StaffLayout need="fournisseurs"><Fournisseurs /></StaffLayout>} />
            <Route path="/admin/marges" element={<StaffLayout need="fournisseurs"><Marges /></StaffLayout>} />
            <Route path="/admin/clients" element={<StaffLayout need="commandes"><ClientsRisque /></StaffLayout>} />
            <Route path="/admin/credits" element={<StaffLayout need="credits"><Credits /></StaffLayout>} />
            <Route path="/admin/carte-livreurs" element={<StaffLayout need="commandes"><CarteLivreurs /></StaffLayout>} />
            <Route path="/admin/rapport" element={<StaffLayout need="analyses"><Rapport /></StaffLayout>} />
            <Route path="/admin/rentabilite" element={<StaffLayout need="analyses"><Rentabilite /></StaffLayout>} />
            {import.meta.env.DEV && ([['tendances', <Tendances />], ['abonnement', <Abonnement />], ['fournisseurs', <Fournisseurs />], ['marges', <Marges />], ['clients', <ClientsRisque />], ['rapport', <Rapport />], ['rentabilite', <Rentabilite />], ['boutique', <ShopSettings />], ['produits', <Products />], ['credits', <Credits />], ['carte-livreurs', <CarteLivreurs />]] as const).map(([k, el]) =>
              <Route key={k} path={`/apercu/${k}`} element={<Apercu>{el}</Apercu>} />)}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </>
  );
}
