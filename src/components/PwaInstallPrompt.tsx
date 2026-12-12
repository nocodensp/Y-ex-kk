import { useEffect, useState } from 'react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = () => /android/i.test(navigator.userAgent);

function isInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function PwaInstallPrompt() {
  const [installed, setInstalled] = useState(isInstalled);
  const [dismissed, setDismissed] = useState(false);
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(display-mode: standalone)');
    const refreshInstalled = () => setInstalled(isInstalled());
    const onInstallAvailable = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallEvent(null);
    };

    media.addEventListener('change', refreshInstalled);
    window.addEventListener('beforeinstallprompt', onInstallAvailable);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      media.removeEventListener('change', refreshInstalled);
      window.removeEventListener('beforeinstallprompt', onInstallAvailable);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (!installed && !dismissed) root.classList.add('has-pwa-prompt');
    else root.classList.remove('has-pwa-prompt');
    return () => root.classList.remove('has-pwa-prompt');
  }, [installed, dismissed]);

  if (installed || dismissed) return null;

  async function install() {
    if (!installEvent) {
      setShowInstructions((shown) => !shown);
      return;
    }
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      setInstallEvent(null);
      if (choice.outcome === 'accepted') setInstalled(true);
    } catch {
      setInstallEvent(null);
      setShowInstructions(true);
    }
  }

  const instruction = isIos()
    ? 'Dans Safari, touche Partager, puis « Sur l’écran d’accueil ». Ouvre ensuite Yéex Ñàkk depuis son icône.'
    : isAndroid()
      ? 'Dans le menu ⋮ de Chrome, choisis « Installer l’application » ou « Ajouter à l’écran d’accueil ».'
      : 'Dans Chrome ou Edge, utilise l’icône Installer dans la barre d’adresse ou le menu du navigateur.';

  return (
    <aside className="pwa-install" role="region" aria-label="Installer Yéex Ñàkk">
      <div className="pwa-install__copy">
        <b>Installe Yéex Ñàkk sur cet appareil</b>
        <span>Accède à la plateforme depuis une icône, comme une application.</span>
        {showInstructions && <span className="pwa-install__help">{instruction}</span>}
      </div>
      <div className="pwa-install__actions">
        <button className="btn btn-primary btn-sm" onClick={install}>
          {installEvent ? 'Installer' : showInstructions ? 'Masquer' : 'Comment installer'}
        </button>
        <button className="pwa-install__close" onClick={() => setDismissed(true)} aria-label="Fermer le conseil d’installation">×</button>
      </div>
    </aside>
  );
}
