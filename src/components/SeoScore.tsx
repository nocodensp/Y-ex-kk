import { useState } from 'react';
import { snippet } from '../lib/seo';
import { fcfa } from '../lib/format';
import { LEVEL_LABEL, type SeoResult } from '../lib/seoScore';

/** Pastille de score (0 à 100), verte, orange ou rouge. */
export function SeoBadge({ score, level, size = 'sm' }: { score: number; level: SeoResult['level']; size?: 'sm' | 'lg' }) {
  return (
    <span className={`seo-badge seo-${level} seo-badge-${size}`} title={`Score SEO : ${score}/100 · ${LEVEL_LABEL[level]}`}>
      {size === 'lg' ? <svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.9" className="seo-ring-bg" /><circle cx="18" cy="18" r="15.9" className="seo-ring" strokeDasharray={`${score} 100`} /></svg> : null}
      <b>{score}</b>{size === 'lg' && <small>/100</small>}
    </span>
  );
}

/** Panneau complet de la fiche produit : note, aperçu Google et conseils section par section. */
export function SeoScorePanel({ result, slug, name, price, description }: { result: SeoResult; slug: string; name: string; price: number; description: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const text = snippet(`${name} à ${fcfa(price)}. ${description} Livraison en 24 h à Dakar, paiement à la livraison.`);
  return (
    <section className="seo-panel" aria-label="Score SEO du produit">
      <div className="seo-panel-head">
        <SeoBadge score={result.total} level={result.level} size="lg" />
        <div>
          <b>Score SEO : {LEVEL_LABEL[result.level]}</b>
          <div className="small muted">{result.total >= 75 ? 'Fiche bien préparée pour Google.' : 'Suis les conseils ci-dessous : la note se met à jour pendant que tu écris.'}</div>
        </div>
      </div>
      <div className="seo-preview" aria-label="Aperçu sur Google">
        <small className="muted">Aperçu sur Google</small>
        <div className="seo-url">yeexnakk.com › p › {slug || 'lien-du-produit'}</div>
        <div className="seo-title">{result.googleTitle}</div>
        <div className="seo-desc">{text}</div>
      </div>
      <ul className="seo-sections">
        {result.sections.map((s) => {
          const lvl = s.score >= s.max * 0.75 ? 'bon' : s.score >= s.max * 0.4 ? 'moyen' : 'faible';
          return (
            <li key={s.key}>
              <button type="button" className="seo-sec-btn" aria-expanded={open === s.key} onClick={() => setOpen(open === s.key ? null : s.key)}>
                <span>{s.label}</span>
                <span className="seo-bar"><span className={`seo-${lvl}`} style={{ width: `${(s.score / s.max) * 100}%` }} /></span>
                <b className={`seo-txt-${lvl}`}>{Math.round(s.score)}/{s.max}</b>
              </button>
              {open === s.key && (
                <ul className="seo-tips">
                  {s.checks.map((c) => <li key={c.text} className={c.ok ? 'ok' : c.points > 0 ? 'mid' : ''}>{c.ok ? '✓' : c.points > 0 ? '◐' : '○'} {c.text}</li>)}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Petit score en direct sous un champ : note de la partie, note totale et le prochain conseil à suivre. */
export function SeoFieldHint({ result, keys }: { result: SeoResult; keys: string[] }) {
  const secs = result.sections.filter((s) => keys.includes(s.key));
  if (!secs.length) return null;
  const score = secs.reduce((a, s) => a + s.score, 0), max = secs.reduce((a, s) => a + s.max, 0);
  const lvl = score >= max * 0.75 ? 'bon' : score >= max * 0.4 ? 'moyen' : 'faible';
  const tip = secs.flatMap((s) => s.checks).find((c) => !c.ok);
  return (
    <span className="seo-hint" aria-live="polite">
      <span className="seo-hint-top">
        <span className="seo-bar"><span className={`seo-${lvl}`} style={{ width: `${(score / max) * 100}%` }} /></span>
        <b className={`seo-txt-${lvl}`}>{Math.round(score)}/{max}</b>
        <span className="muted">· score SEO total</span> <SeoBadge score={result.total} level={result.level} />
      </span>
      <span className={tip ? '' : 'seo-txt-bon'}>{tip ? `${tip.points > 0 ? '◐' : '○'} ${tip.text}` : '✓ Parfait pour cette partie'}</span>
    </span>
  );
}
