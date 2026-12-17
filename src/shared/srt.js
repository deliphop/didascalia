// Fichiers SRT pour la captation, à partir d'un enregistrement des tops (REC)
// ou, à défaut, avec des durées estimées d'après la longueur du texte.

import { stripMarkup, stripColorTags } from './markup.js';

/** Transforme les événements d'un enregistrement en sous-titres { start, end, texts }. */
export function segmentsFromRecording(rec, { minMs = 200 } = {}) {
  const ev = rec.events || [];
  const out = [];
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i];
    if (e.kind !== 'show') continue;
    const end = i + 1 < ev.length ? ev[i + 1].t : rec.durationMs;
    if (end - e.t < minMs) continue; // passage éclair (on a fait défiler plusieurs surtitres)
    out.push({ start: e.t, end, cueId: e.cueId, number: e.number, texts: e.texts || {} });
  }
  return out;
}

/** Sans enregistrement : durée estimée d'après la lecture (15 caractères par seconde, entre 1,5 et 7 s). */
export function estimatedSegments(project, { cps = 15, minMs = 1500, maxMs = 7000, gapMs = 200 } = {}) {
  const out = [];
  let t = 0;
  const ref = project.referenceLanguage;
  for (const c of project.cues) {
    if (c.type !== 'title' || c.cut) continue; // un surtitre désactivé n'est pas joué
    const len = Math.max(0, ...Object.values(c.texts).map((x) => stripMarkup(x).length), stripMarkup(c.texts[ref] || '').length);
    if (!len) continue;
    const d = Math.round(Math.min(maxMs, Math.max(minMs, (len / cps) * 1000)));
    out.push({ start: t, end: t + d, cueId: c.id, texts: c.texts });
    t += d + gapMs;
  }
  return out;
}

export function srtTime(ms) {
  const v = Math.max(0, Math.round(ms));
  const h = Math.floor(v / 3600000);
  const m = Math.floor((v % 3600000) / 60000);
  const s = Math.floor((v % 60000) / 1000);
  const r = v % 1000;
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
}

/** Millisecondes écoulées depuis minuit (heure locale) à un instant donné. */
export function msOfDay(epoch) {
  const d = new Date(epoch);
  return ((d.getHours() * 60 + d.getMinutes()) * 60 + d.getSeconds()) * 1000 + d.getMilliseconds();
}

/**
 * Écrit un SRT.
 * langIds : langues à inclure (plusieurs = empilées dans le même sous-titre).
 * offsetMs : décalage ajouté à tous les temps (peut être négatif).
 * clockStart : instant de début du REC (ms depuis 1970) pour sortir en heure du jour, sinon null.
 */
export function buildSrt(segments, langIds, { offsetMs = 0, clockStart = null } = {}) {
  const base = clockStart ? msOfDay(clockStart) : 0;
  const blocks = [];
  for (const s of segments) {
    // Italique et gras restent (le SRT les comprend) ; pas de couleurs, comme pas de transitions.
    const text = langIds
      .map((id) => stripColorTags(s.texts[id] || '').trim())
      .filter(Boolean)
      .join('\n')
      .replace(/ /g, ' ');
    if (!text) continue;
    const a = base + s.start + offsetMs;
    const b = base + s.end + offsetMs;
    if (b <= 0) continue;
    blocks.push(`${blocks.length + 1}\r\n${srtTime(a)} --> ${srtTime(b)}\r\n${text.replace(/\n/g, '\r\n')}\r\n`);
  }
  return blocks.join('\r\n');
}
