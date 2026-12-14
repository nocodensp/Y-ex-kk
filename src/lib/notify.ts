// Alertes pour l'équipe : son + notification système quand l'application est ouverte.
// (Les notifications push application fermée arriveront en v1.1, via une fonction Supabase.)

let ctx: AudioContext | null = null;

export function beep() {
  try {
    ctx ??= new AudioContext();
    const t = ctx.currentTime;
    [0, 0.18].forEach((d, i) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      o.frequency.value = i ? 1320 : 880;
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.25, t + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.16);
      o.connect(g).connect(ctx!.destination);
      o.start(t + d); o.stop(t + d + 0.17);
    });
  } catch { /* son indisponible */ }
}

export async function askNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'default') return Notification.requestPermission();
  return Notification.permission;
}

export async function notify(title: string, body: string, tag?: string) {
  beep();
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    // Si cet appareil reçoit déjà le push serveur, ne double pas la notification
    // système avec celle déclenchée par Realtime quand l'application est ouverte.
    if ('PushManager' in window && await reg?.pushManager.getSubscription()) return;
    if (reg) await reg.showNotification(title, { body, tag, icon: '/icons/icon-192.png', badge: '/icons/badge-panier-96.png' });
    else new Notification(title, { body, tag, icon: '/icons/icon-192.png' });
  } catch { /* ignoré */ }
}
