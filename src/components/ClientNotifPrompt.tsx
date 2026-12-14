import { useCallback, useEffect, useState } from 'react';
import { clientPushState, enableClientPush, isAndroid, isInstalled, isIos, type ClientPush } from '../lib/device';
import { InstallSteps, promptInstall, useInstallAvailable } from './PwaInstallPrompt';
import { Modal } from './ui';
import { shopName } from '../lib/settings';

const ASKED = 'yn-notif-asked';
const AGAIN_AFTER = 2 * 24 * 3600_000; // la grande fenêtre revient tous les 2 jours tant que ce n'est pas activé

/** Étapes pour débloquer les notifications refusées */
function UnblockSteps() {
  if (isIos()) {
    return (
      <ol className="guide-steps">
        <li>Ouvre les <b>Réglages</b> de l'iPhone.</li>
        <li>Touche <b>Notifications</b>, puis <b>{shopName()}</b>.</li>
        <li>Active <b>« Autoriser les notifications »</b>.</li>
      </ol>
    );
  }
  if (isAndroid() && isInstalled()) {
    return (
      <ol className="guide-steps">
        <li>Appuie longtemps sur l'icône <b>{shopName()}</b> de ton écran d'accueil.</li>
        <li>Touche <b>ⓘ Infos sur l'appli</b>, puis <b>Notifications</b>.</li>
        <li>Active <b>« Toutes les notifications »</b>, puis rouvre l'application.</li>
      </ol>
    );
  }
  if (isAndroid()) {
    return (
      <ol className="guide-steps">
        <li>Touche l'icône <b>à gauche de l'adresse</b> du site (cadenas ou réglages).</li>
        <li>Touche <b>Autorisations</b> puis <b>Notifications</b>.</li>
        <li>Choisis <b>Autoriser</b>, puis recharge la page.</li>
      </ol>
    );
  }
  return (
    <ol className="guide-steps">
      <li>Clique sur l'icône <b>à gauche de l'adresse</b> du site.</li>
      <li>À la ligne <b>Notifications</b>, choisis <b>Autoriser</b>.</li>
      <li>Recharge la page.</li>
    </ol>
  );
}

/**
 * Pousse les clients à activer les alertes :
 * - grande fenêtre à la première visite (puis tous les 2 jours tant que ce n'est pas fait) ;
 * - bandeau fixe sous la barre du haut, qui reste tant que les alertes ne sont pas activées.
 * Sur iPhone, il faut d'abord installer l'application : on guide l'installation en premier.
 */
export function ClientNotifPrompt() {
  const [state, setState] = useState<ClientPush | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const canPrompt = useInstallAvailable();

  // La bande n'existe que tant que les alertes ne sont PAS actives : dès qu'elles le sont, elle disparaît
  // (aucun bouton pour les couper). Si le téléphone a déjà donné l'autorisation mais que l'abonnement
  // manque, on le refait en silence, sans rien demander ni afficher.
  const refresh = useCallback(() => {
    void clientPushState().then(async (s) => {
      if (s === 'off' && 'Notification' in window && Notification.permission === 'granted') {
        try { s = await enableClientPush(); } catch { /* réessayé à la prochaine ouverture */ }
      }
      setState(s);
    });
  }, []);
  useEffect(() => {
    refresh();
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    window.addEventListener('yn-push-change', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('yn-push-change', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refresh]);

  // première visite : la fenêtre s'ouvre toute seule après quelques secondes
  useEffect(() => {
    if (!state || state === 'on' || state === 'unsupported') return;
    const last = Number(localStorage.getItem(ASKED) || 0);
    if (Date.now() - last < AGAIN_AFTER) return;
    const t = window.setTimeout(() => setOpen(true), 4000);
    return () => window.clearTimeout(t);
  }, [state]);

  if (!state || state === 'on' || state === 'unsupported') return null;

  function later() {
    localStorage.setItem(ASKED, String(Date.now()));
    setOpen(false);
    setMsg(null);
  }

  async function activate() {
    setBusy(true); setMsg(null);
    try {
      const r = await enableClientPush();
      setState(r);
      if (r === 'on') { localStorage.setItem(ASKED, String(Date.now())); setMsg(null); setOpen(false); }
      else if (r === 'off') setMsg('Tu n\'as pas encore autorisé. Touche « Autoriser » quand ton téléphone le demande.');
    } catch {
      setMsg('Impossible pour le moment. Vérifie ta connexion et réessaie.');
    }
    setBusy(false);
  }

  const band = state === 'ios-install'
    ? { icon: '📲', text: 'Installe l\'application pour recevoir les alertes promos', cta: 'Comment faire' }
    : state === 'denied'
      ? { icon: '🔕', text: 'Les alertes sont bloquées sur cet appareil', cta: 'Débloquer' }
      : { icon: '🔔', text: 'Active les alertes : grosses promos, nouveautés, ta réservation', cta: 'Activer' };

  return (
    <>
      <div className={`notif-band ${state === 'denied' ? 'is-blocked' : ''}`} role="region" aria-label="Alertes de la boutique">
        <div className="wrap">
          <span className="notif-band-ico" aria-hidden="true">{band.icon}</span>
          <span className="notif-band-text">{band.text}</span>
          <button className="btn btn-sm notif-band-btn" onClick={() => (state === 'off' ? activate() : setOpen(true))} disabled={busy}>
            {busy ? '…' : band.cta}
          </button>
        </div>
      </div>

      {open && (
        <Modal label="Alertes de la boutique" onClose={later}>
          <div className="notif-modal">
            <div className="notif-modal-ico" aria-hidden="true">{state === 'ios-install' ? '📲' : state === 'denied' ? '🔕' : '🔔'}</div>
            {state === 'ios-install' ? (
              <>
                <h2>Installe d'abord l'application</h2>
                <p>Sur iPhone, les alertes ne marchent qu'avec l'application installée. C'est gratuit et ça prend 10 secondes :</p>
                <InstallSteps />
                <p className="small muted">Une fois l'application ouverte depuis son icône, on te proposera d'activer les alertes.</p>
                <button className="btn btn-primary btn-block" onClick={later}>J'ai compris</button>
              </>
            ) : state === 'denied' ? (
              <>
                <h2>Les alertes sont bloquées</h2>
                <p>Tu as refusé les notifications sur cet appareil. Pour ne plus rater les ventes flash, réactive-les :</p>
                <UnblockSteps />
                <button className="btn btn-primary btn-block" onClick={() => { refresh(); later(); }}>C'est fait</button>
                <button className="btn btn-ghost btn-block" onClick={later}>Plus tard</button>
              </>
            ) : (
              <>
                <h2>Ne rate plus aucune bonne affaire</h2>
                <ul className="notif-perks">
                  <li><b>Grosses promos</b> dès qu'elles tombent</li>
                  <li><b>Nouveaux produits</b> avant tout le monde</li>
                  <li><b>Ta réservation</b> : on te prévient dès qu'elle arrive</li>
                </ul>
                <p className="small muted">Quelques alertes par jour au maximum, jamais la nuit. Ton téléphone va te demander l'autorisation : touche <b>« Autoriser »</b>.</p>
                {msg && <div className="alert alert-ko">{msg}</div>}
                <button className="btn btn-primary btn-block" onClick={activate} disabled={busy}>{busy ? 'Activation…' : 'Oui, préviens-moi'}</button>
                {!isInstalled() && canPrompt && (
                  <button className="btn btn-soft btn-block" onClick={() => { void promptInstall(); }}>Installer aussi l'application</button>
                )}
                <button className="btn btn-ghost btn-block" onClick={later}>Plus tard</button>
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
