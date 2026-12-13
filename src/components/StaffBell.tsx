import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { Icon } from './ui';

interface StaffNotif { id: string; title: string; body: string; url: string; created_at: string; read_at: string | null }

function ago(d: string) {
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'à l’instant';
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  if (s < 172800) return 'hier';
  return new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

/**
 * Cloche de l'équipe : tout ce qui s'est passé pour ce membre (même les alertes ratées sur le
 * téléphone). Un clic ouvre la page concernée et marque l'alerte comme lue.
 */
export function StaffBell({ userId }: { userId: string }) {
  const [items, setItems] = useState<StaffNotif[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const nav = useNavigate();

  const load = useCallback(async () => {
    const [list, count] = await Promise.all([
      supabase.from('staff_notifications').select('*').order('created_at', { ascending: false }).limit(40),
      supabase.from('staff_notifications').select('id', { count: 'exact', head: true }).is('read_at', null),
    ]);
    if (list.data) setItems(list.data as StaffNotif[]);
    if (typeof count.count === 'number') setUnread(count.count);
  }, []);

  useEffect(() => {
    void load();
    // en direct quand une alerte arrive, plus un rattrapage quand on revient sur l'application
    const ch = supabase.channel(`cloche-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'staff_notifications', filter: `user_id=eq.${userId}` }, () => { void load(); })
      .subscribe();
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    const t = window.setInterval(load, 120_000);
    return () => { void supabase.removeChannel(ch); document.removeEventListener('visibilitychange', onVisible); window.clearInterval(t); };
  }, [load, userId]);

  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) { setOpen(false); setConfirmClear(false); } };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setConfirmClear(false); } };
    document.addEventListener('mousedown', out);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', esc); };
  }, [open]);

  async function openItem(n: StaffNotif) {
    setOpen(false);
    if (!n.read_at) {
      setItems((l) => l.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
      setUnread((u) => Math.max(0, u - 1));
      await supabase.from('staff_notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id);
    }
    if (n.url && n.url.startsWith('/')) nav(n.url);
  }

  async function readAll() {
    const now = new Date().toISOString();
    setItems((l) => l.map((x) => ({ ...x, read_at: x.read_at ?? now })));
    setUnread(0);
    await supabase.from('staff_notifications').update({ read_at: now }).is('read_at', null);
  }

  async function clearRead() {
    setConfirmClear(false);
    await supabase.from('staff_notifications').delete().not('read_at', 'is', null);
    void load();
  }

  const hasRead = items.some((n) => n.read_at);

  return (
    <div className="bell" ref={box}>
      <button type="button" className="bell-btn" aria-haspopup="dialog" aria-expanded={open}
        aria-label={unread ? `Notifications : ${unread} non lue${unread > 1 ? 's' : ''}` : 'Notifications'}
        onClick={() => { setOpen((o) => !o); setConfirmClear(false); if (!open) void load(); }}>
        <Icon name="bell" />
        {unread > 0 && <span className="bell-badge">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="bell-panel" role="dialog" aria-label="Notifications">
          <div className="bell-head">
            <b>Notifications</b>
            {unread > 0 && <button type="button" className="bell-link" onClick={readAll}>Tout marquer comme lu</button>}
          </div>
          <div className="bell-list">
            {items.length === 0 ? (
              <p className="bell-empty">Rien pour le moment. Les nouvelles commandes, livraisons et paiements apparaîtront ici.</p>
            ) : items.map((n) => (
              <button type="button" key={n.id} className={`bell-item ${n.read_at ? '' : 'is-unread'}`} onClick={() => openItem(n)}>
                <span className="bell-dot" aria-hidden="true" />
                <span className="bell-txt">
                  <b>{n.title}</b>
                  {n.body && <span>{n.body}</span>}
                  <small>{ago(n.created_at)}</small>
                </span>
              </button>
            ))}
          </div>
          {hasRead && (
            <div className="bell-foot">
              {confirmClear ? (
                <>
                  <span>Effacer les notifications déjà lues ?</span>
                  <button type="button" className="btn btn-ko btn-sm" onClick={clearRead}>Oui, effacer</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmClear(false)}>Non</button>
                </>
              ) : (
                <button type="button" className="bell-link" onClick={() => setConfirmClear(true)}>Effacer les notifications lues</button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
