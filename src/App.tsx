import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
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
import { useStaffNoindex } from './lib/seo';

function SeoGuard() { useStaffNoindex(); return null; }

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
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </>
  );
}
