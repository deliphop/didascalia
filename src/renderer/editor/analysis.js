// Alertes : lignes trop longues, trop de lignes, traduction manquante.
import { lineLengths } from '../../shared/markup.js';
import { cellScale } from '../../shared/model.js';

const cache = new WeakMap();

export function analyzeCue(cue, project) {
  if (cue.type !== 'title' || cue.cut) return null; // un surtitre désactivé n'est pas joué : pas d'alerte
  const { maxChars, maxLines } = project.split;
  const langs = project.languages;
  const key = `${maxChars}|${maxLines}|${langs.map((l) => `${l.id}:${l.sizeScale || 1}`).join(',')}`;
  const hit = cache.get(cue);
  if (hit && hit.key === key) return hit.res;
  const byLang = {};
  const issues = [];
  const filled = langs.filter((l) => (cue.texts[l.id] || '').trim());
  for (const l of langs) {
    const text = cue.texts[l.id] || '';
    const lens = lineLengths(text);
    const kinds = [];
    if (!text.trim()) {
      if (filled.length) {
        kinds.push('empty');
        issues.push({ lang: l.id, kind: 'empty', text: `${l.name} : traduction manquante.` });
      }
    } else {
      const longest = Math.max(...lens);
      // Plus petit, une ligne peut être plus longue (et inversement) : taille de la langue × taille de la cellule.
      const scale = (Number(l.sizeScale) || 1) * cellScale(cue, l.id);
      const limit = Math.max(5, Math.floor(maxChars / scale));
      if (lens.length > maxLines) {
        kinds.push('lines');
        issues.push({ lang: l.id, kind: 'lines', text: `${l.name} : trop de lignes, ${lens.length} sur ${maxLines}.` });
      }
      if (longest > limit) {
        kinds.push('chars');
        const at = scale !== 1 ? ` (à ${Math.round(scale * 100)} % de la taille)` : '';
        issues.push({ lang: l.id, kind: 'chars', text: `${l.name} : ligne trop longue, ${longest} caractères sur ${limit}${at}.` });
      }
    }
    if (kinds.length) byLang[l.id] = kinds;
  }
  const res = issues.length ? { issues, byLang, level: issues.some((i) => i.kind !== 'empty') ? 'warn' : 'info' } : null;
  cache.set(cue, { key, res });
  return res;
}

export function countAlerts(project) {
  let n = 0;
  for (const c of project.cues) if (analyzeCue(c, project)) n++;
  return n;
}
