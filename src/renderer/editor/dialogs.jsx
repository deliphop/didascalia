// Fenêtres secondaires : recherche, export, aide, correction rapide, redécoupage.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { state, setState, closeModal, toast, update } from './store.js';
import { Modal, Check, NumberInput, Field } from './ui.jsx';
import { findMatches, replaceAll, replaceOne, focusCell, resplit, selectedIds } from './actions.js';
import { findById } from '../../shared/model.js';

// --- Rechercher / remplacer -------------------------------------------------

export function FindPanel({ s }) {
  const p = s.project;
  const [q, setQ] = useState('');
  const [rep, setRep] = useState('');
  const [opts, setOpts] = useState({ regex: false, caseSensitive: false, lang: '' });
  const [idx, setIdx] = useState(-1);
  const input = useRef(null);
  const matches = useMemo(() => findMatches(q, opts), [q, opts, p.cues]);
  useEffect(() => input.current && input.current.focus(), []);
  useEffect(() => setIdx(-1), [q, opts]);

  const go = (dir) => {
    if (!matches.length) return;
    // Repart de la position actuelle dans la grille quand c'est possible.
    let i = idx + dir;
    if (i >= matches.length) i = 0;
    if (i < 0) i = matches.length - 1;
    setIdx(i);
    const m = matches[i];
    focusCell(m.id, m.lang, null, [m.start, m.end]);
  };

  return (
    <div class="find-panel">
      <input
        ref={input}
        placeholder="Rechercher"
        value={q}
        onInput={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') go(e.shiftKey ? -1 : 1);
          if (e.key === 'Escape') setState({ findOpen: false });
        }}
      />
      <input placeholder="Remplacer par" value={rep} onInput={(e) => setRep(e.target.value)} />
      <select value={opts.lang} onChange={(e) => setOpts({ ...opts, lang: e.target.value })}>
        <option value="">Toutes les langues</option>
        {p.languages.map((l) => (
          <option value={l.id} key={l.id}>
            {l.name}
          </option>
        ))}
      </select>
      <Check checked={opts.caseSensitive} onChange={(v) => setOpts({ ...opts, caseSensitive: v })}>
        Aa
      </Check>
      <Check checked={opts.regex} onChange={(v) => setOpts({ ...opts, regex: v })}>
        Expression régulière
      </Check>
      <span class="find-count">{q ? (matches.length ? `${idx >= 0 ? idx + 1 : '–'} / ${matches.length}` : 'Aucun résultat') : ''}</span>
      <button class="btn small" onClick={() => go(-1)} disabled={!matches.length}>
        ◀
      </button>
      <button class="btn small" onClick={() => go(1)} disabled={!matches.length}>
        ▶
      </button>
      <button
        class="btn small"
        disabled={idx < 0 || !matches[idx]}
        onClick={() => {
          replaceOne(matches[idx], rep, { ...opts, query: q });
          setTimeout(() => go(0), 0);
        }}
      >
        Remplacer
      </button>
      <button
        class="btn small"
        disabled={!matches.length}
        onClick={() => {
          const n = replaceAll(q, rep, opts);
          toast(`${n} remplacement${n > 1 ? 's' : ''} effectué${n > 1 ? 's' : ''}.`);
        }}
      >
        Tout remplacer
      </button>
      <button class="icon-btn" onClick={() => setState({ findOpen: false })} title="Fermer">
        ✕
      </button>
    </div>
  );
}

// --- Export -----------------------------------------------------------------

const FORMAT_NAMES = { pdf: 'PDF pour la régie', xlsx: 'tableur Excel', csv: 'CSV', txt: 'texte' };

export function ExportModal({ s, format }) {
  const p = s.project;
  const [langs, setLangs] = useState(p.languages.map((l) => l.id));
  const [txtLang, setTxtLang] = useState(p.referenceLanguage);
  const [o, setO] = useState({ showCharacters: true, showNotes: false, showMarkers: true, landscape: true, fontSize: 10 });
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    const chosen = format === 'txt' ? [txtLang] : p.languages.map((l) => l.id).filter((id) => langs.includes(id));
    const suffix = format === 'txt' ? (findById(p.languages, txtLang) || {}).name : '';
    const res = await window.api.invoke('export:run', format, { ...o, langs: chosen, suffix });
    setBusy(false);
    if (!res) return;
    if (res.error) toast(`Export impossible : ${res.error}`, 'error', 8000);
    else {
      toast(`Exporté : ${res.file}`, 'ok', 6000);
      closeModal();
    }
  };
  return (
    <Modal
      title={`Exporter en ${FORMAT_NAMES[format]}`}
      onClose={closeModal}
      footer={
        <>
          <button class="btn" onClick={closeModal}>
            Annuler
          </button>
          <button class="btn primary" onClick={run} disabled={busy || (format !== 'txt' && !langs.length)}>
            {busy ? 'Export en cours…' : 'Exporter…'}
          </button>
        </>
      }
    >
      {format === 'txt' ? (
        <Field label="Langue">
          <select value={txtLang} onChange={(e) => setTxtLang(e.target.value)}>
            {p.languages.map((l) => (
              <option value={l.id} key={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <Field label="Langues">
          <div class="check-row">
            {p.languages.map((l) => (
              <Check key={l.id} checked={langs.includes(l.id)} onChange={(v) => setLangs(v ? [...langs, l.id] : langs.filter((x) => x !== l.id))}>
                {l.name}
              </Check>
            ))}
          </div>
        </Field>
      )}
      {format === 'pdf' && (
        <>
          <Field label="Contenu">
            <div class="check-col">
              <Check checked={o.showCharacters} onChange={(v) => setO({ ...o, showCharacters: v })}>
                Personnages
              </Check>
              <Check checked={o.showMarkers} onChange={(v) => setO({ ...o, showMarkers: v })}>
                Repères (actes, scènes, indications)
              </Check>
              <Check checked={o.showNotes} onChange={(v) => setO({ ...o, showNotes: v })}>
                Notes
              </Check>
            </div>
          </Field>
          <Field label="Page">
            <div class="check-row">
              <Check checked={o.landscape} onChange={(v) => setO({ ...o, landscape: v })}>
                Paysage
              </Check>
              <span>Taille du texte</span>
              <NumberInput value={o.fontSize} min={6} max={18} onChange={(v) => setO({ ...o, fontSize: v })} width={50} suffix="pt" />
            </div>
          </Field>
        </>
      )}
      {(format === 'xlsx' || format === 'csv') && (
        <p class="hint">
          Colonnes : N°, Personnage, une colonne par langue, Note, Repère. Ce fichier peut être envoyé aux traducteurs puis réimporté tel quel.
        </p>
      )}
    </Modal>
  );
}

// --- Correction rapide (pendant le spectacle) -------------------------------

export function QuickEditModal({ s, id }) {
  const p = s.project;
  const cue = p.cues.find((c) => c.id === id);
  const [texts, setTexts] = useState(cue ? { ...cue.texts } : {});
  if (!cue) return null;
  const save = () => {
    update((pr) => ({ ...pr, cues: pr.cues.map((c) => (c.id === id ? { ...c, texts: { ...c.texts, ...texts } } : c)) }));
    toast('Correction enregistrée. Elle s’affiche immédiatement si ce surtitre est à l’écran.', 'ok');
    closeModal();
  };
  return (
    <Modal
      title="Correction rapide"
      onClose={closeModal}
      footer={
        <>
          <button class="btn" onClick={closeModal}>
            Annuler
          </button>
          <button class="btn primary" onClick={save}>
            Enregistrer
          </button>
        </>
      }
    >
      {p.languages.map((l) => (
        <Field label={l.name} key={l.id}>
          <textarea class="qe-text" rows={3} value={texts[l.id] || ''} onInput={(e) => setTexts({ ...texts, [l.id]: e.target.value })} />
        </Field>
      ))}
    </Modal>
  );
}

// --- Redécoupage ------------------------------------------------------------

export function ResplitModal({ s }) {
  const p = s.project;
  const ids = useMemo(() => selectedIds(), []);
  const [o, setO] = useState({ maxChars: p.split.maxChars, maxLines: p.split.maxLines, tolerance: p.split.tolerance });
  const res = useMemo(() => resplit(ids, o), [ids, o, p.cues]);
  return (
    <Modal
      title="Redécouper la sélection"
      onClose={closeModal}
      footer={
        <>
          <button class="btn" onClick={closeModal}>
            Annuler
          </button>
          <button
            class="btn primary"
            disabled={!!res.error}
            onClick={() => {
              res.apply();
              closeModal();
            }}
          >
            Remplacer {ids.length} surtitre{ids.length > 1 ? 's' : ''} par {res.created ? res.created.length : 0}
          </button>
        </>
      }
    >
      <SplitOptions o={o} setO={setO} />
      {res.error ? (
        <p class="error-text">{res.error}</p>
      ) : (
        <div class="split-preview">
          {res.created.slice(0, 200).map((c, i) => (
            <div class="sp-item" key={i}>
              <span class="sp-num">{i + 1}</span>
              <pre>{c.texts[res.lang]}</pre>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

export function SplitOptions({ o, setO, extra }) {
  return (
    <div class="split-options">
      <Field label="Caractères par ligne">
        <NumberInput value={o.maxChars} min={10} max={120} onChange={(v) => setO({ ...o, maxChars: v })} width={60} />
      </Field>
      <Field label="Lignes par surtitre">
        <NumberInput value={o.maxLines} min={1} max={4} onChange={(v) => setO({ ...o, maxLines: v })} width={50} />
      </Field>
      <Field label="Tolérance" hint="Mots acceptés en dépassement pour finir une phrase">
        <NumberInput value={o.tolerance} min={0} max={8} onChange={(v) => setO({ ...o, tolerance: v })} width={50} suffix="mots" />
      </Field>
      {extra}
    </div>
  );
}

// --- Aide -------------------------------------------------------------------

export function HelpModal() {
  const mod = state.platform === 'darwin' ? '⌘' : 'Ctrl';
  const rows = [
    ['Espace, →, Page suivante', 'GO : surtitre suivant (hors saisie de texte)'],
    ['←, Page précédente', 'Surtitre précédent'],
    ['B ou point', 'Noir / rétablir'],
    ['Début (Home)', 'Revenir au début, écran vide'],
    ['Chiffres puis Entrée', 'Aller au numéro (mode spectacle)'],
    ['R', 'À revoir : marque le surtitre à l’écran (en édition : la sélection)'],
    ['Clic droit dans un texte', 'Orthographe, couper / copier / coller, couleurs, italique, gras, à revoir, désactivé'],
    ['Échap', 'Quitter la saisie de texte (les touches de régie redeviennent actives)'],
    [`${mod}+Entrée`, 'Scinder le surtitre au curseur'],
    [`${mod}+Maj+Entrée`, 'Fusionner avec le suivant'],
    [`${mod}+I / ${mod}+B`, 'Italique / gras sur la sélection'],
    [`${mod}+L`, 'Rééquilibrer les lignes'],
    ['Alt+↑ / Alt+↓', 'Monter / descendre la ligne'],
    [`${mod}+Maj+N / ${mod}+Maj+R`, 'Insérer un surtitre / un repère'],
    [`${mod}+D`, 'Dupliquer'],
    [`${mod}+F`, 'Rechercher et remplacer'],
    [`${mod}+E`, 'Aller à l’alerte suivante'],
    [`${mod}+1 / ${mod}+2`, 'Mode édition / mode spectacle'],
    [`${mod}+Maj+P`, 'Afficher / masquer les sorties'],
    ['↑ / ↓ dans un texte', 'Passer au surtitre précédent / suivant (même langue)'],
    ['Double-clic sur un numéro', 'Envoyer ce surtitre en direct'],
    ['Échap sur une sortie', 'Masquer les sorties (utile si une sortie recouvre l’écran de la régie)'],
  ];
  const osc = [
    ['/didascalia/go', 'Suivant'],
    ['/didascalia/back', 'Précédent'],
    ['/didascalia/goto 12', 'Aller au surtitre n° 12'],
    ['/didascalia/black', 'Noir (bascule) ; avec 1 ou 0 : noir / rétablir'],
    ['/didascalia/black/toggle', 'Noir (bascule), ignore le relâchement des boutons'],
    ['/didascalia/first', 'Revenir au début'],
    ['/didascalia/revoir', 'Marquer « à revoir » le surtitre en cours (pendant un filage)'],
    ['/didascalia/layout "Nom"', 'Mise en page (nom ou numéro ; 0 = automatique)'],
    ['/didascalia/fond "Nom"', 'Forcer un fond (nom ou numéro ; 0 = automatique)'],
    ['/didascalia/rec 1  /  /didascalia/rec 0', 'Démarrer / arrêter l’enregistrement des tops (REC)'],
    ['/didascalia/rec/toggle', 'REC en bascule, ignore le relâchement des boutons'],
  ];
  return (
    <Modal title="Raccourcis et commandes OSC" onClose={closeModal} wide>
      <h3>Clavier</h3>
      <table class="help-table">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <td>
                <kbd>{k}</kbd>
              </td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>OSC (UDP, port réglable dans Réglages › Pilotage)</h3>
      <table class="help-table">
        <tbody>
          {osc.map(([k, v]) => (
            <tr key={k}>
              <td>
                <code>{k}</code>
              </td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="hint">
        Le préfixe /didascalia est facultatif (/go fonctionne aussi ; l’ancien préfixe /surtitreur aussi). Les boutons qui envoient 1 à l’appui et 0 au relâchement (TouchOSC) ne
        déclenchent qu’une fois.
      </p>
      <h3>Envoyer de l’OSC (Réglages › Envoi OSC)</h3>
      <p class="hint">
        Vers Eos, QLab, Companion, Ableton (avec AbletonOSC)… Des destinations (adresse IP et port), des messages qui partent à un événement (surtitre affiché, noir,
        fin du noir, retour au début) et des messages attachés à un surtitre (panneau de droite de l’éditeur, repère ↗). Variables dans l’adresse et les
        arguments : {'{numero}'}, {'{suivant}'}, {'{texte}'}, {'{texte:de}'}, {'{personnage}'}, {'{noir}'}, {'{total}'}. Rien ne part tant que l’envoi n’est pas
        armé, sauf les tests. « Seulement au GO » : pas avec Précédent ni Aller au n°. L’UDP ne confirme pas la réception.
      </p>
      <h3>Couleurs des surtitres</h3>
      <p class="hint">
        Le plus précis gagne : mots en couleur, puis couleur de la cellule, puis du personnage, puis de la langue (en-tête de colonne), puis couleur générale
        (Réglages › Texte). Dans le texte, une couleur de mots s’écrit <code>&lt;c=Jaune&gt;mots&lt;/c&gt;</code> (nom de la palette) ou{' '}
        <code>&lt;c=#ffd166&gt;mots&lt;/c&gt;</code>. Ces balises n’apparaissent que dans la cellule où vous écrivez ; ailleurs, le tableau montre le
        texte mis en forme, dans ses couleurs de scène (une couleur trop sombre pour l’interface est soulignée).
      </p>
      <h3>Taille d’une cellule et lignes les plus longues</h3>
      <p class="hint">
        À titre d’exception, une cellule peut être plus grande ou plus petite : ligne de mise en forme (à côté de sa couleur) ou clic droit, en % de la taille de sa
        langue. La limite de caractères des alertes suit cette taille. Les 5 lignes les plus longues d’une langue sont dans le menu ▾ de sa colonne ; la ligne
        la plus large de chaque sortie, dans Réglages › Texte, avec la place qu’elle prend dans sa zone.
      </p>
      <h3>Désactivés et à revoir</h3>
      <p class="hint">
        Un surtitre désactivé garde son numéro : GO, Précédent et le suivant automatique passent par-dessus, le SRT l’ignore, le PDF régie le montre barré.
        Demandé par son numéro, il s’affiche quand même (la régie l’indique). « À revoir » ne change rien à l’écran : c’est un repère pour après le filage
        (bouton ⚑ de la barre d’outils).
      </p>
      <h3>Fichiers Glypheo (accueils, captations)</h3>
      <p class="hint">
        Fichier › Ouvrir…, Ouvrir un fichier Glypheo… ou le bouton Importer acceptent un fichier .glypheo : il devient un nouveau spectacle, à enregistrer
        en .dida. Avant d’ouvrir, une fenêtre montre les panneaux (cochez ceux à garder) et un rapport : ce qui est repris, adapté, perdu et à vérifier.
        Chaque piste devient une langue (les pistes vides sont laissées de côté), chaque panneau une sortie à la taille de l’écran enregistré dans le
        fichier (sinon 1920 × 1080), placé d’après ses alignements, avec la couleur de fond du panneau comme couleur de l’écran. La taille du texte est
        celle des surtitres multipliée par le zoom du panneau. Chaque groupe devient un repère. Un numéro Glypheo différent du nôtre (intermédiaires) est
        écrit dans la note du surtitre. Comparez avec Glypheo avant la première : l’emplacement du panneau et les transitions sont interprétés sans
        documentation officielle.
      </p>
      <h3>Couleur et taille du texte par sortie</h3>
      <p class="hint">
        Réglages › Sorties : « Couleur de l’écran » remplit toute une sortie autour du texte, quel que soit le fond du surtitre ; « Taille du texte »
        agrandit ou réduit le texte d’une seule sortie (écran plus petit, retour régie…). En NDI, préférez une taille vidéo (1920 × 1080…) : un
        avertissement le rappelle.
      </p>
      <h3>Toutes les sorties, leur état, la mire de réglage</h3>
      <p class="hint">
        En mode Spectacle, avec plusieurs sorties, « Toutes » les montre côte à côte ; un clic en agrandit une. Sous chaque sortie, son état réel :
        l’écran où elle s’affiche, « Fenêtre de test », « Écran non branché », et pour le NDI le nombre de récepteurs connectés. L’aperçu montre ce que
        Didascalia envoie, pas ce que le projecteur affiche. Réglages › Sorties › Mire affiche sur une sortie ou sur toutes un cadre au bord exact de
        l’image, un quadrillage carré et un cercle : une image rognée perd un côté du cadre, une image étirée déforme le cercle. Un GO, un NOIR ou le
        masquage des sorties arrête la mire.
      </p>
      <h3>Mises à jour</h3>
      <p class="hint">
        Didascalia regarde au démarrage puis toutes les 6 heures si une nouvelle version est publiée, sans rien télécharger. Un bandeau l’annonce en mode
        Édition ; Aide › Rechercher une mise à jour… (Mac : menu Didascalia) la retrouve. Le téléchargement et l’installation se font sur votre clic,
        sorties masquées, et chaque fichier est vérifié avec la signature de Didascalia avant d’être installé.
      </p>
    </Modal>
  );
}
