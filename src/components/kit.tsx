import { useState, type ReactNode } from 'react';
import { Icon, type IconName } from './ui';

/** Briques communes des pages de l'espace équipe : même en-tête, mêmes onglets, mêmes panneaux partout. */

export function PageHeader({ icon, title, subtitle, actions }: { icon?: IconName; title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head ph">
      {icon && <span className="ph-icon" aria-hidden="true"><Icon name={icon} size={22} /></span>}
      <div className="ph-text"><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
      {actions && <div className="ph-actions">{actions}</div>}
    </header>
  );
}

export interface TabItem<K extends string> { key: K; label: string; icon?: IconName; count?: number }
export function Tabs<K extends string>({ items, value, onChange, label }: { items: TabItem<K>[]; value: K; onChange: (k: K) => void; label: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((t) => (
        <button key={t.key} type="button" role="tab" aria-selected={value === t.key} className={value === t.key ? 'on' : ''} onClick={() => onChange(t.key)}>
          {t.icon && <Icon name={t.icon} size={16} />}<span>{t.label}</span>
          {t.count ? <em className="tabs-count">{t.count}</em> : null}
        </button>
      ))}
    </div>
  );
}

/** Panneau blanc avec un titre, une explication et une action à droite */
export function Panel({ title, subtitle, icon, action, children, className = '', tone }: {
  title?: ReactNode; subtitle?: ReactNode; icon?: IconName; action?: ReactNode; children?: ReactNode; className?: string; tone?: 'accent';
}) {
  return (
    <section className={`card pnl ${tone ? `pnl-${tone}` : ''} ${className}`}>
      {(title || action) && (
        <div className="pnl-head">
          {icon && <span className="pnl-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>}
          <div className="pnl-title">{title && <h2>{title}</h2>}{subtitle && <p>{subtitle}</p>}</div>
          {action && <div className="pnl-action">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function SectionTitle({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="sec-head">
      <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
      {action}
    </div>
  );
}

export type Tone = 'ok' | 'ko' | 'warn' | 'accent' | undefined;
export function Stat({ label, value, hint, tone, icon }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone; icon?: IconName }) {
  return (
    <div className={`stat ${tone ? `stat-${tone}` : ''}`}>
      <span className="stat-l">{icon && <Icon name={icon} size={15} />}{label}</span>
      <span className="stat-v">{value}</span>
      {hint && <span className="stat-h">{hint}</span>}
    </div>
  );
}
export const Stats = ({ children, min = 180 }: { children: ReactNode; min?: number }) =>
  <div className="stats" style={{ ['--stat-min' as string]: `${min}px` }}>{children}</div>;

/** Petit encadré d'information */
export function Note({ tone = 'info', icon, children }: { tone?: 'info' | 'warn' | 'ok' | 'ko'; icon?: IconName; children: ReactNode }) {
  const ic: IconName = icon ?? (tone === 'warn' ? 'clock' : tone === 'ok' ? 'check' : tone === 'ko' ? 'x' : 'msg');
  return <div className={`note note-${tone}`}><Icon name={ic} size={17} /><div>{children}</div></div>;
}

export function EmptyState({ icon = 'box', title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="es-icon" aria-hidden="true"><Icon name={icon} size={26} /></span>
      <b>{title}</b>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/** Champ numérique avec son unité (F CFA, %, jours) */
export function NumField({ label, value, onChange, unit, hint, disabled }: {
  label: string; value: string; onChange: (v: string) => void; unit?: string; hint?: ReactNode; disabled?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <span className="inp-unit">
        <input className="input tab" inputMode="numeric" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />
        {unit && <em>{unit}</em>}
      </span>
      {hint && <small>{hint}</small>}
    </label>
  );
}

/** En-tête et pied des fenêtres : titre + explication, actions alignées en bas */
export function ModalHead({ title, subtitle, icon }: { title: ReactNode; subtitle?: ReactNode; icon?: IconName }) {
  return (
    <div className="mhead">
      {icon && <span className="pnl-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>}
      <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
    </div>
  );
}
export const ModalFoot = ({ children }: { children: ReactNode }) => <div className="mfoot">{children}</div>;

/** Suppression en deux temps : un lien discret, puis une vraie confirmation */
export function DangerConfirm({ label, question, confirmLabel = 'Oui, supprimer', onConfirm }: { label: string; question: ReactNode; confirmLabel?: string; onConfirm: () => void }) {
  const [ask, setAsk] = useState(false);
  if (!ask) return <button type="button" className="btn-danger-link" onClick={() => setAsk(true)}>{label}</button>;
  return (
    <div className="danger-box">
      <p>{question}</p>
      <div className="row"><button type="button" className="btn btn-ko btn-sm" onClick={onConfirm}>{confirmLabel}</button><button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsk(false)}>Annuler</button></div>
    </div>
  );
}

/** Liste de puces qui se replie au-delà de `max` */
export function ChipList({ items, onPick, max = 6, tone }: { items: string[]; onPick: (i: string) => void; max?: number; tone?: 'warn' }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, max);
  return (
    <div className="idea-chips">
      {shown.map((i) => <button key={i} type="button" className={`idea-chip ${tone ?? ''}`} onClick={() => onPick(i)}>{i}</button>)}
      {items.length > max && <button type="button" className="idea-chip more" onClick={() => setAll(!all)}>{all ? 'Moins' : `+${items.length - max}`}</button>}
    </div>
  );
}
