// Vue « Spectacle » : la régie pendant la représentation.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { state, setState, showCmd, openModal, onAir } from './store.js';
import { Preview, useInterval } from './ui.jsx';
import { numberTitles, findById, MARKER_KINDS, transitionLabel, autoNextLabel } from '../../shared/model.js';
import { RecButton, AutoCountdown } from './rec.jsx';
import { stripMarkup, parseMarkup, resolveColor } from '../../shared/markup.js';
import { OscCueSummary } from './oscui.jsx';
import { outputStatus, worstLevel } from '../../shared/outputstatus.js';

const statusOf = (o, s) => outputStatus(o, { visible: s.outputsVisible, windows: s.outputWindows, displays: s.displays, ndi: s.status.ndi });

/** État réel d'une sortie : où part l'image (écran, NDI). Toujours un libellé, jamais la couleur seule. */
export function OutputBadges({ o, s, full = false }) {
  const st = statusOf(o, s);
  return (
    <span class="out-badges">
      {[st.screen, st.ndi].filter(Boolean).map((x, i) => (
        <span class={`out-badge lv-${x.level}`} title={x.text} key={i}>
          {x.level === 'warn' ? '⚠ ' : ''}
          {full ? x.text : x.short}
        </span>
      ))}
    </span>
  );
}

/**
 * Toutes les sorties côte à côte (jusqu'à 6 sans défilement) : ce que Didascalia envoie sur chacune, et son état.
 * Un clic agrandit une sortie. Les vignettes ne prennent pas le focus : Espace reste le GO.
 */
function Multiview({ s }) {
  const p = s.project;
  const n = p.outputs.length;
  const cols = n <= 2 ? n : n <= 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const mire = (s.show && s.show.mire) || [];
  return (
    <div class="multiview" style={{ '--mv-cols': cols, '--mv-rows': rows }}>
      {p.outputs.map((o) => (
        <div
          class={`mv-tile lv-${worstLevel(statusOf(o, s))}`}
          key={o.id}
          data-output={o.id}
          title={`${o.name} — ${o.width} × ${o.height} px. Cliquer pour agrandir.`}
          onClick={() => setState({ showAll: false, previewOutput: o.id })}
        >
          <Preview config={p} state={s.show} outputId={o.id} animate checker className="mv-preview" />
          <div class="mv-foot">
            <b class="mv-name">{o.name}</b>
            {mire.includes(o.id) && <span class="warn-pill">Mire</span>}
            <OutputBadges o={o} s={s} />
          </div>
        </div>
      ))}
    </div>
  );
}

const ROW = 30;

/**
 * Textes d'un surtitre en régie. Les couleurs du surtitre ne sont pas appliquées au texte
 * (une couleur sombre serait illisible sur la régie) : pastille pour la cellule, soulignement pour les mots.
 */
export function TextsBlock({ cue, project, big, live }) {
  if (!cue) return <div class="texts-empty">—</div>;
  const ch = cue.character ? findById(project.characters, cue.character) : null;
  const palette = project.palette || [];
  const chHex = ch ? resolveColor(ch.color, palette) : null;
  return (
    <div class={`texts-block ${big ? 'big' : ''}`}>
      {cue.cut && <div class="cut-pill">{live ? 'Désactivé — affiché parce qu’il a été demandé par son numéro' : 'Désactivé — le GO passe par-dessus'}</div>}
      {ch && (
        <div class="tb-char">
          {chHex && <span class="sw" style={{ background: chHex }} />}
          {ch.name}
        </div>
      )}
      {project.languages.map((l) => {
        const t = cue.texts[l.id] || '';
        const cell = cue.colors && cue.colors[l.id] ? resolveColor(cue.colors[l.id], palette) : null;
        const size = cue.sizes && cue.sizes[l.id];
        return (
          <div class="tb-lang" key={l.id}>
            <span class="tb-name">
              {cell && <span class="sw" style={{ background: cell }} title={`Couleur de la cellule : ${cue.colors[l.id]}`} />}
              {l.name}
              {size && (
                <span class="tb-size" title="Taille propre à ce surtitre">
                  {size} %
                </span>
              )}
            </span>
            <span class={`tb-text ${t.trim() ? '' : 'missing'}`}>
              {t.trim()
                ? parseMarkup(t).map((line, i) => (
                    <div key={i}>
                      {line.map((r, k) => {
                        let node = r.i ? <i>{r.b ? <b>{r.text}</b> : r.text}</i> : r.b ? <b>{r.text}</b> : r.text;
                        const hex = r.c ? resolveColor(r.c, palette) : null;
                        return (
                          <span key={k} class={hex ? 'word-color' : undefined} style={hex ? { textDecorationColor: hex } : undefined} title={hex ? r.c : undefined}>
                            {node}
                          </span>
                        );
                      })}
                    </div>
                  ))
                : 'vide'}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function CueList({ s }) {
  const p = s.project;
  const ref = useRef(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  const numbers = useMemo(() => numberTitles(p.cues), [p.cues]);
  const indexById = useMemo(() => new Map(p.cues.map((c, i) => [c.id, i])), [p.cues]);

  // Garde le surtitre en cours visible, au tiers de la liste.
  useEffect(() => {
    const el = ref.current;
    const i = indexById.get(s.show.currentId);
    if (!el || i === undefined) return;
    const y = i * ROW;
    if (y < el.scrollTop + ROW * 2 || y > el.scrollTop + el.clientHeight - ROW * 4) {
      el.scrollTop = Math.max(0, y - el.clientHeight / 3);
      setView({ top: el.scrollTop, height: el.clientHeight });
    }
  }, [s.show.currentId, indexById]);

  useEffect(() => {
    const el = ref.current;
    const ro = new ResizeObserver(() => setView({ top: el.scrollTop, height: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const start = Math.max(0, Math.floor(view.top / ROW) - 10);
  const end = Math.min(p.cues.length, Math.ceil((view.top + view.height) / ROW) + 10);
  const items = [];
  const ref0 = p.referenceLanguage;
  for (let i = start; i < end; i++) {
    const c = p.cues[i];
    const live = c.id === s.show.currentId;
    const sel = c.id === s.focus;
    if (c.type === 'marker') {
      const k = MARKER_KINDS.find((x) => x.id === c.kind);
      items.push(
        <div key={c.id} class={`sl-row marker ${c.kind}`} style={{ top: `${i * ROW}px` }}>
          <span class="sl-kind">{k ? k.label : ''}</span> {c.label}
        </div>,
      );
      continue;
    }
    items.push(
      <div
        key={c.id}
        class={`sl-row ${live ? 'live' : ''} ${c.id === s.show.nextId ? 'next' : ''} ${sel ? 'sel' : ''} ${c.cut ? 'cut' : ''}`}
        style={{ top: `${i * ROW}px` }}
        data-id={c.id}
        title={c.cut ? 'Désactivé : le GO passe par-dessus. Double-clic : l’afficher quand même' : 'Clic : sélectionner · Double-clic : envoyer en direct'}
      >
        <span class="sl-num">
          {c.osc && c.osc.length > 0 && (
            <span class="osc-mark" title="Envoie de l’OSC quand il s’affiche">
              ↗
            </span>
          )}
          {c.review && (
            <span class="flag" title="À revoir">
              ⚑
            </span>
          )}
          {numbers.get(c.id)}
        </span>
        <span class="sl-text">{stripMarkup(c.texts[ref0] || '').replace(/\n/g, ' / ') || <span class="empty-label">vide</span>}</span>
        {c.cut ? (
          <span class="sl-tag cut-tag">désactivé</span>
        ) : (
          (c.transition || c.autoNext) && <span class="sl-tag">{[transitionLabel(c.transition), autoNextLabel(c.autoNext)].filter(Boolean).join(' · ')}</span>
        )}
      </div>,
    );
  }
  return (
    <div
      class="show-list"
      ref={ref}
      onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
      onClick={(e) => {
        const row = e.target.closest('.sl-row[data-id]');
        if (row) setState({ focus: row.dataset.id, selection: new Set([row.dataset.id]) });
      }}
      onDblClick={(e) => {
        const row = e.target.closest('.sl-row[data-id]');
        if (row) showCmd('gotoId', row.dataset.id);
      }}
    >
      <div style={{ height: `${p.cues.length * ROW}px`, position: 'relative' }}>{items}</div>
    </div>
  );
}

function Clock() {
  const [now, setNow] = useState(new Date());
  useInterval(() => setNow(new Date()), 1000);
  return <div class="clock">{now.toLocaleTimeString('fr-CH')}</div>;
}

export function StatusLights({ s, compact }) {
  const { osc, remote, midi } = s.status;
  const oscOk = osc.enabled ? (osc.listening ? 'ok' : 'err') : 'off';
  const webOk = remote.enabled ? (remote.listening ? 'ok' : 'err') : 'off';
  const midiOk = midi.error ? 'err' : midi.devices && midi.devices.length ? 'ok' : 'off';
  const ndiOutputs = s.project.outputs.filter((o) => o.send !== 'screen');
  const ndiSt = s.status.ndi || { outputs: [] };
  const ndiErr = ndiSt.error || ndiSt.outputs.map((o) => o.error).find(Boolean);
  const ndiActive = ndiSt.outputs.filter((o) => o.active);
  const ndiConn = ndiActive.reduce((n, o) => n + (o.connections || 0), 0);
  const ndiOk = ndiErr ? 'err' : ndiActive.length ? 'ok' : 'off';
  const ndiTitle = ndiErr || (ndiActive.length ? ndiActive.map((o) => `${o.name} : ${o.connections} récepteur(s)`).join('\n') : 'NDI : démarre quand les sorties sont affichées');
  // Envoi OSC : le voyant n'apparaît que si des messages sont réglés.
  const out = s.project.control.oscOut;
  const oscOutUsed = out.messages.length > 0 || s.project.cues.some((c) => c.osc && c.osc.length);
  const oscOutErr = out.destinations.map((d) => (s.status.oscOut && s.status.oscOut[d.id] && s.status.oscOut[d.id].error ? `${d.name} : ${s.status.oscOut[d.id].error}` : '')).find(Boolean);
  return (
    <div class={`status-lights ${compact ? 'compact' : ''}`} onClick={() => openModal('settings', { tab: 'control' })} title="Pilotage : cliquer pour régler">
      <span class={`light ${oscOk}`} title={osc.error || (osc.listening ? `OSC sur le port ${osc.port}` : 'OSC désactivé')}>
        OSC{!compact && osc.listening ? ` ${osc.port}` : ''}
      </span>
      <span class={`light ${midiOk}`} title={midi.error || (midi.devices && midi.devices.length ? midi.devices.join(', ') : 'Aucun appareil MIDI')}>
        MIDI{!compact && midi.devices && midi.devices.length ? ` (${midi.devices.length})` : ''}
      </span>
      {ndiOutputs.length > 0 && (
        <span class={`light ${ndiOk}`} title={ndiTitle}>
          NDI{!compact && ndiOk === 'ok' ? ` · ${ndiConn} récepteur${ndiConn > 1 ? 's' : ''}` : ''}
        </span>
      )}
      <span class={`light ${webOk}`} title={remote.error || (remote.urls || []).join('  ')}>
        Web{!compact && remote.listening ? ` · ${remote.clients || 0} connecté${remote.clients > 1 ? 's' : ''}` : ''}
      </span>
      {oscOutUsed && (
        <span
          class={`light ${oscOutErr ? 'err' : out.armed ? 'ok' : 'off'}`}
          title={oscOutErr ? `Envoi OSC : ${oscOutErr}` : out.armed ? 'Envoi OSC armé : cliquer pour les réglages' : 'Envoi OSC désarmé : rien ne part (cliquer pour les réglages)'}
          onClick={(e) => {
            e.stopPropagation();
            openModal('settings', { tab: 'oscout' });
          }}
        >
          ↗ OSC{compact ? '' : out.armed ? ' armé' : ' désarmé'}
        </span>
      )}
    </div>
  );
}

export function ShowView({ s }) {
  const p = s.project;
  const outputId = s.previewOutput && findById(p.outputs, s.previewOutput) ? s.previewOutput : p.outputs[0].id;
  const [gotoN, setGotoN] = useState('');
  const sh = s.show;
  const all = p.outputs.length > 1 && s.showAll !== false;
  const shown = findById(p.outputs, outputId);
  const mireOn = Array.isArray(sh.mire) && sh.mire.length > 0;
  const selected = s.focus ? p.cues.find((c) => c.id === s.focus && c.type === 'title') : null;
  return (
    <div class="show-view">
      <CueList s={s} />
      <div class="show-center">
        <div class="show-preview-head">
          <span class="lbl">{p.outputs.length > 1 ? 'Sorties' : 'Sortie'}</span>
          {onAir(s) && <span class="onair-pill">En direct</span>}
          {p.outputs.length > 1 && (
            <button class={`chip ${all ? 'on' : ''}`} onClick={() => setState({ showAll: true })} title="Toutes les sorties côte à côte">
              Toutes
            </button>
          )}
          {p.outputs.length > 1 &&
            p.outputs.map((o) => (
              <button
                key={o.id}
                class={`chip ${!all && o.id === outputId ? 'on' : ''}`}
                onClick={() => setState({ showAll: false, previewOutput: o.id })}
                title={`Langues : ${Array.isArray(o.langs) ? o.langs.map((id) => (findById(p.languages, id) || {}).name).join(' + ') : 'toutes'}`}
              >
                {o.name}
              </button>
            ))}
          {!s.outputsVisible && <span class="warn-pill">Sorties masquées</span>}
          {sh.blackout && <span class="black-pill">Noir</span>}
          {mireOn && <span class="warn-pill">Mire</span>}
        </div>
        {all ? (
          <Multiview s={s} />
        ) : (
          <>
            <Preview config={p} state={sh} outputId={outputId} animate className="show-preview" />
            <div class="show-out-status">
              <span>
                <b>{shown.name}</b> · {shown.width} × {shown.height} px
              </span>
              <OutputBadges o={shown} s={s} full />
            </div>
          </>
        )}
        <div class="show-cards">
          <div class="card live">
            <div class="card-head">
              {onAir(s) ? <span class="onair-pill">En direct</span> : <span>En cours</span>}
              <b>{sh.number ? `n° ${sh.number}` : '—'}</b>
              {sh.cue && (
                <button class="link" onClick={() => openModal('quickedit', { id: sh.cue.id })}>
                  Corriger
                </button>
              )}
            </div>
            <TextsBlock cue={sh.cue} project={p} big live />
            <AutoCountdown show={sh} />
          </div>
          <div class="card next">
            <div class="card-head">
              <span>Suivant</span>
              <b>{sh.nextNumber ? `n° ${sh.nextNumber}` : 'fin'}</b>
              {sh.next && (sh.next.transition || sh.next.autoNext) && (
                <span class="sl-tag">{[transitionLabel(sh.next.transition), autoNextLabel(sh.next.autoNext)].filter(Boolean).join(' · ')}</span>
              )}
            </div>
            <TextsBlock cue={sh.next} project={p} />
            <OscCueSummary cue={sh.nextId ? p.cues.find((c) => c.id === sh.nextId) : null} project={p} />
          </div>
        </div>
        {selected && selected.id !== sh.currentId && selected.id !== sh.nextId && (
          <div class="card selected-card">
            <div class="card-head">
              <span>Sélection</span>
              <button class="btn small" onClick={() => showCmd('gotoId', selected.id)}>
                Envoyer en direct
              </button>
              <button class="link" onClick={() => openModal('quickedit', { id: selected.id })}>
                Corriger
              </button>
            </div>
            <TextsBlock cue={selected} project={p} />
            <OscCueSummary cue={selected} project={p} />
          </div>
        )}
      </div>
      <div class="show-side">
        <Clock />
        <button class="go-btn" onClick={() => showCmd('go')} title="Espace, → ou Page suivante">
          GO
          <small>{sh.nextNumber ? `n° ${sh.nextNumber}` : sh.blackout ? 'rétablir' : 'fin'}</small>
        </button>
        <div class="side-row">
          <button class="btn big" onClick={() => showCmd('back')} title="← ou Page précédente">
            ◀ Précédent
          </button>
          <button class={`btn big black-btn ${sh.blackout ? 'on' : ''}`} onClick={() => showCmd('black')} title="B ou point">
            {sh.blackout ? 'Rétablir' : 'Noir'}
          </button>
        </div>
        <form
          class="goto-form"
          onSubmit={(e) => {
            e.preventDefault();
            const n = parseInt(gotoN, 10);
            if (n > 0) showCmd('goto', n);
            setGotoN('');
            e.currentTarget.querySelector('input').blur();
          }}
        >
          <input type="number" min="1" placeholder="Aller au n°" value={gotoN} onInput={(e) => setGotoN(e.target.value)} />
          <button class="btn">Aller</button>
        </form>
        <button class="btn" onClick={() => showCmd('first')}>
          Revenir au début (écran vide)
        </button>
        <div class="side-sep" />
        <label class="side-field">
          <span>Mise en page en direct</span>
          <select value={sh.layoutId || ''} onChange={(e) => showCmd('layout', e.target.value || null)}>
            <option value="">Automatique ({(findById(p.layouts, p.defaultLayout) || {}).name})</option>
            {p.layouts.map((l) => (
              <option value={l.id} key={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <label class="side-field">
          <span>Fond forcé en direct</span>
          <select value={sh.bgId || ''} onChange={(e) => showCmd('bg', e.target.value || null)}>
            <option value="">Automatique (selon le surtitre)</option>
            {p.backgrounds.map((b) => (
              <option value={b.id} key={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <div class="side-sep" />
        <RecButton s={s} big />
        <button class={`btn ${s.outputsVisible ? 'live-on' : 'primary'}`} onClick={() => window.api.invoke(s.outputsVisible ? 'outputs:hide' : 'outputs:show')}>
          {s.outputsVisible ? 'Masquer les sorties' : 'Afficher les sorties'}
        </button>
        <StatusLights s={s} />
        {s.status.remote.listening && s.status.remote.urls && (
          <div class="side-hint">
            Télécommande : <span class="mono">{s.status.remote.urls[0]}</span>
          </div>
        )}
        {state.gotoBuffer && <div class="goto-buffer">Aller au n° {state.gotoBuffer}_</div>}
      </div>
    </div>
  );
}
