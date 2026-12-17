// Import : tableur déjà découpé (une colonne par langue) ou texte à découper automatiquement.
import { useMemo, useState } from 'preact/hooks';
import { state, commit, closeModal, setState, toast } from './store.js';
import { Modal, Field, Check, Select } from './ui.jsx';
import { SplitOptions } from './dialogs.jsx';
import { splitText } from '../../shared/split.js';
import { runsToMarkup, stripMarkup, stripColorTags, normalizeHex } from '../../shared/markup.js';
import { makeTitle, makeMarker, makeLanguage, addLanguage, guessLanguage, uid, MARKER_KINDS } from '../../shared/model.js';


// --- Lecture du HTML produit à partir d'un .docx -----------------------------

function nodeToRuns(node, italic, bold, out) {
  if (node.nodeType === 3) {
    out.push({ text: node.textContent.replace(/\s+/g, ' '), italic, bold });
    return;
  }
  if (node.nodeType !== 1) return;
  const tag = node.tagName.toLowerCase();
  if (tag === 'br') {
    out.push({ text: '\n' });
    return;
  }
  const i = italic || tag === 'em' || tag === 'i';
  const b = bold || tag === 'strong' || tag === 'b';
  node.childNodes.forEach((ch) => nodeToRuns(ch, i, b, out));
  if (tag === 'p' || tag === 'li' || /^h\d$/.test(tag)) out.push({ text: '\n' });
}

function elementToMarkup(el) {
  const runs = [];
  nodeToRuns(el, false, false, runs);
  return runsToMarkup(runs)
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function parseDocxHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const tables = [...doc.querySelectorAll('table')].map((t) =>
    [...t.querySelectorAll('tr')].map((tr) => [...tr.children].map((td) => elementToMarkup(td))),
  );
  for (const t of doc.querySelectorAll('table')) t.remove();
  const paras = [...doc.body.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6')].map((p) => elementToMarkup(p));
  return { tables: tables.filter((t) => t.length), text: paras.join('\n') };
}

// --- Correspondance des colonnes --------------------------------------------

const RE_NUM = /^(n°|no\.?|num(éro|ero)?|#|nr\.?|nummer|numero)$/i;
const RE_CHAR = /^(personnages?|rôles?|roles?|characters?|figur(en)?|personaggi?o?)$/i;
const RE_NOTE = /^(notes?|commentaires?|remarques?|anmerkungen?|bemerkung)$/i;
const RE_MARKER = /^(repères?|reperes?|markers?)$/i;

function looksLikeHeader(row, project) {
  return row.some((c) => {
    const h = stripMarkup(c).trim();
    return (
      RE_NUM.test(h) ||
      RE_CHAR.test(h) ||
      RE_NOTE.test(h) ||
      RE_MARKER.test(h) ||
      guessLanguage(h) ||
      project.languages.some((l) => l.name.toLowerCase() === h.toLowerCase())
    );
  });
}

function autoMap(rows, hasHeader, project) {
  const cols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const head = hasHeader ? rows[0].map((c) => stripMarkup(c)) : [];
  const data = hasHeader ? rows.slice(1) : rows;
  const used = new Set();
  const order = [project.referenceLanguage, ...project.languages.map((l) => l.id).filter((id) => id !== project.referenceLanguage)];
  const numeric = (c) => {
    const vals = data.map((r) => String(r[c] ?? '').trim()).filter(Boolean);
    return vals.length > 0 && vals.every((v) => /^\d+([.,]\d+)?$/.test(v));
  };
  let newCount = 0;
  const map = [];
  for (let c = 0; c < cols; c++) {
    const h = String(head[c] ?? '').trim();
    let m = 'ignore';
    if (hasHeader && RE_NUM.test(h)) m = 'num';
    else if (hasHeader && RE_CHAR.test(h)) m = 'char';
    else if (hasHeader && RE_NOTE.test(h)) m = 'note';
    else if (hasHeader && RE_MARKER.test(h)) m = 'marker';
    else if (numeric(c)) m = 'num';
    else {
      const byName = project.languages.find((l) => !used.has(l.id) && h && l.name.toLowerCase() === h.toLowerCase());
      const g = h ? guessLanguage(h) : null;
      const byCode = g && project.languages.find((l) => !used.has(l.id) && (l.id === g.code || l.id.startsWith(`${g.code}-`) || l.name === g.name));
      if (byName || byCode) m = `lang:${(byName || byCode).id}`;
      else if (g) m = `new:${g.name}`;
      else if (h) m = `new:${h}`;
      else {
        const next = order.find((id) => !used.has(id));
        m = next ? `lang:${next}` : `new:Langue ${project.languages.length + ++newCount}`;
      }
      if (m.startsWith('lang:')) used.add(m.slice(5));
    }
    map.push(m);
  }
  return map;
}

function markerFromText(text) {
  const t = text.trim();
  for (const k of MARKER_KINDS) {
    const re = new RegExp(`^${k.label}\\s*:\\s*(.*)$`, 'i');
    const m = t.match(re);
    if (m) return makeMarker(k.id, m[1].trim());
  }
  return makeMarker('scene', t);
}

/** Une couleur importée qui existe dans la palette du spectacle reprend son nom (« Jaune » plutôt que #ffe14d). */
function paletteNamer(project) {
  const byHex = new Map();
  for (const c of project.palette || []) {
    const h = normalizeHex(c.color);
    if (h && !byHex.has(h)) byHex.set(h, c.name);
  }
  return (hex) => byHex.get(normalizeHex(hex)) || hex;
}

/** Construit les surtitres à partir des lignes du tableau et de la correspondance des colonnes. */
function buildFromTable(rows, map, project, emptyRows, colors = null, struck = null) {
  const nameOf = paletteNamer(project);
  const newLangs = new Map(); // clé "new:Nom" -> langue
  for (const m of map) {
    if (m.startsWith('new:') && !newLangs.has(m)) {
      const name = m.slice(4);
      const g = guessLanguage(name);
      newLangs.set(m, makeLanguage(g ? g.name : name, g ? g.code : null));
    }
  }
  const langOf = (m) => (m.startsWith('lang:') ? m.slice(5) : newLangs.get(m).id);
  const chars = new Map(project.characters.map((c) => [c.name.toLowerCase(), c]));
  const newChars = [];
  const charId = (name) => {
    const key = name.trim().toLowerCase();
    if (!key) return null;
    if (!chars.has(key)) {
      const c = { id: uid('c'), name: name.trim(), color: '' };
      chars.set(key, c);
      newChars.push(c);
    }
    return chars.get(key).id;
  };
  const cues = [];
  rows.forEach((row, ri) => {
    const texts = {};
    const cellColors = {};
    let ch = '';
    let note = '';
    let marker = '';
    let filled = 0;
    let barred = 0;
    map.forEach((m, c) => {
      const v = String(row[c] ?? '');
      if (m.startsWith('lang:') || m.startsWith('new:')) {
        const lang = langOf(m);
        texts[lang] = v.replace(/\s+$/, '').replace(/<c=(#[0-9a-f]{6})>/gi, (_, h) => `<c=${nameOf(h)}>`);
        const cc = colors && colors[ri] && colors[ri][c];
        if (cc) cellColors[lang] = nameOf(cc);
        if (v.trim()) {
          filled++;
          if (struck && struck[ri] && struck[ri][c]) barred++;
        }
      }
      else if (m === 'char') ch = stripMarkup(v).trim();
      else if (m === 'note') note = stripMarkup(v).trim();
      else if (m === 'marker') marker = stripMarkup(v).trim();
    });
    const hasText = Object.values(texts).some((t) => t.trim());
    if (!hasText && marker) cues.push(markerFromText(marker));
    else if (!hasText && !ch && !note) {
      if (emptyRows === 'blank') cues.push(makeTitle({}));
    } else {
      if (marker) cues.push(markerFromText(marker));
      // Ligne barrée dans toutes ses langues : surtitre désactivé (c'est ainsi que l'export les marque).
      cues.push({ ...makeTitle(texts), character: ch ? charId(ch) : null, note, colors: cellColors, cut: filled > 0 && barred === filled });
    }
  });
  return { cues, newLangs: [...newLangs.values()], newChars };
}

function applyImport({ cues, newLangs, newChars }, mode) {
  let p = state.project;
  for (const l of newLangs) p = addLanguage(p, l);
  if (newChars.length) p = { ...p, characters: [...p.characters, ...newChars] };
  const empty = p.cues.length === 1 && p.cues[0].type === 'title' && !Object.values(p.cues[0].texts).some((t) => t.trim());
  let list;
  if (mode === 'replace' || empty) list = cues;
  else if (mode === 'append') list = [...p.cues, ...cues];
  else {
    const i = state.focus ? p.cues.findIndex((c) => c.id === state.focus) : p.cues.length - 1;
    list = [...p.cues.slice(0, i + 1), ...cues, ...p.cues.slice(i + 1)];
  }
  if (!list.length) list = [makeTitle({})];
  commit({ ...p, cues: list });
  setState({ selection: new Set(), focus: cues[0] ? cues[0].id : null, focusRequest: cues[0] ? { id: cues[0].id, lang: null } : null });
  const n = cues.filter((c) => c.type === 'title').length;
  toast(`${n} surtitre${n > 1 ? 's' : ''} importé${n > 1 ? 's' : ''}${newLangs.length ? `, ${newLangs.length} langue(s) ajoutée(s)` : ''}.`, 'ok', 6000);
}

// --- Fenêtre d'import -------------------------------------------------------

export function ImportModal({ s, data }) {
  const p = s.project;
  const docx = useMemo(() => (data.kind === 'html' ? parseDocxHtml(data.html) : null), [data]);
  const sources = useMemo(() => {
    if (data.kind === 'table') return data.sheets.map((sh, i) => ({ value: `sheet:${i}`, label: `Feuille « ${sh.name} » (${sh.rows.length} lignes)` }));
    if (data.kind === 'html') {
      const out = docx.tables.map((t, i) => ({ value: `table:${i}`, label: `Tableau ${i + 1} du document (${t.length} lignes)` }));
      out.push({ value: 'text', label: 'Texte du document (découpage automatique)' });
      return out;
    }
    return [{ value: 'text', label: 'Texte (découpage automatique)' }];
  }, [data, docx]);
  const [source, setSource] = useState(sources[0].value);
  const isTable = source !== 'text';
  const colors = source.startsWith('sheet:') ? data.sheets[Number(source.slice(6))].colors || null : null;
  const struck = source.startsWith('sheet:') ? data.sheets[Number(source.slice(6))].struck || null : null;
  const rows = useMemo(() => {
    if (source.startsWith('sheet:')) return data.sheets[Number(source.slice(6))].rows;
    if (source.startsWith('table:')) return docx.tables[Number(source.slice(6))];
    return [];
  }, [source]);
  const text = data.kind === 'html' ? docx.text : data.text || '';
  const empty = state.project.cues.length === 1 && !Object.values(state.project.cues[0].texts || {}).some((t) => t.trim());
  const [mode, setMode] = useState(empty ? 'replace' : 'append');

  return (
    <Modal title={`Importer « ${data.fileName} »`} onClose={closeModal} wide className="import-modal">
      <div class="import-top">
        <Field label="Source">
          <Select value={source} onChange={setSource} options={sources} />
        </Field>
        <Field label="Où placer les surtitres">
          <Select
            value={mode}
            onChange={setMode}
            options={[
              { value: 'replace', label: 'Remplacer tout le contenu actuel' },
              { value: 'append', label: 'Ajouter à la fin' },
              { value: 'after', label: 'Insérer après la ligne sélectionnée' },
            ]}
          />
        </Field>
      </div>
      {isTable ? <TableImport key={source} rows={rows} colors={colors} struck={struck} project={p} mode={mode} /> : <TextImport text={text} project={p} mode={mode} />}
    </Modal>
  );
}

function mapOptions(project, current) {
  const opts = [
    { value: 'ignore', label: 'Ignorer' },
    { value: 'num', label: 'Numéro (ignoré, recalculé)' },
    { value: 'char', label: 'Personnage' },
    { value: 'note', label: 'Note' },
    { value: 'marker', label: 'Repère (acte, scène…)' },
    ...project.languages.map((l) => ({ value: `lang:${l.id}`, label: `Langue : ${l.name}` })),
  ];
  if (current && current.startsWith('new:')) opts.push({ value: current, label: `Nouvelle langue : ${current.slice(4)}` });
  opts.push({ value: '__new', label: 'Nouvelle langue…' });
  return opts;
}

function TableImport({ rows, colors, struck, project, mode }) {
  const [hasHeader, setHasHeader] = useState(() => rows.length > 1 && looksLikeHeader(rows[0], project));
  const [map, setMap] = useState(() => autoMap(rows, hasHeader, project));
  const [emptyRows, setEmptyRows] = useState('skip');
  const [keepColors, setKeepColors] = useState(true);
  const [keepCut, setKeepCut] = useState(true);
  const data = hasHeader ? rows.slice(1) : rows;
  const dataColors = colors ? (hasHeader ? colors.slice(1) : colors) : null;
  const dataStruck = struck ? (hasHeader ? struck.slice(1) : struck) : null;
  // Couleurs trouvées dans le tableau : cellules en couleur ou passages en couleur (balises <c=…>).
  const colorCells = data.reduce((n, r, ri) => n + r.filter((v, c) => /<c=/i.test(v) || (dataColors && dataColors[ri] && dataColors[ri][c])).length, 0);
  const struckRows = dataStruck ? dataStruck.filter((r) => r.some(Boolean)).length : 0;
  const rowsIn = keepColors ? data : data.map((r) => r.map((v) => stripColorTags(v)));
  const built = useMemo(
    () => buildFromTable(rowsIn, map, project, emptyRows, keepColors ? dataColors : null, keepCut ? dataStruck : null),
    [rowsIn, map, emptyRows, keepColors, keepCut],
  );
  const cols = map.length;
  const langCols = map.filter((m) => m.startsWith('lang:') || m.startsWith('new:')).length;
  const dupLang = new Set(map.filter((m) => m.startsWith('lang:'))).size !== map.filter((m) => m.startsWith('lang:')).length;
  const blankCount = data.filter((r) => r.every((c) => !String(c).trim())).length;

  const [naming, setNaming] = useState(null); // { c, name } : saisie du nom d'une nouvelle langue
  const changeMap = (c, v) => {
    if (v === '__new') {
      setNaming({ c, name: stripMarkup((hasHeader && rows[0][c]) || '') });
      return;
    }
    const next = map.slice();
    next[c] = v;
    setMap(next);
  };
  const confirmNaming = () => {
    if (naming && naming.name.trim()) changeMap(naming.c, `new:${naming.name.trim()}`);
    setNaming(null);
  };

  return (
    <>
      <div class="import-opts">
        <Check
          checked={hasHeader}
          onChange={(v) => {
            setHasHeader(v);
            setMap(autoMap(rows, v, project));
          }}
        >
          La première ligne contient les titres des colonnes
        </Check>
        {colorCells > 0 && (
          <Check checked={keepColors} onChange={setKeepColors}>
            Reprendre les couleurs du texte ({colorCells} cellule{colorCells > 1 ? 's' : ''}) — décochez si ce sont des annotations (à vérifier…)
          </Check>
        )}
        {struckRows > 0 && (
          <Check checked={keepCut} onChange={setKeepCut}>
            Lignes barrées : surtitres désactivés ({struckRows})
          </Check>
        )}
        {blankCount > 0 && (
          <Field label={`Lignes vides (${blankCount})`}>
            <Select
              value={emptyRows}
              onChange={setEmptyRows}
              options={[
                { value: 'skip', label: 'Les ignorer' },
                { value: 'blank', label: 'Créer un surtitre vide (écran noir)' },
              ]}
            />
          </Field>
        )}
      </div>
      <div class="import-table-wrap">
        <table class="import-table">
          <thead>
            <tr>
              {Array.from({ length: cols }, (_, c) => (
                <th key={c}>
                  <div class="col-head">{hasHeader ? stripMarkup(rows[0][c]) || `Colonne ${c + 1}` : `Colonne ${c + 1}`}</div>
                  {naming && naming.c === c ? (
                    <span class="inline-name">
                      <input
                        autoFocus
                        placeholder="Nom de la langue"
                        value={naming.name}
                        onInput={(e) => setNaming({ ...naming, name: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') confirmNaming();
                          if (e.key === 'Escape') {
                            e.stopPropagation();
                            setNaming(null);
                          }
                        }}
                      />
                      <button class="btn small" onClick={confirmNaming}>
                        OK
                      </button>
                    </span>
                  ) : (
                    <Select value={map[c]} onChange={(v) => changeMap(c, v)} options={mapOptions(project, map[c])} />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.slice(0, 40).map((r, i) => (
              <tr key={i}>
                {Array.from({ length: cols }, (_, c) => (
                  <td key={c} class={map[c] === 'ignore' || map[c] === 'num' ? 'dim' : ''}>
                    <pre>{r[c]}</pre>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div class="import-foot">
        <span>
          {data.length} lignes lues → <b>{built.cues.filter((c) => c.type === 'title').length} surtitres</b>
          {built.cues.some((c) => c.type === 'marker') && `, ${built.cues.filter((c) => c.type === 'marker').length} repères`}
          {built.newLangs.length > 0 && `, ${built.newLangs.length} nouvelle(s) langue(s)`}
          {built.newChars.length > 0 && `, ${built.newChars.length} personnage(s)`}
        </span>
        {!langCols && <span class="error-text">Choisissez au moins une colonne de texte (langue).</span>}
        {dupLang && <span class="error-text">Deux colonnes vont dans la même langue.</span>}
        <span class="spacer" />
        <button class="btn" onClick={closeModal}>
          Annuler
        </button>
        <button
          class="btn primary"
          disabled={!langCols || dupLang}
          onClick={() => {
            applyImport(built, mode);
            closeModal();
          }}
        >
          Importer
        </button>
      </div>
    </>
  );
}

function TextImport({ text, project, mode }) {
  const [o, setO] = useState({ ...project.split });
  const [target, setTarget] = useState(`lang:${project.referenceLanguage}`);
  const [newName, setNewName] = useState('');
  const res = useMemo(() => splitText(text, o), [text, o]);
  const titles = res.items.filter((x) => x.type === 'title');
  const build = () => {
    let newLangs = [];
    let langId = target.slice(5);
    if (target === '__new') {
      const name = newName.trim() || 'Nouvelle langue';
      const g = guessLanguage(name);
      const l = makeLanguage(g ? g.name : name, g ? g.code : null);
      newLangs = [l];
      langId = l.id;
    }
    const chars = new Map(project.characters.map((c) => [c.name.toLowerCase(), c]));
    const newChars = [];
    for (const name of res.characters) {
      if (!chars.has(name.toLowerCase())) {
        const c = { id: uid('c'), name, color: '' };
        chars.set(name.toLowerCase(), c);
        newChars.push(c);
      }
    }
    const cues = res.items.map((x) =>
      x.type === 'marker'
        ? makeMarker(x.kind, x.label)
        : { ...makeTitle({ [langId]: x.text }), character: x.character ? chars.get(x.character.toLowerCase()).id : null, note: x.note || '' },
    );
    return { cues, newLangs, newChars };
  };
  return (
    <>
      <SplitOptions
        o={o}
        setO={setO}
        extra={
          <>
            <Field label="Langue du texte">
              <Select
                value={target}
                onChange={setTarget}
                options={[...project.languages.map((l) => ({ value: `lang:${l.id}`, label: l.name })), { value: '__new', label: 'Nouvelle langue…' }]}
              />
              {target === '__new' && <input placeholder="Nom de la langue" value={newName} onInput={(e) => setNewName(e.target.value)} />}
            </Field>
            <div class="check-col">
              <Check checked={o.lineIsParagraph} onChange={(v) => setO({ ...o, lineIsParagraph: v })}>
                Chaque retour à la ligne commence un nouveau surtitre
              </Check>
              <Check checked={o.detectCharacters} onChange={(v) => setO({ ...o, detectCharacters: v })}>
                Détecter les personnages (NOM en majuscules en début de réplique)
              </Check>
              <Check checked={o.directionsAsMarkers} onChange={(v) => setO({ ...o, directionsAsMarkers: v })}>
                Didascalies (entre parenthèses ou en italique) → repères non diffusés
              </Check>
            </div>
          </>
        }
      />
      <div class="split-preview">
        {res.items.slice(0, 300).map((x, i) =>
          x.type === 'marker' ? (
            <div class="sp-marker" key={i}>
              § {x.label}
            </div>
          ) : (
            <div class="sp-item" key={i}>
              <span class="sp-num">{res.items.slice(0, i + 1).filter((y) => y.type === 'title').length}</span>
              {x.character && <span class="sp-char">{x.character}</span>}
              <pre>{x.text}</pre>
            </div>
          ),
        )}
        {res.items.length > 300 && <div class="hint">… et {res.items.length - 300} de plus.</div>}
      </div>
      <div class="import-foot">
        <span>
          <b>{titles.length} surtitres</b>
          {res.characters.length > 0 && `, ${res.characters.length} personnage(s) détecté(s)`}
          {res.items.length > titles.length && `, ${res.items.length - titles.length} repère(s)`}
        </span>
        <span class="spacer" />
        <button class="btn" onClick={closeModal}>
          Annuler
        </button>
        <button
          class="btn primary"
          disabled={!titles.length}
          onClick={() => {
            const b = build();
            if (!b) return;
            applyImport(b, mode);
            closeModal();
          }}
        >
          Importer
        </button>
      </div>
    </>
  );
}

export async function startImport() {
  const data = await window.api.invoke('import:pick');
  if (!data) return;
  if (data.error) {
    toast(`Import impossible : ${data.error}`, 'error', 8000);
    return;
  }
  if (data.glypheo) {
    setState({ modal: { type: 'glypheo', data: data.glypheo } });
    return;
  }
  if (data.kind === 'table' && !data.sheets.length) {
    toast('Ce fichier ne contient aucune donnée.', 'warn');
    return;
  }
  setState({ modal: { type: 'import', data } });
}
