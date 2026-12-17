// Fenêtre d'import d'un fichier Glypheo : panneaux à reprendre comme sorties, puis rapport
// (à vérifier, perdu, adapté, repris) avant d'ouvrir le nouveau spectacle.
import { useMemo, useState } from 'preact/hooks';
import { closeModal, toast, setState } from './store.js';
import { Modal } from './ui.jsx';
import { glypheoToProject, glypheoSummary, defaultPanelSlots, REPORT_KINDS, reportText } from '../../shared/glypheo.js';

const pl = (n, one, many) => `${n} ${n > 1 ? many : one}`;
// Pixels sans séparateur de milliers (comme dans Réglages › Sorties), décimales à la française.
const num = (n) => String(Math.round(n * 10) / 10).replace('.', ',');

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

export function GlypheoModal({ data }) {
  const g = data.data;
  const usable = useMemo(() => new Set(defaultPanelSlots(g)), [g]);
  const [sel, setSel] = useState(() => new Set(usable));
  const [busy, setBusy] = useState(false);
  const built = useMemo(() => glypheoToProject(g, { title: data.title, panels: [...sel] }), [g, sel, data.title]);
  const sum = useMemo(() => glypheoSummary(g), [g]);
  const trackName = new Map(g.tracks.map((t) => [t.id, t.name]));
  const outBySlot = new Map(built.outputs.map((o) => [o.slot, o]));
  const toggle = (slot) => {
    const next = new Set(sel);
    if (next.has(slot)) next.delete(slot);
    else next.add(slot);
    setSel(next);
  };
  const open = async () => {
    setBusy(true);
    try {
      // Le processus principal demande d'abord d'enregistrer le spectacle en cours s'il a changé.
      const ok = await window.api.invoke('glypheo:open', built.project, data.fileName);
      if (!ok) setBusy(false);
      // Les numéros Glypheo sont dans les notes : on affiche la colonne des notes.
      else if (built.project.cues.some((c) => c.note)) setState({ showNotes: true });
    } catch (e) {
      setBusy(false);
      toast(`Ouverture impossible : ${e.message || e}`, 'error', 8000);
    }
  };
  const copy = async () => {
    await copyText(reportText(data.fileName, built.report));
    toast('Rapport copié.', 'ok', 2500);
  };
  const extras = [
    sum.disabled && pl(sum.disabled, 'désactivé', 'désactivés'),
    sum.intermediates && pl(sum.intermediates, 'intermédiaire', 'intermédiaires'),
    sum.transitions && pl(sum.transitions, 'transition', 'transitions'),
  ].filter(Boolean);
  return (
    <Modal
      title={`Ouvrir le fichier Glypheo « ${data.fileName} »`}
      onClose={closeModal}
      wide
      className="glypheo-modal"
      footer={
        <>
          <button class="btn" onClick={copy} title="Copier le rapport en texte (pour le garder ou l’envoyer)">
            Copier le rapport
          </button>
          <span class="spacer" />
          <button class="btn" onClick={closeModal}>
            Annuler
          </button>
          <button class="btn primary" disabled={busy} onClick={open}>
            Ouvrir comme nouveau spectacle
          </button>
        </>
      }
    >
      <p class="hint gl-intro">
        Le fichier devient un <b>nouveau spectacle</b>, à enregistrer ensuite en .dida. Le fichier Glypheo n’est pas modifié, et le spectacle ouvert en ce moment non plus.
      </p>
      <div class="gl-counts">
        <span>
          <b>{sum.titles}</b> {sum.titles > 1 ? 'surtitres' : 'surtitre'}
          {extras.length > 0 && ` (${extras.join(', ')})`}
        </span>
        <span>
          <b>{sum.tracks}</b> {sum.tracks > 1 ? 'pistes' : 'piste'} : {g.tracks.map((t) => t.name).join(', ') || '—'}
        </span>
        <span>
          <b>{sum.groups}</b> {sum.groups > 1 ? 'groupes' : 'groupe'}
        </span>
      </div>

      <h3>Panneaux → sorties</h3>
      {g.panels.length ? (
        <div class="gl-table-wrap">
          <table class="gl-panels">
            <thead>
              <tr>
                <th />
                <th>Panneau Glypheo</th>
                <th>Pistes</th>
                <th class="gl-r">Taille</th>
                <th class="gl-r">Zoom</th>
                <th class="gl-r">Sortie Didascalia</th>
              </tr>
            </thead>
            <tbody>
              {g.panels.map((pn) => {
                const ok = usable.has(pn.slot);
                const out = outBySlot.get(pn.slot);
                return (
                  <tr key={pn.slot} class={sel.has(pn.slot) && ok ? '' : 'off'}>
                    <td>
                      <input type="checkbox" checked={ok && sel.has(pn.slot)} disabled={!ok} onChange={() => toggle(pn.slot)} aria-label={`Reprendre ${pn.title}`} />
                    </td>
                    <td>{pn.title}</td>
                    <td>{pn.tracks.map((id) => trackName.get(id)).filter(Boolean).join(', ') || <span class="dim">aucune piste</span>}</td>
                    <td class="num">
                      {num(pn.width)} × {num(pn.height)}
                    </td>
                    <td class="num">{num(pn.zoom)} %</td>
                    <td class="num">
                      {out ? `${out.width} × ${out.height} px${out.textScale !== 100 ? ` · texte ${out.textScale} %` : ''}` : <span class="dim">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p class="hint">Aucun panneau dans ce fichier : une sortie standard sera créée.</p>
      )}
      <p class="hint">
        Décochez les panneaux qui ne servent pas : ils ne deviendront pas des sorties. Chaque sortie prend la taille de l’écran choisi dans Glypheo (sinon
        1920 × 1080), et le texte y garde la taille et la place qu’il avait dans son panneau.
      </p>

      <h3>Rapport</h3>
      <div class="gl-report">
        {REPORT_KINDS.map((k) => {
          const items = built.report.filter((r) => r.kind === k.id);
          if (!items.length) return null;
          return (
            <section class={`gl-sec gl-${k.id}`} key={k.id}>
              <h4>
                {k.label} <span class="gl-n">{items.length}</span>
              </h4>
              <ul>
                {items.map((r, i) => (
                  <li key={i}>{r.text}</li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </Modal>
  );
}
