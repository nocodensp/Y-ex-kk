import { useEffect, useState } from 'react';
import { isAndroid, isInstalled, isIos, isMobile, registerDevice } from '../lib/device';
import { shopName } from '../lib/settings';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

// l'événement d'installation peut arriver avant que le composant soit affiché : on le garde
let savedEvent: InstallPromptEvent | null = null;
const listeners = new Set<(e: InstallPromptEvent | null) => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    savedEvent = event as InstallPromptEvent;
    listeners.forEach((l) => l(savedEvent));
  });
  window.addEventListener('appinstalled', () => {
    savedEvent = null;
    listeners.forEach((l) => l(null));
    void registerDevice(true);
  });
}

/** Ouvre la fenêtre d'installation du navigateur quand elle existe (Android, ordinateur) */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'manual'> {
  if (!savedEvent) return 'manual';
  try {
    await savedEvent.prompt();
    const choice = await savedEvent.userChoice;
    savedEvent = null;
    listeners.forEach((l) => l(null));
    if (choice.outcome === 'accepted') void registerDevice(true);
    return choice.outcome;
  } catch {
    return 'manual';
  }
}

export function useInstallAvailable() {
  const [ev, setEv] = useState<InstallPromptEvent | null>(savedEvent);
  useEffect(() => { listeners.add(setEv); return () => { listeners.delete(setEv); }; }, []);
  return Boolean(ev);
}

/** Étapes pour installer l'application, selon l'appareil */
export function InstallSteps() {
  if (isIos()) {
    return (
      <ol className="guide-steps">
        <li>Ouvre cette page dans <b>Safari</b> (pas dans Facebook ou WhatsApp).</li>
        <li>Touche le bouton <b>Partager</b> <span className="guide-ico" aria-hidden="true">⬆︎</span> en bas de l'écran.</li>
        <li>Choisis <b>« Sur l'écran d'accueil »</b>, puis <b>Ajouter</b>.</li>
        <li>Ouvre <b>{shopName()}</b> depuis sa nouvelle icône.</li>
      </ol>
    );
  }
  if (isAndroid()) {
    return (
      <ol className="guide-steps">
        <li>Ouvre cette page dans <b>Chrome</b> (pas dans Facebook ou WhatsApp).</li>
        <li>Touche le menu <b>⋮</b> en haut à droite.</li>
        <li>Choisis <b>« Installer l'application »</b> ou <b>« Ajouter à l'écran d'accueil »</b>.</li>
        <li>Ouvre <b>{shopName()}</b> depuis sa nouvelle icône.</li>
      </ol>
    );
  }
  return (
    <ol className="guide-steps">
      <li>Dans <b>Chrome</b> ou <b>Edge</b>, clique sur l'icône <b>Installer</b> à droite de la barre d'adresse.</li>
      <li>Ou ouvre le menu du navigateur et choisis <b>« Installer {shopName()} »</b>.</li>
    </ol>
  );
}

const SNOOZE = 'yn-install-snooze';

export function PwaInstallPrompt() {
  const [installed, setInstalled] = useState(isInstalled);
  const [hiddenUntil, setHiddenUntil] = useState(() => Number(sessionStorage.getItem(SNOOZE) || 0));
  const [now, setNow] = useState(Date.now());
  const canPrompt = useInstallAvailable();
  const [showSteps, setShowSteps] = useState(false);

  useEffect(() => {
    void registerDevice();
    const media = window.matchMedia('(display-mode: standalone)');
    const refresh = () => setInstalled(isInstalled());
    const onInstalled = () => setInstalled(true);
    media.addEventListener('change', refresh);
    window.addEventListener('appinstalled', onInstalled);
    return () => { media.removeEventListener('change', refresh); window.removeEventListener('appinstalled', onInstalled); };
  }, []);

  // le bandeau revient tout seul quelques minutes après avoir été fermé
  useEffect(() => {
    if (hiddenUntil <= now) return;
    const t = window.setTimeout(() => setNow(Date.now()), hiddenUntil - now + 50);
    return () => window.clearTimeout(t);
  }, [hiddenUntil, now]);

  const visible = !installed && hiddenUntil <= now;
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('has-pwa-prompt', visible);
    return () => root.classList.remove('has-pwa-prompt');
  }, [visible]);

  if (!visible) return null;

  function close() {
    const until = Date.now() + (isMobile() ? 3 : 10) * 60_000;
    sessionStorage.setItem(SNOOZE, String(until));
    setShowSteps(false);
    setHiddenUntil(until);
    setNow(Date.now());
  }

  async function install() {
    const r = await promptInstall();
    if (r === 'accepted') setInstalled(true);
    else if (r === 'manual') setShowSteps((s) => !s);
  }

  return (
    <aside className={`pwa-install ${isMobile() ? 'is-mobile' : ''}`} role="region" aria-label={`Installer ${shopName()}`}>
      <div className="pwa-install__top">
        <img src="/icons/icon-192.png" alt="" className="pwa-install__icon" />
        <div className="pwa-install__copy">
          <b>Installe l'application {shopName()}</b>
          <span>Gratuit, 2 secondes. Les ventes flash en un clic et les alertes promos sur ton téléphone.</span>
        </div>
        <button className="pwa-install__close" onClick={close} aria-label="Plus tard">×</button>
      </div>
      {showSteps && <InstallSteps />}
      <div className="pwa-install__actions">
        <button className="btn btn-primary btn-sm" onClick={install}>
          {canPrompt ? 'Installer maintenant' : showSteps ? 'Masquer les étapes' : 'Voir comment installer'}
        </button>
        <button className="btn btn-ghost btn-sm" onClick={close}>Plus tard</button>
      </div>
    </aside>
  );
}
