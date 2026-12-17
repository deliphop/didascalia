// REC (enregistrement des tops), export SRT et durées d'enchaînement automatique.
import { useMemo, useState } from 'preact/hooks';
import { state, update, closeModal, toast, showCmd, openModal } from './store.js';
import { Modal, Field, Check, NumberInput, useInterval } from './ui.jsx';
import { segmentsFromRecording } from '../../shared/srt.js';

const pad = (n) => String(n).padStart(2, '0');
export function hms(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
export function durationText(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return `${Math.round(ms / 1000)} s`;
  return m >= 60 ? `${Math.floor(m / 60)} h ${pad(m % 60)}` : `${m} min`;
}

/** Bouton REC avec durée écoulée. */
export function RecButton({ s, big }) {
  const [, tick] = useState(0);
  useInterval(() => s.rec.recording && tick((x) => x + 1), 500);
  const on = s.rec.recording;
  const click = () => {
    if (on && !window.confirm('Arrêter l’enregistrement des tops ?')) return;
    showCmd('rec');
  };
  return (
    <button class={`btn rec-btn ${on ? 'on' : ''} ${big ? 'big' : 'small'}`} onClick={click} title="Enregistre le moment de chaque surtitre, pour l’export SRT de la captation">
      <span class="rec-dot" />
      {on ? `REC ${hms(Date.now() - s.rec.startEpoch)} · ${s.rec.count || 0}` : 'REC'}
    </button>
  );
}

/** Ajoute au projet les enregistrements terminés (sans doublon). */
export function addRecordings(list) {
  const p = state.project;
  const known = new Set((p.recordings || []).map((r) => r.id));
  const fresh = list.filter((r) => r && r.projectId === p.id && !known.has(r.id));
  if (!fresh.length) return 0;
  const clean = fresh.map(({ id, name, startedAt, startEpoch, durationMs, events }) => ({ id, name, startedAt, startEpoch, durationMs, events }));
  update((pr) => ({ ...pr, recordings: [...(pr.recordings || []), ...clean] }));
  return fresh.length;
}

// --- Export SRT ---------------------------------------------------------------

export function SrtModal({ s }) {
  const p = s.project;
  const recs = [...(p.recordings || [])].sort((a, b) => b.startEpoch - a.startEpoch);
  const [recId, setRecId] = useState(recs[0] ? recs[0].id : '');
  const [langs, setLangs] = useState([p.referenceLanguage]);
  const [combine, setCombine] = useState(false);
  const [origin, setOrigin] = useState('rec');
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const rec = recs.find((r) => r.id === recId) || null;
  const segs = useMemo(() => (rec ? segmentsFromRecording(rec) : []), [rec]);
  const setRec = (id, patch) => update((pr) => ({ ...pr, recordings: pr.recordings.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));

  const run = async () => {
    setBusy(true);
    const res = await window.api.invoke('export:srt', {
      recordingId: rec ? rec.id : null,
      langs: p.languages.map((l) => l.id).filter((id) => langs.includes(id)),
      combine,
      origin,
      offsetMs: Math.round(offset * 1000),
    });
    setBusy(false);
    if (!res) return;
    if (res.error) toast(res.error, 'error', 8000);
    else {
      toast(`${res.files.length} fichier${res.files.length > 1 ? 's' : ''} SRT enregistré${res.files.length > 1 ? 's' : ''} (${res.count} sous-titres).`, 'ok', 7000);
      closeModal();
    }
  };

  return (
    <Modal
      title="Sous-titres SRT pour la captation"
      onClose={closeModal}
      wide
      footer={
        <>
          <button class="btn" onClick={closeModal}>
            Annuler
          </button>
          <button class="btn primary" disabled={busy || !langs.length} onClick={run}>
            {busy ? 'Export…' : 'Exporter…'}
          </button>
        </>
      }
    >
      <p class="hint">
        Un SRT associe chaque sous-titre à un horaire. Lancez <b>REC</b> dans la régie pendant la représentation filmée : chaque GO et chaque noir sont
        notés. En postproduction, le monteur cale le premier sous-titre sur la première réplique, et tout le reste suit. Les transitions ne passent pas
        dans le SRT.
      </p>
      <Field label="Source des horaires">
        <div class="check-col">
          {recs.map((r) => (
            <label class="check rec-choice" key={r.id}>
              <input type="radio" name="rec" checked={recId === r.id} onChange={() => setRecId(r.id)} />
              <input class="rec-name" value={r.name} onInput={(e) => setRec(r.id, { name: e.target.value })} onClick={(e) => e.stopPropagation()} />
              <span class="dim">
                {new Date(r.startEpoch).toLocaleString('fr-CH', { dateStyle: 'short', timeStyle: 'short' })} · {durationText(r.durationMs)} ·{' '}
                {r.events.filter((e) => e.kind === 'show').length} tops
              </span>
              <button
                class="icon-btn danger"
                title="Supprimer cet enregistrement"
                onClick={(e) => {
                  e.preventDefault();
                  if (!window.confirm(`Supprimer « ${r.name} » ? (Annulable avec Annuler)`)) return;
                  update((pr) => ({ ...pr, recordings: pr.recordings.filter((x) => x.id !== r.id) }));
                  if (recId === r.id) setRecId('');
                }}
              >
                ✕
              </button>
            </label>
          ))}
          <label class="check">
            <input type="radio" name="rec" checked={!rec} onChange={() => setRecId('')} />
            <span>Sans enregistrement : durées estimées d’après la longueur du texte (à recaler entièrement au montage)</span>
          </label>
        </div>
      </Field>
      {!recs.length && <p class="warn-text">Aucun enregistrement pour ce spectacle. Lancez REC dans la régie pendant une représentation.</p>}
      <Field label="Langues">
        <div class="check-row">
          {p.languages.map((l) => (
            <Check key={l.id} checked={langs.includes(l.id)} onChange={(v) => setLangs(v ? [...langs, l.id] : langs.filter((x) => x !== l.id))}>
              {l.name}
            </Check>
          ))}
        </div>
      </Field>
      {langs.length > 1 && (
        <Field label="Fichiers">
          <div class="check-col">
            <label class="check">
              <input type="radio" name="combine" checked={!combine} onChange={() => setCombine(false)} />
              <span>Un fichier par langue (le plus courant)</span>
            </label>
            <label class="check">
              <input type="radio" name="combine" checked={combine} onChange={() => setCombine(true)} />
              <span>Toutes les langues dans un seul fichier, empilées</span>
            </label>
          </div>
        </Field>
      )}
      {rec && (
        <Field label="Point zéro">
          <div class="check-col">
            <label class="check">
              <input type="radio" name="origin" checked={origin === 'rec'} onChange={() => setOrigin('rec')} />
              <span>00:00:00 = appui sur REC</span>
            </label>
            <label class="check">
              <input type="radio" name="origin" checked={origin === 'clock'} onChange={() => setOrigin('clock')} />
              <span>
                Heure du jour (début du REC à {new Date(rec.startEpoch).toLocaleTimeString('fr-CH')}) — pour une caméra en timecode « heure du jour »
              </span>
            </label>
          </div>
        </Field>
      )}
      <Field label="Décalage" hint="Ajouté à tous les horaires. Négatif pour avancer les sous-titres.">
        <NumberInput value={offset} step={0.1} onChange={setOffset} suffix="s" width={80} />
      </Field>
      {rec && (
        <p class="hint">
          {segs.length} sous-titres. Les surtitres restés moins de 0,2 s à l’écran (passés rapidement) sont ignorés. Premier sous-titre à{' '}
          {segs[0] ? hms(segs[0].start + offset * 1000) : '—'}.
        </p>
      )}
    </Modal>
  );
}

// --- Durées d'enchaînement depuis un enregistrement ---------------------------------

export function DurationsModal({ s, ids }) {
  const p = s.project;
  const recs = [...(p.recordings || [])].sort((a, b) => b.startEpoch - a.startEpoch);
  const [recId, setRecId] = useState(recs[0] ? recs[0].id : '');
  const rec = recs.find((r) => r.id === recId);
  const titles = ids.map((id) => p.cues.find((c) => c.id === id)).filter((c) => c && c.type === 'title');
  const plan = useMemo(() => {
    if (!rec) return [];
    const segs = segmentsFromRecording(rec, { minMs: 0 });
    // Le dernier surtitre de la sélection reste manuel : c'est là qu'on reprend la main.
    return titles.slice(0, -1).map((c) => {
      const seg = segs.find((g) => g.cueId === c.id);
      return { id: c.id, sec: seg ? Math.round((seg.end - seg.start) / 100) / 10 : null };
    });
  }, [rec, ids]);
  const found = plan.filter((x) => x.sec);
  const apply = () => {
    const m = new Map(found.map((x) => [x.id, x.sec]));
    update((pr) => ({ ...pr, cues: pr.cues.map((c) => (m.has(c.id) ? { ...c, autoNext: m.get(c.id) } : c)) }));
    toast(`Enchaînement automatique réglé sur ${found.length} surtitre${found.length > 1 ? 's' : ''}.`, 'ok');
    closeModal();
  };
  return (
    <Modal
      title="Durées d’enchaînement depuis un enregistrement"
      onClose={closeModal}
      footer={
        <>
          <button class="btn" onClick={closeModal}>
            Annuler
          </button>
          <button class="btn primary" disabled={!found.length} onClick={apply}>
            Appliquer à {found.length} surtitre{found.length > 1 ? 's' : ''}
          </button>
        </>
      }
    >
      {!recs.length ? (
        <p class="warn-text">Aucun enregistrement. Faites les tops une fois avec REC (en répétition), puis revenez ici.</p>
      ) : (
        <>
          <Field label="Enregistrement">
            <select value={recId} onChange={(e) => setRecId(e.target.value)}>
              {recs.map((r) => (
                <option value={r.id} key={r.id}>
                  {r.name} — {durationText(r.durationMs)}
                </option>
              ))}
            </select>
          </Field>
          <p class="hint">
            Chaque surtitre sélectionné passera seul au suivant après la durée qu’il a eue dans l’enregistrement. Le dernier de la sélection reste manuel :
            c’est là que vous reprenez la main. {plan.length - found.length > 0 && `${plan.length - found.length} surtitre(s) absent(s) de l’enregistrement ne seront pas modifiés.`}
          </p>
        </>
      )}
    </Modal>
  );
}

export function openDurations() {
  openModal('durations', { ids: state.selection.size ? [...state.project.cues.filter((c) => state.selection.has(c.id)).map((c) => c.id)] : [] });
}

/** Compte à rebours de l'enchaînement automatique en cours. */
export function AutoCountdown({ show }) {
  const [, tick] = useState(0);
  useInterval(() => show.autoAt && tick((x) => x + 1), 100);
  if (!show.autoAt) return null;
  const left = Math.max(0, show.autoAt - Date.now());
  const pct = show.autoMs ? (100 * left) / show.autoMs : 0;
  return (
    <div class="auto-count" title="GO, Précédent ou NOIR annulent l’enchaînement">
      <span>Suivant automatique dans {(left / 1000).toFixed(1).replace('.', ',')} s</span>
      <div class="auto-bar">
        <div style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
