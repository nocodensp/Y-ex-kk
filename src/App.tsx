import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './lib/auth';
import { isConfigured } from './lib/supabase';
import Home from './pages/public/Home';
import ProductPage from './pages/public/ProductPage';
import Login from './pages/staff/Login';
import Join from './pages/staff/Join';
import Calls from './pages/staff/Calls';
import Deliveries from './pages/staff/Deliveries';
import { StaffLayout } from './pages/staff/StaffLayout';
import Dashboard from './pages/admin/Dashboard';
import Orders from './pages/admin/Orders';
import Products from './pages/admin/Products';
import Team from './pages/admin/Team';
import Zones from './pages/admin/Zones';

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
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/p/:slug" element={<ProductPage />} />
          <Route path="/connexion" element={<Login />} />
          <Route path="/rejoindre/:token" element={<Join />} />
          <Route path="/appels" element={<StaffLayout roles={['admin', 'agent']}><Calls /></StaffLayout>} />
          <Route path="/livraison" element={<StaffLayout roles={['admin', 'livreur']}><Deliveries /></StaffLayout>} />
          <Route path="/admin" element={<StaffLayout roles={['admin']}><Dashboard /></StaffLayout>} />
          <Route path="/admin/commandes" element={<StaffLayout roles={['admin']}><Orders /></StaffLayout>} />
          <Route path="/admin/produits" element={<StaffLayout roles={['admin']}><Products /></StaffLayout>} />
          <Route path="/admin/equipe" element={<StaffLayout roles={['admin']}><Team /></StaffLayout>} />
          <Route path="/admin/zones" element={<StaffLayout roles={['admin']}><Zones /></StaffLayout>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
