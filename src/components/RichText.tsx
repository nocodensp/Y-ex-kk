import type { ReactNode } from 'react';

/** Affiche un texte simple mis en forme (titres « ## », listes « - », **gras**) sans jamais injecter de HTML. */
export function RichText({ text }: { text: string }) {
  const bold = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <b key={i}>{part.slice(2, -2)}</b> : part);
  const out: ReactNode[] = [];
  let list: ReactNode[] = [];
  const flush = () => { if (list.length) { out.push(<ul key={`u${out.length}`}>{list}</ul>); list = []; } };
  text.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line) { flush(); return; }
    const h = line.match(/^#{1,4}\s+(.*)/);
    const li = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)/);
    if (h) { flush(); out.push(<h3 key={i}>{bold(h[1])}</h3>); }
    else if (li) list.push(<li key={i}>{bold(li[1])}</li>);
    else { flush(); out.push(<p key={i}>{bold(line)}</p>); }
  });
  flush();
  return <div className="richtext">{out}</div>;
}
