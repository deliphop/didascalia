// Réglages du spectacle : langues, personnages, texte, fonds, sorties, mises en page, pilotage, découpage.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { state, update, closeModal, setState, toast, openModal } from './store.js';
import { Modal, Field, NumberInput, ColorInput, Select, Check, Preview, TextInput, ColorPick, Popover, Swatch } from './ui.jsx';
import { cleanColorName, normalizeHex, renameColorTag, colorTagValues } from '../../shared/markup.js';
import { SplitOptions } from './dialogs.jsx';
import { fontStatus } from './fonts.js';
import { widestPerOutput, loadMeasureFonts } from './measure.js';
import { OscOutTab } from './oscui.jsx';
import { focusCell } from './actions.js';
import {
  BG_MODES,
  CONTROL_ACTIONS,
  addLanguage,
  removeLanguage,
  addOutput,
  removeOutput,
  makeLanguage,
  stackedBlocks,
  sideBySideBlocks,
  rescaleOutput,
  ndiSizeIssue,
  uid,
  findById,
  guessLanguage,
} from '../../shared/model.js';

const TABS = [
  ['project', 'Spectacle'],
  ['text', 'Texte'],
  ['backgrounds', 'Fonds'],
  ['outputs', 'Sorties'],
  ['layouts', 'Mises en page'],
  ['control', 'Pilotage'],
  ['oscout', 'Envoi OSC'],
  ['split', 'Découpage'],
];

const set = (fn, key) => update(fn, key ? { coalesce: key } : undefined);
const setStyle = (k, v) => set((p) => ({ ...p, style: { ...p.style, [k]: v } }), `style:${k}`);
const setControl = (patch) => set((p) => ({ ...p, control: { ...p.control, ...patch } }));

export function SettingsModal({ s, tab }) {
  const current = tab || 'project';
  return (
    <Modal title="Réglages du spectacle" onClose={closeModal} wide className="settings-modal">
      <div class="settings">
        <nav class="settings-nav">
          {TABS.map(([id, label]) => (
            <button key={id} class={id === current ? 'on' : ''} onClick={() => setState({ modal: { type: 'settings', tab: id } })}>
              {label}
            </button>
          ))}
        </nav>
        <div class="settings-body">
          {current === 'project' && <ProjectTab s={s} />}
          {current === 'text' && <TextTab s={s} />}
          {current === 'backgrounds' && <BackgroundsTab s={s} />}
          {current === 'outputs' && <OutputsTab s={s} />}
          {current === 'layouts' && <LayoutsTab s={s} />}
          {current === 'control' && <ControlTab s={s} />}
          {current === 'oscout' && <OscOutTab s={s} />}
          {current === 'split' && <SplitTab s={s} />}
        </div>
      </div>
    </Modal>
  );
}

/** Surtitre d'exemple pour les aperçus : la sélection si elle contient du texte, sinon un texte type. */
function sampleCue(s) {
  const p = s.project;
  const sel = s.focus && p.cues.find((c) => c.id === s.focus && c.type === 'title');
  if (sel && Object.values(sel.texts).some((t) => t.trim())) return { ...sel, layout: null, bg: null };
  const samples = {
    fr: 'Voici un surtitre d’exemple\nsur deux lignes.',
    de: 'Dies ist ein Beispiel-Übertitel\nauf zwei Zeilen.',
    it: 'Ecco un sopratitolo di esempio\nsu due righe.',
    en: 'This is a sample surtitle\non two lines.',
  };
  const texts = {};
  for (const l of p.languages) texts[l.id] = samples[l.id.slice(0, 2)] || `Exemple de texte (${l.name})\nsur deux lignes.`;
  return { id: 'sample', texts, character: null, layout: null, bg: null };
}

// --- Spectacle : titre, langues, personnages --------------------------------

function ProjectTab({ s }) {
  const p = s.project;
  const [newLang, setNewLang] = useState('');
  const addLang = () => {
    const name = newLang.trim();
    if (!name) return;
    const g = guessLanguage(name);
    set((pr) => addLanguage(pr, makeLanguage(g ? g.name : name, g ? g.code : null)));
    setNewLang('');
  };
  const setLang = (id, patch, key) => set((pr) => ({ ...pr, languages: pr.languages.map((l) => (l.id === id ? { ...l, ...patch } : l)) }), key);
  const moveLang = (i, dir) =>
    set((pr) => {
      const list = pr.languages.slice();
      const j = i + dir;
      if (j < 0 || j >= list.length) return pr;
      [list[i], list[j]] = [list[j], list[i]];
      return { ...pr, languages: list };
    });
  const setChar = (id, patch, key) => set((pr) => ({ ...pr, characters: pr.characters.map((c) => (c.id === id ? { ...c, ...patch } : c)) }), key);
  const usage = useMemo(() => {
    const m = new Map();
    for (const c of p.cues) if (c.character) m.set(c.character, (m.get(c.character) || 0) + 1);
    return m;
  }, [p.cues]);
  return (
    <div class="tab">
      <Field label="Titre du spectacle">
        <TextInput value={p.title} onChange={(v) => set((pr) => ({ ...pr, title: v }), 'title')} width={360} />
      </Field>

      <h3>Langues</h3>
      <p class="hint">La langue de référence (★) sert pour la liste de la régie, les exports texte et le retour OSC.</p>
      <table class="set-table">
        <thead>
          <tr>
            <th>Réf.</th>
            <th>Nom</th>
            <th>Couleur du texte</th>
            <th>Taille</th>
            <th>Italique</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {p.languages.map((l, i) => (
            <tr key={l.id}>
              <td>
                <input type="radio" name="reflang" checked={p.referenceLanguage === l.id} onChange={() => set((pr) => ({ ...pr, referenceLanguage: l.id }))} />
              </td>
              <td>
                <TextInput value={l.name} onChange={(v) => setLang(l.id, { name: v }, `lang-name:${l.id}`)} width={160} />
              </td>
              <td>
                <ColorPick value={l.color} palette={p.palette || []} noneLabel="Couleur générale" noneHex={p.style.color} onChange={(v) => setLang(l.id, { color: v || '' })} />
              </td>
              <td>
                <NumberInput value={Math.round(l.sizeScale * 100)} min={30} max={300} step={5} suffix="%" width={56} onChange={(v) => setLang(l.id, { sizeScale: v / 100 })} />
              </td>
              <td>
                <input type="checkbox" checked={l.italic} onChange={(e) => setLang(l.id, { italic: e.target.checked })} />
              </td>
              <td class="row-actions">
                <button class="icon-btn" disabled={i === 0} onClick={() => moveLang(i, -1)} title="Monter">
                  ↑
                </button>
                <button class="icon-btn" disabled={i === p.languages.length - 1} onClick={() => moveLang(i, 1)} title="Descendre">
                  ↓
                </button>
                <button
                  class="icon-btn danger"
                  disabled={p.languages.length <= 1}
                  title="Supprimer la langue et ses textes"
                  onClick={() => {
                    const n = p.cues.filter((c) => c.type === 'title' && (c.texts[l.id] || '').trim()).length;
                    if (n && !window.confirm(`Supprimer la langue « ${l.name} » et ses ${n} textes ? (Annulable avec Annuler)`)) return;
                    set((pr) => removeLanguage(pr, l.id));
                  }}
                >
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div class="add-row">
        <input placeholder="Nouvelle langue (ex. Deutsch)" value={newLang} onInput={(e) => setNewLang(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addLang()} />
        <button class="btn" onClick={addLang}>
          Ajouter la langue
        </button>
      </div>

      <h3>Personnages</h3>
      <p class="hint">
        Couleur d’un personnage : elle s’applique à ses surtitres dans toutes les langues et passe devant la couleur de la langue. Une couleur de cellule ou
        des mots en couleur passent devant elle.
      </p>
      <table class="set-table">
        <tbody>
          {p.characters.map((c) => (
            <tr key={c.id}>
              <td>
                <TextInput value={c.name} onChange={(v) => setChar(c.id, { name: v }, `char-name:${c.id}`)} width={200} />
              </td>
              <td>
                <ColorPick value={c.color} palette={p.palette || []} noneLabel="Couleur de la langue" onChange={(v) => setChar(c.id, { color: v || '' })} />
              </td>
              <td class="dim">{usage.get(c.id) || 0} surtitres</td>
              <td class="row-actions">
                <button
                  class="icon-btn danger"
                  title="Supprimer"
                  onClick={() =>
                    set((pr) => ({
                      ...pr,
                      characters: pr.characters.filter((x) => x.id !== c.id),
                      cues: pr.cues.map((q) => (q.character === c.id ? { ...q, character: null } : q)),
                    }))
                  }
                >
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div class="add-row">
        <button
          class="btn"
          onClick={() => set((pr) => ({ ...pr, characters: [...pr.characters, { id: uid('c'), name: `Personnage ${pr.characters.length + 1}`, color: '' }] }))}
        >
          Ajouter un personnage
        </button>
      </div>
    </div>
  );
}

// --- Texte ------------------------------------------------------------------

const FONTS = ['Helvetica Neue', 'Helvetica', 'Arial', 'Arial Narrow', 'Avenir Next', 'Futura', 'Gill Sans', 'Verdana', 'Tahoma', 'Segoe UI', 'Calibri', 'Georgia', 'Times New Roman', 'Garamond'];

function TextTab({ s }) {
  const p = s.project;
  const st = p.style;
  const sample = sampleCue(s);
  return (
    <div class="tab tab-with-preview">
      <div class="tab-preview">
        <Preview config={p} state={{ cue: sample, blackout: false }} outputId={p.outputs[0].id} />
      </div>
      <div class="form-grid">
        <Field label="Police">
          <input list="fonts" value={st.fontFamily} onInput={(e) => setStyle('fontFamily', e.target.value)} style={{ width: '260px' }} />
          <datalist id="fonts">
            {[...new Set([...(p.fonts || []).map((f) => f.family), ...FONTS])].map((f) => (
              <option value={f} key={f} />
            ))}
          </datalist>
          <FontBadge p={p} />
        </Field>
        <Field label="Taille" hint="En pixels de la sortie">
          <NumberInput value={st.fontSize} min={8} max={400} onChange={(v) => setStyle('fontSize', v)} suffix="px" />
        </Field>
        <Field label="Graisse">
          <Select
            value={String(st.fontWeight)}
            onChange={(v) => setStyle('fontWeight', Number(v))}
            options={[300, 400, 500, 600, 700, 800].map((w) => ({ value: String(w), label: { 300: 'Fin', 400: 'Normal', 500: 'Medium', 600: 'Demi-gras', 700: 'Gras', 800: 'Extra-gras' }[w] }))}
          />
        </Field>
        <Field label="Interligne">
          <NumberInput value={st.lineHeight} min={0.8} max={3} step={0.05} onChange={(v) => setStyle('lineHeight', v)} />
        </Field>
        <Field label="Espacement des lettres">
          <NumberInput value={st.letterSpacing} min={-5} max={20} step={0.5} onChange={(v) => setStyle('letterSpacing', v)} suffix="px" />
        </Field>
        <Field label="Couleur du texte">
          <ColorInput value={st.color} onChange={(v) => setStyle('color', v)} />
        </Field>
        <Field label="Contour">
          <NumberInput value={st.outlineWidth} min={0} max={20} step={0.5} onChange={(v) => setStyle('outlineWidth', v)} suffix="px" width={56} />
          <ColorInput value={st.outlineColor} onChange={(v) => setStyle('outlineColor', v)} />
        </Field>
        <Field label="Ombre (flou)">
          <NumberInput value={st.shadowBlur} min={0} max={60} onChange={(v) => setStyle('shadowBlur', v)} suffix="px" width={56} />
          <ColorInput value={st.shadowColor} onChange={(v) => setStyle('shadowColor', v)} />
        </Field>
        <Field label="Transition par défaut" hint="Un surtitre peut avoir la sienne (ligne de mise en forme de l’éditeur)">
          <Select
            value={st.transition}
            onChange={(v) => setStyle('transition', v)}
            options={[
              { value: 'cut', label: 'Cut (sans fondu)' },
              { value: 'fade', label: 'Fondu enchaîné' },
              { value: 'dip', label: 'Fondu par le noir' },
            ]}
          />
          {st.transition !== 'cut' && (
            <NumberInput value={st.fadeMs / 1000} min={0.05} max={20} step={0.1} onChange={(v) => setStyle('fadeMs', Math.round(v * 1000))} suffix="s" width={56} />
          )}
        </Field>
        <Field label="Fondu de la touche NOIR" hint="0 = coupe franche. S’applique aussi au retour (rétablir).">
          <NumberInput value={(st.blackFadeMs || 0) / 1000} min={0} max={20} step={0.1} onChange={(v) => setStyle('blackFadeMs', Math.round(v * 1000))} suffix="s" width={56} />
        </Field>
      </div>
      <p class="hint">
        Couleur, taille et italique d’une langue : sur l’en-tête de sa colonne dans l’éditeur (ou onglet Spectacle). Ordre de priorité des couleurs : mots en couleur,
        puis cellule, puis personnage, puis langue, puis la couleur du texte ci-dessus.
      </p>
      <WidestSection s={s} />
      <PaletteSection s={s} />
      <FontsSection s={s} />
    </div>
  );
}

/** Ligne la plus large de chaque sortie : pour régler la taille du texte sur le vrai écran. */
function WidestSection({ s }) {
  const p = s.project;
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => loadMeasureFonts(p.style).then(() => live && setRows(widestPerOutput(p))), 30);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [p.cues, p.style, p.languages, p.layouts, p.outputs]);
  const cut = (t) => (t.length > 60 ? `${t.slice(0, 58)}…` : t);
  return (
    <>
      <h3>Ligne la plus large</h3>
      <p class="hint">
        Pour régler la taille : sortie par sortie, la ligne qui prend le plus de place dans sa zone (langues de la sortie, taille des langues et des cellules
        comprises). Au-delà de 100 %, elle passe à la ligne à l’écran. « Envoyer en direct » l’affiche sur les sorties pour vérifier le cadrage.
      </p>
      {!rows ? (
        <p class="hint">Mesure…</p>
      ) : (
        <table class="set-table widest">
          <tbody>
            {rows.map(({ output, best, over }) => (
              <tr key={output.id}>
                <td class="w180">{output.name}</td>
                <td>
                  {best ? (
                    <>
                      <span class={`wd-ratio ${best.ratio > 1 ? 'over' : 'ok'}`}>{Math.round(best.ratio * 100)} %</span> n° {best.number}, {best.langName} : « {cut(best.text)} »
                      {over > 0 && (
                        <div class="wd-over">
                          ⚠ {over} surtitre{over > 1 ? 's ont' : ' a'} une ligne trop large pour sa zone : {over > 1 ? 'elles passeront' : 'elle passera'} à la ligne à l’écran.
                        </div>
                      )}
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td class="row-actions">
                  {best && (
                    <>
                      <button
                        class="btn small"
                        onClick={() => {
                          closeModal();
                          focusCell(best.cueId, best.langId, 'end');
                        }}
                      >
                        Aller
                      </button>
                      <button class="btn small" onClick={() => window.api.invoke('show:cmd', 'gotoId', best.cueId)}>
                        Envoyer en direct
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

// --- Palette du spectacle ----------------------------------------------------

/** Nombre de cellules et de passages de mots qui utilisent une couleur de la palette. */
function paletteUsage(p, name) {
  const key = name.trim().toLowerCase();
  let cells = 0;
  let words = 0;
  let others = 0;
  for (const c of p.cues) {
    if (c.type !== 'title') continue;
    for (const v of Object.values(c.colors || {})) if (String(v).trim().toLowerCase() === key) cells++;
    for (const t of Object.values(c.texts)) for (const v of colorTagValues(t)) if (v.toLowerCase() === key) words++;
  }
  for (const x of [...p.languages, ...p.characters]) if (String(x.color || '').trim().toLowerCase() === key) others++;
  return { cells, words, others, total: cells + words + others };
}

/** Remplace une valeur de couleur partout (mots, cellules, langues, personnages). */
function replaceColorEverywhere(p, oldName, value) {
  const key = oldName.trim().toLowerCase();
  const same = (v) => String(v || '').trim().toLowerCase() === key;
  return {
    ...p,
    languages: p.languages.map((l) => (same(l.color) ? { ...l, color: value } : l)),
    characters: p.characters.map((c) => (same(c.color) ? { ...c, color: value } : c)),
    cues: p.cues.map((c) => {
      if (c.type !== 'title') return c;
      let changed = false;
      const texts = {};
      for (const [k, t] of Object.entries(c.texts)) {
        const n = renameColorTag(t, oldName, value);
        if (n !== t) changed = true;
        texts[k] = n;
      }
      const colors = {};
      for (const [k, v] of Object.entries(c.colors || {})) {
        if (same(v)) changed = true;
        colors[k] = same(v) ? value : v;
      }
      return changed ? { ...c, texts, colors } : c;
    }),
  };
}

function PaletteRow({ p, c }) {
  const [draft, setDraft] = useState(c.name);
  useEffect(() => setDraft(c.name), [c.name]);
  const usage = paletteUsage(p, c.name);
  const commitName = () => {
    const name = cleanColorName(draft);
    if (name === c.name) return;
    if (!name || name.startsWith('#')) {
      toast('Nom de couleur vide ou invalide.', 'warn');
      setDraft(c.name);
      return;
    }
    if (p.palette.some((x) => x.id !== c.id && x.name.toLowerCase() === name.toLowerCase())) {
      toast(`La palette a déjà une couleur « ${name} ».`, 'warn');
      setDraft(c.name);
      return;
    }
    // Renommer met à jour tout le spectacle : mots, cellules, langues, personnages.
    set((pr) => ({ ...replaceColorEverywhere(pr, c.name, name), palette: pr.palette.map((x) => (x.id === c.id ? { ...x, name } : x)) }));
  };
  return (
    <tr>
      <td>
        <ColorInput value={c.color} onChange={(v) => set((pr) => ({ ...pr, palette: pr.palette.map((x) => (x.id === c.id ? { ...x, color: normalizeHex(v) || x.color } : x)) }), `pal-color:${c.id}`)} />
      </td>
      <td>
        <input
          type="text"
          value={draft}
          style={{ width: '180px' }}
          onInput={(e) => setDraft(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </td>
      <td class="dim">
        {usage.total
          ? [usage.words && `${usage.words} passage${usage.words > 1 ? 's' : ''}`, usage.cells && `${usage.cells} cellule${usage.cells > 1 ? 's' : ''}`, usage.others && `${usage.others} langue/personnage`]
              .filter(Boolean)
              .join(' · ')
          : 'pas utilisée'}
      </td>
      <td class="row-actions">
        <button
          class="icon-btn danger"
          title="Retirer de la palette"
          onClick={() => {
            if (usage.total && !window.confirm(`« ${c.name} » est utilisée (${usage.total}). Ces usages gardent la couleur ${c.color.toUpperCase()}, mais ne suivront plus la palette. Retirer ?`)) return;
            set((pr) => ({ ...replaceColorEverywhere(pr, c.name, c.color), palette: pr.palette.filter((x) => x.id !== c.id) }));
          }}
        >
          ✕
        </button>
      </td>
    </tr>
  );
}

function PaletteSection({ s }) {
  const p = s.project;
  const palette = p.palette || [];
  const add = () =>
    set((pr) => {
      const names = new Set((pr.palette || []).map((x) => x.name.toLowerCase()));
      let n = (pr.palette || []).length + 1;
      while (names.has(`couleur ${n}`)) n++;
      return { ...pr, palette: [...(pr.palette || []), { id: uid('pal'), name: `Couleur ${n}`, color: '#ffd166' }] };
    });
  return (
    <>
      <h3>Palette du spectacle</h3>
      <p class="hint">
        Couleurs nommées pour les mots, les cellules, les langues et les personnages. Changer une couleur ici la change partout ; renommer met aussi à jour le texte
        (balises <code>&lt;c=nom&gt;…&lt;/c&gt;</code>).
      </p>
      <table class="set-table">
        <tbody>
          {palette.map((c) => (
            <PaletteRow key={c.id} p={p} c={c} />
          ))}
        </tbody>
      </table>
      <div class="add-row">
        <button class="btn" onClick={add}>
          Ajouter une couleur
        </button>
      </div>
    </>
  );
}

function FontBadge({ p }) {
  const f = fontStatus(p);
  if (f.embedded) return <span class="status-text ok">intégrée au projet</span>;
  if (f.ok) return <span class="status-text ok">installée sur cet ordinateur</span>;
  return <span class="status-text err">absente de cet ordinateur : l’écran utilise « {f.used} »</span>;
}

/** Polices intégrées au fichier du projet : elles voyagent avec le spectacle. */
function FontsSection({ s }) {
  const p = s.project;
  const fonts = p.fonts || [];
  const setFont = (id, patch, key) => set((pr) => ({ ...pr, fonts: pr.fonts.map((f) => (f.id === id ? { ...f, ...patch } : f)) }), key);
  const add = async () => {
    const files = await window.api.invoke('font:pick');
    if (!files || !files.length) return;
    const big = files.filter((f) => f.size > 3e6);
    if (big.length) toast(`Fichier trop lourd (plus de 3 Mo) : ${big.map((f) => f.fileName).join(', ')}. Préférez une version .woff2 de la police.`, 'error', 9000);
    const added = files
      .filter((f) => f.size <= 3e6)
      .map((f) => {
        const base = f.fileName.replace(/\.[^.]+$/, '');
        const italic = /italic|oblique/i.test(base);
        const weight = /black|heavy/i.test(base) ? 900 : /extrabold|extra-bold/i.test(base) ? 800 : /semibold|demibold/i.test(base) ? 600 : /bold/i.test(base) ? 700 : /medium/i.test(base) ? 500 : /light/i.test(base) ? 300 : 400;
        const family = base.replace(/[-_ ]?(regular|italic|oblique|bold|semibold|demibold|extrabold|black|heavy|medium|light|book|roman)+$/gi, '').replace(/[-_]+/g, ' ').trim() || base;
        return { id: uid('f'), family, style: italic ? 'italic' : 'normal', weight, format: f.format, fileName: f.fileName, data: f.data };
      });
    if (!added.length) return;
    set((pr) => ({ ...pr, fonts: [...(pr.fonts || []), ...added] }));
    toast(`Police intégrée : ${[...new Set(added.map((f) => f.family))].join(', ')}. Choisissez-la dans le champ Police.`, 'ok', 7000);
  };
  return (
    <>
      <h3>Polices intégrées au projet</h3>
      <p class="hint">
        Une police intégrée est enregistrée dans le fichier du spectacle : l’affichage reste identique sur l’ordinateur du théâtre, même si la police n’y
        est pas installée. Ajoutez un fichier par style (normal, italique, gras) sous le même nom. Vérifiez que la licence de la police autorise cet usage.
      </p>
      {fonts.length > 0 && (
        <table class="set-table">
          <thead>
            <tr>
              <th>Nom de la police</th>
              <th>Style</th>
              <th>Graisse</th>
              <th>Fichier</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {fonts.map((f) => (
              <tr key={f.id}>
                <td>
                  <TextInput value={f.family} onChange={(v) => setFont(f.id, { family: v }, `font-family:${f.id}`)} width={180} />
                </td>
                <td>
                  <Select value={f.style} onChange={(v) => setFont(f.id, { style: v })} options={[{ value: 'normal', label: 'Normal' }, { value: 'italic', label: 'Italique' }]} />
                </td>
                <td>
                  <Select
                    value={String(f.weight)}
                    onChange={(v) => setFont(f.id, { weight: Number(v) })}
                    options={[300, 400, 500, 600, 700, 800, 900].map((w) => ({ value: String(w), label: String(w) }))}
                  />
                </td>
                <td class="dim">
                  {f.fileName} · {Math.round((f.data.length * 0.75) / 1024)} Ko
                </td>
                <td class="row-actions">
                  <button class="icon-btn danger" title="Retirer du projet" onClick={() => set((pr) => ({ ...pr, fonts: pr.fonts.filter((x) => x.id !== f.id) }))}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div class="add-row">
        <button class="btn" onClick={add}>
          Intégrer un fichier de police (.ttf, .otf, .woff2)…
        </button>
      </div>
    </>
  );
}

// --- Fonds ------------------------------------------------------------------

function BackgroundsTab({ s }) {
  const p = s.project;
  const st = p.style;
  const [previewBg, setPreviewBg] = useState(p.defaultBackground);
  const setBg = (id, patch, key) => set((pr) => ({ ...pr, backgrounds: pr.backgrounds.map((b) => (b.id === id ? { ...b, ...patch } : b)) }), key);
  return (
    <div class="tab tab-with-preview">
      <div class="tab-preview">
        <Preview config={p} state={{ cue: sampleCue(s), blackout: false, bgId: findById(p.backgrounds, previewBg) ? previewBg : null }} outputId={p.outputs[0].id} />
      </div>
      <div class="form-grid">
        <Field label="Forme du fond">
          <Select value={st.bgMode} onChange={(v) => setStyle('bgMode', v)} options={BG_MODES.map((m) => ({ value: m.id, label: m.label }))} />
        </Field>
        <Field label="Marges intérieures">
          <NumberInput value={st.padX} min={0} max={200} onChange={(v) => setStyle('padX', v)} suffix="px" width={50} />
          <span class="dim">horizontale</span>
          <NumberInput value={st.padY} min={0} max={200} onChange={(v) => setStyle('padY', v)} suffix="px" width={50} />
          <span class="dim">verticale</span>
        </Field>
        <Field label="Coins arrondis">
          <NumberInput value={st.radius} min={0} max={100} onChange={(v) => setStyle('radius', v)} suffix="px" width={50} />
        </Field>
      </div>
      <h3>Fonds disponibles</h3>
      <p class="hint">
        Choisissez un fond par surtitre dans l’éditeur, ou forcez-en un en direct depuis la régie (ou en OSC : /didascalia/fond "Rouge"). La couleur
        de l’écran remplit toute la sortie, autour du texte.
      </p>
      <table class="set-table">
        <thead>
          <tr>
            <th>Défaut</th>
            <th>Nom</th>
            <th>Couleur du fond du texte</th>
            <th>Opacité</th>
            <th>Couleur de l’écran</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {p.backgrounds.map((b) => (
            <tr key={b.id} class={previewBg === b.id ? 'hl' : ''} onClick={() => setPreviewBg(b.id)}>
              <td>
                <input type="radio" name="defbg" checked={p.defaultBackground === b.id} onChange={() => set((pr) => ({ ...pr, defaultBackground: b.id }))} />
              </td>
              <td>
                <TextInput value={b.name} onChange={(v) => setBg(b.id, { name: v }, `bg-name:${b.id}`)} width={140} />
              </td>
              <td>
                <ColorInput value={b.boxColor} onChange={(v) => setBg(b.id, { boxColor: v }, `bg-box:${b.id}`)} />
              </td>
              <td>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={Math.round(b.boxOpacity * 100)}
                  onInput={(e) => setBg(b.id, { boxOpacity: Number(e.target.value) / 100 }, `bg-op:${b.id}`)}
                />
                <span class="dim"> {Math.round(b.boxOpacity * 100)} %</span>
              </td>
              <td>
                <ColorInput value={b.canvasColor} onChange={(v) => setBg(b.id, { canvasColor: v }, `bg-canvas:${b.id}`)} />
              </td>
              <td class="row-actions">
                <button
                  class="icon-btn danger"
                  disabled={p.backgrounds.length <= 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    set((pr) => {
                      const backgrounds = pr.backgrounds.filter((x) => x.id !== b.id);
                      return {
                        ...pr,
                        backgrounds,
                        defaultBackground: pr.defaultBackground === b.id ? backgrounds[0].id : pr.defaultBackground,
                        cues: pr.cues.map((c) => (c.bg === b.id ? { ...c, bg: null } : c)),
                      };
                    });
                  }}
                >
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div class="add-row">
        <button
          class="btn"
          onClick={() => {
            const id = uid('bg');
            set((pr) => ({ ...pr, backgrounds: [...pr.backgrounds, { id, name: `Fond ${pr.backgrounds.length + 1}`, boxColor: '#000000', boxOpacity: 1, canvasColor: '#000000' }] }));
            setPreviewBg(id);
          }}
        >
          Ajouter un fond
        </button>
      </div>
    </div>
  );
}

// --- Sorties ----------------------------------------------------------------

function OutputsTab({ s }) {
  const p = s.project;
  const displays = s.displays;
  const setOutput = (id, patch, key) => set((pr) => ({ ...pr, outputs: pr.outputs.map((o) => (o.id === id ? { ...o, ...patch } : o)) }), key);
  const mire = (s.show && s.show.mire) || [];
  const toggleMire = (id) => window.api.invoke('mire:set', mire.includes(id) ? mire.filter((x) => x !== id) : [...mire, id]);
  const setResolution = (o, w, h) => {
    if (w === o.width && h === o.height) return;
    set((pr) => rescaleOutput(pr, o.id, w, h));
    toast(`Résolution de « ${o.name} » : ${w} × ${h}. Les mises en page ont été adaptées.`);
  };
  return (
    <div class="tab">
      <div class="btn-row">
        <button class={`btn ${s.outputsVisible ? 'live-on' : 'primary'}`} onClick={() => window.api.invoke(s.outputsVisible ? 'outputs:hide' : 'outputs:show')}>
          {s.outputsVisible ? 'Masquer les sorties' : 'Afficher les sorties'}
        </button>
        <button class="btn" onClick={() => window.api.invoke('outputs:identify')}>
          Identifier les écrans
        </button>
        <button
          class={`btn ${mire.length ? 'mire-on' : ''}`}
          onClick={() => window.api.invoke('mire:set', mire.length ? null : p.outputs.map((o) => o.id))}
          title="Cadre au bord exact de l’image, quadrillage carré et cercle : pour caler un écran et voir si l’image est rognée ou étirée"
        >
          {mire.length ? '⚠ Arrêter la mire' : 'Mire sur toutes les sorties'}
        </button>
      </div>
      {mire.length > 0 && (
        <p class="hint mire-hint">
          Mire affichée sur {mire.length === p.outputs.length ? 'toutes les sorties' : mire.length === 1 ? 'une sortie' : `${mire.length} sorties`}, écrans et NDI.
          {s.outputsVisible ? ' ' : ' Les sorties sont masquées : affichez-les pour la voir sur les écrans. '}
          Un GO, un NOIR ou le masquage des sorties l’arrête.
        </p>
      )}
      <p class="hint">
        Chaque sortie s’affiche en plein écran sur l’écran choisi (vidéoprojecteur, écran LED, sortie HDMI ou DisplayPort). « Fenêtre de test » ouvre une
        fenêtre ordinaire, pratique pour préparer sans projecteur. Les positions des mises en page sont en pixels de la sortie.
      </p>
      {p.outputs.map((o) => {
        const d = o.display ? displays.find((x) => x.id === o.display.id) || displays.find((x) => x.label === o.display.label) : null;
        const missing = o.display && !d;
        return (
          <div class="output-card" key={o.id}>
            <div class="oc-head">
              <TextInput value={o.name} onChange={(v) => setOutput(o.id, { name: v }, `out-name:${o.id}`)} width={200} />
              <button class={`btn small ${mire.includes(o.id) ? 'mire-on' : ''}`} onClick={() => toggleMire(o.id)} title="Mire de réglage sur cette sortie seulement">
                {mire.includes(o.id) ? '⚠ Mire affichée' : 'Mire'}
              </button>
              <button
                class="icon-btn danger"
                disabled={p.outputs.length <= 1}
                title="Supprimer cette sortie"
                onClick={() => set((pr) => removeOutput(pr, o.id))}
              >
                ✕
              </button>
            </div>
            <div class="field">
              <span class="field-label">Langues</span>
              <span class="field-ctrl">
                <LangPicker project={p} value={o.langs} onChange={(v) => setOutput(o.id, { langs: v })} />
              </span>
              <span class="field-hint">Langues envoyées sur cette sortie, quelle que soit la mise en page du surtitre.</span>
            </div>
            <Field label="Diffusion">
              <Select
                value={o.send}
                onChange={(v) => setOutput(o.id, { send: v })}
                options={[
                  { value: 'screen', label: 'Écran (HDMI, DisplayPort…)' },
                  { value: 'both', label: 'Écran + NDI' },
                  { value: 'ndi', label: 'NDI seulement (pas de fenêtre à l’écran)' },
                ]}
              />
            </Field>
            {o.send !== 'ndi' && (
            <Field label="Écran">
              <select
                value={o.display ? String(o.display.id) : ''}
                onChange={(e) => {
                  const dd = displays.find((x) => String(x.id) === e.target.value);
                  setOutput(o.id, { display: dd ? { id: dd.id, label: dd.label, bounds: dd.bounds } : null });
                  if (dd) setResolution(o, dd.pixels.width, dd.pixels.height);
                }}
              >
                <option value="">Fenêtre de test</option>
                {missing && <option value={String(o.display.id)}>{o.display.label} (non branché)</option>}
                {displays.map((x) => (
                  <option value={String(x.id)} key={x.id}>
                    Écran {x.index} — {x.label} — {x.pixels.width} × {x.pixels.height}
                    {x.primary ? ' (principal)' : ''}
                  </option>
                ))}
              </select>
            </Field>
            )}
            {o.send !== 'ndi' && d && d.primary && <p class="warn-text">Attention : cette sortie couvrira l’écran principal, celui de la régie.</p>}
            {o.send !== 'ndi' && missing && <p class="warn-text">Cet écran n’est pas branché : la sortie s’ouvrira dans une fenêtre de test.</p>}
            <Field label="Résolution de la sortie" hint="En général, celle de l’écran ou du projecteur">
              <NumberInput value={o.width} min={16} max={16384} onChange={(v) => setResolution(o, v, o.height)} width={70} />
              <span>×</span>
              <NumberInput value={o.height} min={16} max={16384} onChange={(v) => setResolution(o, o.width, v)} width={70} suffix="px" />
              {d && (d.pixels.width !== o.width || d.pixels.height !== o.height) && (
                <button class="btn small" onClick={() => setResolution(o, d.pixels.width, d.pixels.height)}>
                  Prendre celle de l’écran ({d.pixels.width} × {d.pixels.height})
                </button>
              )}
            </Field>
            {ndiSizeIssue(o) && (
              <p class="warn-text ndi-size-warn">
                {ndiSizeIssue(o) === 'odd'
                  ? `En NDI, une largeur ou une hauteur impaire perd une ligne ou une colonne à l’arrivée.`
                  : `En NDI, ${o.width} × ${o.height} n’est pas une taille vidéo : beaucoup de mélangeurs et de convertisseurs étirent l’image pour remplir la leur, et le texte sort déformé.`}{' '}
                <button class="btn small" onClick={() => setResolution(o, 1920, 1080)}>
                  Passer en 1920 × 1080
                </button>
              </p>
            )}
            <Field label="Couleur de l’écran" hint="Remplit toute cette sortie autour du texte. Sinon, c’est la couleur du fond en cours (Réglages › Fonds).">
              <Check
                checked={!!o.screenColor}
                onChange={(v) => setOutput(o.id, { screenColor: v ? '#000000' : '' })}
              >
                propre à cette sortie
              </Check>
              {o.screenColor && <ColorInput value={o.screenColor} onChange={(v) => setOutput(o.id, { screenColor: v }, `out-color:${o.id}`)} />}
            </Field>
            <Field label="Taille du texte" hint="Par rapport à la taille générale (Réglages › Texte), pour un écran plus petit ou plus grand que les autres.">
              <NumberInput value={o.textScale || 100} min={20} max={500} step={5} suffix="%" width={56} onChange={(v) => setOutput(o.id, { textScale: v }, `out-scale:${o.id}`)} />
            </Field>
            {o.send !== 'screen' && <NdiFields s={s} o={o} setOutput={setOutput} />}
          </div>
        );
      })}
      <div class="add-row">
        <button
          class="btn"
          onClick={() =>
            set((pr) =>
              addOutput(pr, {
                id: uid('o'),
                name: `Sortie ${pr.outputs.length + 1}`,
                width: 1920,
                height: 1080,
                display: null,
                send: 'screen',
                ndiName: '',
                ndiAlpha: false,
                ndiFps: 25,
                screenColor: '',
                textScale: 100,
              }),
            )
          }
        >
          Ajouter une sortie
        </button>
      </div>
    </div>
  );
}

/** Choix des langues d'une sortie : « toutes » (y compris celles ajoutées ensuite) ou une liste. */
function LangPicker({ project, value, onChange }) {
  const [anchor, setAnchor] = useState(null);
  const all = project.languages.map((l) => l.id);
  const chosen = Array.isArray(value) ? value.filter((id) => all.includes(id)) : null;
  const label = chosen ? chosen.map((id) => (findById(project.languages, id) || {}).name).join(' + ') : 'Toutes les langues';
  const isOn = (id) => !chosen || chosen.includes(id);
  const toggle = (id, on) => {
    const cur = chosen || all;
    const next = on ? all.filter((x) => cur.includes(x) || x === id) : cur.filter((x) => x !== id);
    if (!next.length) return; // une sortie garde au moins une langue
    onChange(next.length === all.length && !chosen ? null : next);
  };
  return (
    <>
      <button type="button" class="color-pick lang-pick" onClick={(e) => setAnchor(e.currentTarget.getBoundingClientRect())}>
        <span>{label}</span>
        <span class="caret">▾</span>
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)}>
          <div class="pop-title">Langues de cette sortie</div>
          <label class="pop-row check">
            <input type="checkbox" checked={!chosen} onChange={(e) => onChange(e.target.checked ? null : all)} />
            <span>Toutes les langues du spectacle, y compris celles ajoutées plus tard</span>
          </label>
          <div class="cl-sep">Ou seulement</div>
          {project.languages.map((l) => {
            const on = isOn(l.id);
            const last = on && (chosen ? chosen.length === 1 : all.length === 1);
            return (
              <label class="pop-row check" key={l.id} title={last ? 'Une sortie garde au moins une langue' : ''}>
                <input type="checkbox" checked={on} disabled={last} onChange={(e) => toggle(l.id, e.target.checked)} />
                <span>{l.name}</span>
              </label>
            );
          })}
        </Popover>
      )}
    </>
  );
}

/** Réglages NDI d'une sortie. */
function NdiFields({ s, o, setOutput }) {
  const st = (s.status.ndi && s.status.ndi.outputs.find((x) => x.outputId === o.id)) || null;
  const loadError = s.status.ndi && s.status.ndi.error;
  let status;
  if (st && st.error) status = <span class="status-text err">{st.error}</span>;
  else if (st && st.active)
    status = (
      <span class="status-text ok">
        Source NDI active · {st.connections} récepteur{st.connections > 1 ? 's' : ''} connecté{st.connections > 1 ? 's' : ''}
      </span>
    );
  else if (loadError) status = <span class="status-text err">NDI indisponible : {loadError}</span>;
  else status = <span class="status-text">La source NDI démarre quand les sorties sont affichées.</span>;
  return (
    <div class="ndi-box">
      <Field label="Nom de la source NDI" hint="Tel qu’il apparaîtra dans Millumin, OBS, vMix, NDI Studio Monitor…">
        <TextInput value={o.ndiName} placeholder={`Didascalia - ${o.name}`} onChange={(v) => setOutput(o.id, { ndiName: v }, `ndi-name:${o.id}`)} width={240} />
      </Field>
      <Field label="Images par seconde">
        <Select
          value={String(o.ndiFps)}
          onChange={(v) => setOutput(o.id, { ndiFps: Number(v) })}
          options={[25, 30, 50, 60].map((f) => ({ value: String(f), label: `${f} i/s` }))}
        />
      </Field>
      <Field label="Fond transparent" hint="Seuls le texte et son fond sont envoyés, pour une incrustation sur une autre image. La couleur de l’écran est ignorée.">
        <Check checked={o.ndiAlpha} onChange={(v) => setOutput(o.id, { ndiAlpha: v })}>
          envoyer la transparence (canal alpha)
        </Check>
      </Field>
      <Field label="État">{status}</Field>
      <p class="hint">
        NDI® est une marque déposée de Vizrt NDI AB.{' '}
        <a href="https://ndi.video" target="_blank">
          ndi.video
        </a>
      </p>
    </div>
  );
}

// --- Mises en page (éditeur visuel) -----------------------------------------

function LayoutsTab({ s }) {
  const p = s.project;
  const [layoutId, setLayoutId] = useState(p.defaultLayout);
  const [outputId, setOutputId] = useState(p.outputs[0].id);
  const [blockId, setBlockId] = useState(null);
  const layout = findById(p.layouts, layoutId) || p.layouts[0];
  const output = findById(p.outputs, outputId) || p.outputs[0];
  const blocks = layout.blocks[output.id] || [];
  const block = blocks.find((b) => b.id === blockId) || null;

  // kind : 'stack' ou 'side' quand on applique un modèle, 'custom' dès qu'on retouche un bloc.
  const setBlocks = (fn, key, kind = 'custom') =>
    set(
      (pr) => ({
        ...pr,
        layouts: pr.layouts.map((l) => (l.id === layout.id ? { ...l, kind, blocks: { ...l.blocks, [output.id]: fn(l.blocks[output.id] || []) } } : l)),
      }),
      key,
    );
  const setBlock = (id, patch, key) => setBlocks((list) => list.map((b) => (b.id === id ? { ...b, ...patch } : b)), key);
  const setLayout = (patch, key) => set((pr) => ({ ...pr, layouts: pr.layouts.map((l) => (l.id === layout.id ? { ...l, ...patch } : l)) }), key);
  const langIds = p.languages.map((l) => l.id);

  return (
    <div class="tab layouts-tab">
      <div class="layout-bar">
        <select value={layout.id} onChange={(e) => setLayoutId(e.target.value)}>
          {p.layouts.map((l) => (
            <option value={l.id} key={l.id}>
              {l.name}
              {l.id === p.defaultLayout ? ' (par défaut)' : ''}
            </option>
          ))}
        </select>
        <TextInput value={layout.name} onChange={(v) => setLayout({ name: v }, `layout-name:${layout.id}`)} width={180} />
        <button
          class="btn small"
          onClick={() => {
            const id = uid('lay');
            set((pr) => ({ ...pr, layouts: [...pr.layouts, { ...JSON.parse(JSON.stringify(layout)), id, name: `${layout.name} (copie)` }] }));
            setLayoutId(id);
          }}
        >
          Dupliquer
        </button>
        <button
          class="btn small"
          onClick={() => {
            const id = uid('lay');
            set((pr) => ({
              ...pr,
              layouts: [...pr.layouts, { id, name: `Mise en page ${pr.layouts.length + 1}`, kind: 'stack', blocks: Object.fromEntries(pr.outputs.map((o) => [o.id, stackedBlocks(o, langIds)])) }],
            }));
            setLayoutId(id);
          }}
        >
          Nouvelle
        </button>
        <button class="btn small" disabled={layout.id === p.defaultLayout} onClick={() => set((pr) => ({ ...pr, defaultLayout: layout.id }))}>
          Utiliser par défaut
        </button>
        <button
          class="btn small danger"
          disabled={p.layouts.length <= 1}
          onClick={() => {
            set((pr) => {
              const layouts = pr.layouts.filter((l) => l.id !== layout.id);
              return {
                ...pr,
                layouts,
                defaultLayout: pr.defaultLayout === layout.id ? layouts[0].id : pr.defaultLayout,
                cues: pr.cues.map((c) => (c.layout === layout.id ? { ...c, layout: null } : c)),
              };
            });
            setLayoutId(p.layouts.find((l) => l.id !== layout.id).id);
          }}
        >
          Supprimer
        </button>
        {p.outputs.length > 1 && (
          <select value={output.id} onChange={(e) => setOutputId(e.target.value)}>
            {p.outputs.map((o) => (
              <option value={o.id} key={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {Array.isArray(output.langs) && (
        <p class="hint">
          « {output.name} » n’affiche que : {output.langs.map((id) => (findById(p.languages, id) || {}).name).join(' + ')} (Réglages › Sorties). Les autres
          langues des blocs ne partent pas sur cette sortie.
        </p>
      )}
      <div class="layout-main">
        <LayoutCanvas s={s} layout={layout} output={output} blocks={blocks} blockId={blockId} setBlockId={setBlockId} setBlock={setBlock} />
        <div class="layout-side">
          <div class="btn-col">
            <button class="btn small" onClick={() => setBlocks(() => stackedBlocks(output, langIds), null, 'stack')}>
              Modèle : langues empilées en bas
            </button>
            <button class="btn small" onClick={() => setBlocks(() => sideBySideBlocks(output, langIds), null, 'side')}>
              Modèle : langues côte à côte
            </button>
            <button
              class="btn small"
              onClick={() => {
                const b = { id: uid('b'), x: Math.round(output.width * 0.1), y: Math.round(output.height * 0.15), w: Math.round(output.width * 0.8), vAnchor: 'top', align: 'center', gap: 12, langs: [] };
                setBlocks((list) => [...list, b]);
                setBlockId(b.id);
              }}
            >
              Ajouter un bloc
            </button>
          </div>
          {block ? (
            <div class="block-form">
              <h4>Bloc sélectionné</h4>
              <Field label="Langues dans ce bloc">
                <div class="check-col">
                  {p.languages.map((l) => (
                    <Check
                      key={l.id}
                      checked={block.langs.includes(l.id)}
                      onChange={(v) => {
                        const setL = new Set(block.langs);
                        if (v) setL.add(l.id);
                        else setL.delete(l.id);
                        setBlock(block.id, { langs: langIds.filter((x) => setL.has(x)) });
                      }}
                    >
                      {l.name}
                    </Check>
                  ))}
                </div>
              </Field>
              <Field label="Position X">
                <NumberInput value={block.x} onChange={(v) => setBlock(block.id, { x: Math.round(v) })} suffix="px" />
              </Field>
              <Field label="Position Y" hint={block.vAnchor === 'bottom' ? 'Bas du texte' : block.vAnchor === 'top' ? 'Haut du texte' : 'Milieu du texte'}>
                <NumberInput value={block.y} onChange={(v) => setBlock(block.id, { y: Math.round(v) })} suffix="px" />
              </Field>
              <Field label="Largeur">
                <NumberInput value={block.w} min={10} onChange={(v) => setBlock(block.id, { w: Math.round(v) })} suffix="px" />
                <button class="btn small" title="Centrer horizontalement" onClick={() => setBlock(block.id, { x: Math.round((output.width - block.w) / 2) })}>
                  Centrer
                </button>
              </Field>
              <Field label="Ancrage vertical" hint="Le texte grandit à partir de ce point">
                <Select
                  value={block.vAnchor}
                  onChange={(v) => setBlock(block.id, { vAnchor: v })}
                  options={[
                    { value: 'bottom', label: 'Bas (le texte monte)' },
                    { value: 'middle', label: 'Milieu' },
                    { value: 'top', label: 'Haut (le texte descend)' },
                  ]}
                />
              </Field>
              <Field label="Alignement">
                <Select
                  value={block.align}
                  onChange={(v) => setBlock(block.id, { align: v })}
                  options={[
                    { value: 'left', label: 'Gauche' },
                    { value: 'center', label: 'Centré' },
                    { value: 'right', label: 'Droite' },
                  ]}
                />
              </Field>
              <Field label="Espace entre langues">
                <NumberInput value={block.gap} min={0} max={400} onChange={(v) => setBlock(block.id, { gap: v })} suffix="px" />
              </Field>
              <button
                class="btn small danger"
                onClick={() => {
                  setBlocks((list) => list.filter((b) => b.id !== block.id));
                  setBlockId(null);
                }}
              >
                Supprimer ce bloc
              </button>
            </div>
          ) : (
            <p class="hint">Cliquez sur un bloc dans l’aperçu pour le régler, ou faites-le glisser pour le déplacer (Maj : pas de 10 px).</p>
          )}
          <p class="hint">
            Un surtitre peut utiliser une autre mise en page que celle par défaut (panneau de droite de l’éditeur). En direct, la régie peut aussi changer de
            mise en page pour tout le spectacle.
          </p>
        </div>
      </div>
    </div>
  );
}

function LayoutCanvas({ s, layout, output, blocks, blockId, setBlockId, setBlock }) {
  const p = s.project;
  const wrap = useRef(null);
  const [rects, setRects] = useState({});
  const [box, setBox] = useState({ w: 640, h: 360 });
  const scale = box.w / output.width;
  const drag = useRef(null);

  useLayoutEffect(() => {
    const el = wrap.current;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      setBox({ w, h: Math.round((w * output.height) / output.width) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [output.width, output.height]);

  // Mesure la place réelle occupée par le texte de chaque bloc dans l'aperçu.
  useLayoutEffect(() => {
    const el = wrap.current;
    const raf = requestAnimationFrame(() => {
      const base = el.getBoundingClientRect();
      const r = {};
      el.querySelectorAll('.st-block[data-block]').forEach((b) => {
        const rr = b.getBoundingClientRect();
        r[b.dataset.block] = { top: rr.top - base.top, height: rr.height };
      });
      setRects(r);
    });
    return () => cancelAnimationFrame(raf);
  });

  const onPointerDown = (e, b, mode) => {
    e.preventDefault();
    e.stopPropagation();
    setBlockId(b.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: b.id, mode, x0: e.clientX, y0: e.clientY, b: { ...b } };
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const snap = (v) => (e.shiftKey ? Math.round(v / 10) * 10 : Math.round(v));
    const dx = (e.clientX - d.x0) / scale;
    const dy = (e.clientY - d.y0) / scale;
    const key = `layout-drag:${d.id}`;
    if (d.mode === 'move') setBlock(d.id, { x: snap(d.b.x + dx), y: snap(d.b.y + dy) }, key);
    else if (d.mode === 'right') setBlock(d.id, { w: Math.max(20, snap(d.b.w + dx)) }, key);
    else if (d.mode === 'left') {
      const w = Math.max(20, snap(d.b.w - dx));
      setBlock(d.id, { x: d.b.x + d.b.w - w, w }, key);
    }
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  const sample = { ...sampleCue(s), layout: layout.id };
  const langName = (id) => (findById(p.languages, id) || {}).name || id;
  return (
    <div class="layout-canvas" ref={wrap} style={{ height: `${box.h}px` }} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerDown={() => setBlockId(null)}>
      <Preview config={p} state={{ cue: sample, blackout: false }} outputId={output.id} />
      <div class="lc-overlay">
        {blocks.map((b) => {
          const r = rects[b.id];
          const h = r ? r.height : 44;
          const top = r ? r.top : b.vAnchor === 'bottom' ? b.y * scale - h : b.vAnchor === 'middle' ? b.y * scale - h / 2 : b.y * scale;
          return (
            <div
              key={b.id}
              class={`lc-block ${b.id === blockId ? 'on' : ''}`}
              style={{ left: `${b.x * scale}px`, width: `${b.w * scale}px`, top: `${top}px`, height: `${h}px` }}
              onPointerDown={(e) => onPointerDown(e, b, 'move')}
            >
              <span class="lc-label">{b.langs.length ? b.langs.map(langName).join(' + ') : 'aucune langue'}</span>
              <span class="lc-anchor" style={{ top: b.vAnchor === 'bottom' ? '100%' : b.vAnchor === 'top' ? '0' : '50%' }} />
              <span class="lc-handle left" onPointerDown={(e) => onPointerDown(e, b, 'left')} />
              <span class="lc-handle right" onPointerDown={(e) => onPointerDown(e, b, 'right')} />
            </div>
          );
        })}
      </div>
      <div class="lc-size">
        {output.width} × {output.height}
      </div>
    </div>
  );
}

// --- Pilotage ---------------------------------------------------------------

const KEY_NAMES = {
  Space: 'Espace',
  ArrowRight: '→',
  ArrowLeft: '←',
  ArrowUp: '↑',
  ArrowDown: '↓',
  PageDown: 'Page suivante',
  PageUp: 'Page précédente',
  Period: '.',
  Comma: ',',
  Enter: 'Entrée',
  Home: 'Début',
  End: 'Fin',
  Escape: 'Échap',
  Tab: 'Tab',
};
export const keyName = (code) => KEY_NAMES[code] || code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Pavé ');

function bindingText(b) {
  if (!b) return 'non défini';
  const t = { note: 'Note', cc: 'Contrôleur (CC)', pc: 'Changement de programme' }[b.type];
  return `${t} ${b.number}, canal ${b.channel}${b.device ? ` — ${b.device}` : ''}`;
}

function ControlTab({ s }) {
  const p = s.project;
  const c = p.control;
  const { osc, remote, midi } = s.status;
  const [learnKey, setLearnKey] = useState(null);

  useEffect(() => {
    if (!learnKey) return;
    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== 'Escape') {
        const list = c.keys[learnKey] || [];
        if (!list.includes(e.code)) setControl({ keys: { ...c.keys, [learnKey]: [...list, e.code] } });
      }
      setLearnKey(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [learnKey, c.keys]);

  return (
    <div class="tab">
      <h3>Clavier et télécommande de présentation</h3>
      <p class="hint">Les touches agissent quand vous n’êtes pas en train de saisir du texte (Échap pour quitter un champ).</p>
      <table class="set-table">
        <tbody>
          {CONTROL_ACTIONS.map((a) => (
            <tr key={a.id}>
              <td class="w180">{a.label}</td>
              <td>
                {(c.keys[a.id] || []).map((k) => (
                  <span class="key-chip" key={k}>
                    {keyName(k)}
                    <button title="Retirer" onClick={() => setControl({ keys: { ...c.keys, [a.id]: c.keys[a.id].filter((x) => x !== k) } })}>
                      ×
                    </button>
                  </span>
                ))}
                <button class={`btn small ${learnKey === a.id ? 'on' : ''}`} onClick={() => setLearnKey(learnKey === a.id ? null : a.id)}>
                  {learnKey === a.id ? 'Appuyez sur une touche…' : 'Ajouter une touche'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>OSC</h3>
      <div class="form-grid">
        <Field label="Recevoir l’OSC">
          <Check checked={c.oscEnabled} onChange={(v) => setControl({ oscEnabled: v })}>
            activé
          </Check>
        </Field>
        <Field label="Port UDP">
          <NumberInput value={c.oscPort} min={1024} max={65535} onChange={(v) => setControl({ oscPort: v })} width={70} />
          <span class={`status-text ${osc.listening ? 'ok' : osc.enabled ? 'err' : ''}`}>
            {osc.listening ? 'à l’écoute' : osc.error || (osc.enabled ? 'démarrage…' : 'désactivé')}
          </span>
        </Field>
        <Field label="Envoyer de l’OSC" hint="Vers Eos, QLab, Companion… : destinations, messages et variables">
          <button class="btn small" onClick={() => setState({ modal: { type: 'settings', tab: 'oscout' } })}>
            Réglages › Envoi OSC ({c.oscOut.armed ? 'armé' : 'désarmé'})
          </button>
        </Field>
        {osc.lastMessage && (
          <Field label="Dernier message reçu">
            <code>{osc.lastMessage}</code>
          </Field>
        )}
      </div>
      <p class="hint">
        Commandes : /didascalia/go, /back, /goto 12, /black, /first, /layout "Nom", /fond "Nom".{' '}
        <button class="link" onClick={() => openModal('help')}>
          Liste complète
        </button>
      </p>

      <h3>MIDI</h3>
      <div class="form-grid">
        <Field label="Appareil">
          <select value={c.midiDevice} onChange={(e) => setControl({ midiDevice: e.target.value })}>
            <option value="">Tous les appareils</option>
            {(midi.devices || []).map((d) => (
              <option value={d} key={d}>
                {d}
              </option>
            ))}
            {c.midiDevice && !(midi.devices || []).includes(c.midiDevice) && <option value={c.midiDevice}>{c.midiDevice} (non branché)</option>}
          </select>
          <span class={`status-text ${midi.error ? 'err' : ''}`}>
            {midi.error || ((midi.devices || []).length ? `${midi.devices.length} appareil(s) détecté(s)` : 'aucun appareil détecté')}
          </span>
        </Field>
        {midi.lastMessage && (
          <Field label="Dernier message reçu">
            <code>{midi.lastMessage}</code>
          </Field>
        )}
      </div>
      <table class="set-table">
        <tbody>
          {CONTROL_ACTIONS.map((a) => (
            <tr key={a.id}>
              <td class="w180">{a.label}</td>
              <td>{bindingText(c.midi[a.id])}</td>
              <td class="row-actions">
                <button
                  class={`btn small ${s.midiLearning === a.id ? 'on' : ''}`}
                  onClick={() => {
                    const next = s.midiLearning === a.id ? null : a.id;
                    window.api.send('midi:learn', next);
                    setState({ midiLearning: next });
                  }}
                >
                  {s.midiLearning === a.id ? 'Jouez une note ou un contrôleur…' : 'Apprendre'}
                </button>
                {c.midi[a.id] && (
                  <button class="btn small" onClick={() => setControl({ midi: { ...c.midi, [a.id]: null } })}>
                    Effacer
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Télécommande web</h3>
      <div class="form-grid">
        <Field label="Activer">
          <Check checked={c.remoteEnabled} onChange={(v) => setControl({ remoteEnabled: v })}>
            activée
          </Check>
        </Field>
        <Field label="Port">
          <NumberInput value={c.remotePort} min={1024} max={65535} onChange={(v) => setControl({ remotePort: v })} width={70} />
          <span class={`status-text ${remote.listening ? 'ok' : remote.enabled ? 'err' : ''}`}>
            {remote.listening ? `${remote.clients || 0} appareil(s) connecté(s)` : remote.error || (remote.enabled ? 'démarrage…' : 'désactivée')}
          </span>
        </Field>
        <Field label="Code d’accès" hint="Facultatif. Demandé une fois sur chaque appareil.">
          <TextInput value={c.remotePin} onChange={(v) => setControl({ remotePin: v.trim() })} width={100} placeholder="aucun" />
        </Field>
        {remote.listening && (
          <Field label="Adresse à ouvrir" hint="Sur une tablette ou un téléphone connecté au même réseau">
            <div class="check-col">
              {(remote.urls || []).map((u) => (
                <a href={u} target="_blank" key={u}>
                  {u}
                </a>
              ))}
            </div>
          </Field>
        )}
      </div>
    </div>
  );
}

// --- Découpage --------------------------------------------------------------

function SplitTab({ s }) {
  const p = s.project;
  return (
    <div class="tab">
      <p class="hint">
        Ces valeurs servent au découpage automatique d’un texte importé, au redécoupage et au rééquilibrage des lignes. Les alertes de l’éditeur
        signalent les lignes qui dépassent.
      </p>
      <SplitOptions o={p.split} setO={(o) => set((pr) => ({ ...pr, split: o }))} />
    </div>
  );
}
