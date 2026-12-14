import { DEFAULT_LOGO, useSettings } from '../lib/settings';

/** Logo de la boutique (réglé dans Réglages › Boutique), pour les fonds colorés */
export function BrandLogo({ className }: { className?: string }) {
  const s = useSettings();
  return <img className={className} src={s.logo_url || DEFAULT_LOGO} alt={s.shop_name} />;
}
