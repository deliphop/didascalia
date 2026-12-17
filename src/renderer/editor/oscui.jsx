// Interface de l'envoi OSC : éditeur d'un message (réglages et panneau d'un surtitre), onglet « Envoi OSC »,
// section « OSC à l'affichage » d'un surtitre.

import { useState } from 'preact/hooks';
import { update, openModal } from './store.js';
import { setCueOsc } from './actions.js';
import { uid, numberTitles } from '../../shared/model.js';
import { OSC_EVENTS, OSC_ARG_TYPES, OSC_VARIABLES, OSC_TEMPLATES, describeOsc, oscVariables, expandTemplate } from '../../shared/oscout.js';

const numbersCache = new WeakMap();
const numbersOf = (cues) => {
  let n = numbersCache.get(cues);
  if (!n) numbersCache.set(cues, (n = numberTitles(cues)));
  return n;
};

const setOscOut = (patch, key) =>
  update((p) => ({ ...p, control: { ...p.control, oscOut: { ...p.control.oscOut, ...patch } } }), key ? { coalesce: key } : undefined);

/** Résultat d'un test : « Envoyé à Eos : /eos/cue/1/12/fire » ou l'erreur. */
function TestResult({ r }) {
  if (!r) return null;
  if (r.pending) return <span class="osc-result">Envoi…</span>;
  return r.ok ? (
    <span class="osc-result ok" title={r.args && r.args.length ? `Arguments : ${r.args.join(' · ')}` : ''}>
      ✓ Envoyé à {r.dest} : {r.address}
      {r.args && r.args.length ? ` ${r.args.join(' ')}` : ''}
    </span>
  ) : (
    <span class="osc-result err">⚠ {r.error}</span>
  );
}

/** Éditeur d'un message : destination, adresse, arguments typés, « seulement au GO », test. */
export function OscMessageEditor({ msg, destinations, onChange, onRemove, withEvent, compact }) {
  const [result, setResult] = useState(null);
  const key = (k) => `osc:${msg.id}:${k}`;
  const setArg = (i, patch, k) => onChange({ args: msg.args.map((a, j) => (j === i ? { ...a, ...patch } : a)) }, k);
  const test = async () => {
    setResult({ pending: true });
    try {
      setResult(await window.api.invoke('oscout:test', msg));
    } catch (e) {
      setResult({ ok: false, error: e.message });
    }
  };
  const destMissing = msg.dest && !destinations.some((d) => d.id === msg.dest);
  const cueRelated = !withEvent || msg.event === 'cue';
  return (
    <div class={`osc-msg ${compact ? 'compact' : ''} ${msg.enabled ? '' : 'off'}`}>
      <div class="osc-line">
        <label class="osc-on" title="Actif">
          <input type="checkbox" checked={msg.enabled} onChange={(e) => onChange({ enabled: e.target.checked })} />
        </label>
        {withEvent && (
          <select value={msg.event} onChange={(e) => onChange({ event: e.target.value })} title="Quand ce message part">
            {OSC_EVENTS.map((ev) => (
              <option value={ev.id} key={ev.id}>
                {ev.label}
              </option>
            ))}
          </select>
        )}
        <select class={destMissing || !msg.dest ? 'invalid' : ''} value={msg.dest} onChange={(e) => onChange({ dest: e.target.value })} title="Destination">
          {(!msg.dest || destMissing) && <option value={msg.dest}>Choisir une destination…</option>}
          {destinations.map((d) => (
            <option value={d.id} key={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <input
          class="osc-address"
          type="text"
          spellcheck={false}
          value={msg.address}
          placeholder="/adresse/{numero}"
          onInput={(e) => onChange({ address: e.target.value }, key('address'))}
        />
      </div>
      <div class="osc-line">
        <span class="osc-args-label">Arguments</span>
        {msg.args.map((a, i) => (
          <span class="osc-arg" key={i}>
            <select value={a.type} onChange={(e) => setArg(i, { type: e.target.value })} title="Type de l’argument">
              {OSC_ARG_TYPES.map((t) => (
                <option value={t.id} key={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <input type="text" spellcheck={false} value={a.value} placeholder="{numero}" onInput={(e) => setArg(i, { value: e.target.value }, key(`arg${i}`))} />
            <button class="osc-x" title="Retirer l’argument" onClick={() => onChange({ args: msg.args.filter((_, j) => j !== i) })}>
              ×
            </button>
          </span>
        ))}
        <button class="btn small" onClick={() => onChange({ args: [...msg.args, { type: 's', value: '' }] })} disabled={msg.args.length >= 16}>
          + argument
        </button>
      </div>
      <div class="osc-line">
        {cueRelated && (
          <label class="check osc-goonly" title="Ne part pas avec Précédent ni avec « Aller au n° »">
            <input type="checkbox" checked={msg.goOnly} onChange={(e) => onChange({ goOnly: e.target.checked })} />
            <span>Seulement au GO</span>
          </label>
        )}
        <span class="spacer" />
        <TestResult r={result} />
        <button class="btn small" onClick={test} title="Envoie ce message tout de suite, avec le surtitre affiché en ce moment (même désarmé)">
          Tester
        </button>
        <button class="btn small danger-text" onClick={onRemove}>
          Supprimer
        </button>
      </div>
    </div>
  );
}

function TemplatePicker({ label, templates, onPick, disabled }) {
  return (
    <select
      class="osc-add"
      value=""
      disabled={disabled}
      onChange={(e) => {
        const t = templates.find((x) => x.id === e.target.value);
        e.target.value = '';
        if (t) onPick(t);
      }}
    >
      <option value="">{label}</option>
      {templates.map((t) => (
        <option value={t.id} key={t.id}>
          {t.label}
        </option>
      ))}
    </select>
  );
}

const fmtTime = (ms) => new Date(ms).toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Onglet Réglages › Envoi OSC. */
export function OscOutTab({ s }) {
  const p = s.project;
  const out = p.control.oscOut;
  const st = (s.status && s.status.oscOut) || {};
  const setDest = (id, patch, key) => setOscOut({ destinations: out.destinations.map((d) => (d.id === id ? { ...d, ...patch } : d)) }, key);
  const setMsg = (id, patch, key) => setOscOut({ messages: out.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) }, key);
  const cueCount = p.cues.reduce((n, c) => n + (c.osc && c.osc.length ? 1 : 0), 0);
  const removeDest = (d) => {
    const used = out.messages.filter((m) => m.dest === d.id).length + p.cues.reduce((n, c) => n + (c.osc || []).filter((m) => m.dest === d.id).length, 0);
    if (used && !window.confirm(`${used} message${used > 1 ? 's utilisent' : ' utilise'} « ${d.name} ». Ils resteront, sans destination, jusqu’à ce que vous en choisissiez une autre. Supprimer la destination ?`)) return;
    setOscOut({ destinations: out.destinations.filter((x) => x.id !== d.id) });
  };
  return (
    <div class="tab">
      <div class={`arm-box ${out.armed ? 'armed' : ''}`}>
        <label class="arm-switch">
          <input type="checkbox" checked={out.armed} onChange={(e) => setOscOut({ armed: e.target.checked })} />
          <b>{out.armed ? 'Envoi armé' : 'Envoi désarmé'}</b>
        </label>
        <span class="hint">
          {out.armed
            ? 'Les messages partent à chaque action de la régie : GO, Précédent, Aller au n°, noir, suivant automatique. Désarmez pendant les répétitions si vous sautez dans le texte.'
            : 'Aucun message ne part, sauf les tests. Armez l’envoi pour les filages et le spectacle.'}
        </span>
      </div>

      <h3>Destinations</h3>
      <p class="hint">
        Une console (Eos), un logiciel (QLab, Ableton avec AbletonOSC), ou Companion pour relayer vers plusieurs machines. L’UDP ne confirme pas la réception :
        l’état indique seulement si le message est parti.
      </p>
      {out.destinations.length > 0 && (
        <table class="set-table osc-dests">
          <thead>
            <tr>
              <th>Nom</th>
              <th>Adresse IP</th>
              <th>Port</th>
              <th>Active</th>
              <th>État</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {out.destinations.map((d) => {
              const ds = st[d.id];
              return (
                <tr key={d.id}>
                  <td>
                    <input type="text" value={d.name} onInput={(e) => setDest(d.id, { name: e.target.value }, `dst:${d.id}:name`)} style={{ width: '130px' }} />
                  </td>
                  <td>
                    <input type="text" spellcheck={false} value={d.host} placeholder="192.168.1.20" onInput={(e) => setDest(d.id, { host: e.target.value.trim() }, `dst:${d.id}:host`)} style={{ width: '140px' }} />
                  </td>
                  <td>
                    <input
                      type="number"
                      min="1"
                      max="65535"
                      value={d.port || ''}
                      placeholder="8000"
                      onInput={(e) => setDest(d.id, { port: Math.max(0, Math.min(65535, Math.round(Number(e.target.value) || 0))) }, `dst:${d.id}:port`)}
                      style={{ width: '80px' }}
                    />
                  </td>
                  <td>
                    <input type="checkbox" checked={d.enabled} onChange={(e) => setDest(d.id, { enabled: e.target.checked })} />
                  </td>
                  <td class="osc-state">
                    {!d.host || !d.port ? (
                      <span class="status-text err">adresse ou port manquant</span>
                    ) : ds && ds.error ? (
                      <span class="status-text err">{ds.error}</span>
                    ) : ds ? (
                      <span class="status-text ok">
                        {ds.count} envoi{ds.count > 1 ? 's' : ''}, dernier à {fmtTime(ds.at)}
                      </span>
                    ) : (
                      <span class="status-text">rien d’envoyé</span>
                    )}
                  </td>
                  <td class="row-actions">
                    <button class="btn small danger-text" onClick={() => removeDest(d)}>
                      Supprimer
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <button
        class="btn small"
        onClick={() => setOscOut({ destinations: [...out.destinations, { id: uid('dst'), name: `Destination ${out.destinations.length + 1}`, host: '', port: 0, enabled: true }] })}
      >
        + Ajouter une destination
      </button>

      <h3>Messages des événements</h3>
      <p class="hint">Ils partent à chaque événement choisi, quel que soit le surtitre. Pour un message propre à un surtitre : panneau de droite de l’éditeur.</p>
      <div class="osc-list">
        {out.messages.map((m) => (
          <OscMessageEditor
            key={m.id}
            msg={m}
            destinations={out.destinations}
            withEvent
            onChange={(patch, key) => setMsg(m.id, patch, key)}
            onRemove={() => setOscOut({ messages: out.messages.filter((x) => x.id !== m.id) })}
          />
        ))}
      </div>
      <TemplatePicker
        label="+ Ajouter un message…"
        templates={OSC_TEMPLATES}
        onPick={(t) =>
          setOscOut({
            messages: [
              ...out.messages,
              { id: uid('osc'), enabled: true, event: 'cue', dest: (out.destinations[0] || {}).id || '', address: t.address, args: t.args.map((a) => ({ ...a })), goOnly: false },
            ],
          })
        }
      />
      {cueCount > 0 && (
        <p class="hint">
          {cueCount} surtitre{cueCount > 1 ? 's envoient' : ' envoie'} aussi {cueCount > 1 ? 'leurs propres messages' : 'son propre message'} (repère ↗ dans le tableau).
        </p>
      )}

      <h3>Variables</h3>
      <table class="set-table osc-vars">
        <tbody>
          {OSC_VARIABLES.map(([v, d]) => (
            <tr key={v}>
              <td>
                <code>{v}</code>
              </td>
              <td>{d}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="hint">Dans l’adresse ou dans un argument : par exemple /eos/cue/1/{'{numero}'}/fire lance le cue d’Eos qui porte le numéro du surtitre.</p>
    </div>
  );
}

const CUE_TEMPLATES = OSC_TEMPLATES.filter((t) => ['blank', 'eos-cue', 'qlab-cue', 'companion-press', 'companion-var'].includes(t.id));

/** Panneau de droite de l'éditeur : messages qui partent quand ce surtitre s'affiche. */
export function OscCueSection({ cue, project }) {
  const out = project.control.oscOut;
  const list = cue.osc || [];
  const set = (next, key) => setCueOsc(cue.id, next, key);
  return (
    <div class="sb-osc">
      <div class="sb-osc-head">
        <span>OSC à l’affichage</span>
        {list.length > 0 && !out.armed && (
          <button class="link warn-link" onClick={() => openModal('settings', { tab: 'oscout' })} title="Réglages › Envoi OSC">
            envoi désarmé
          </button>
        )}
      </div>
      {list.map((m) => (
        <OscMessageEditor
          key={m.id}
          msg={m}
          destinations={out.destinations}
          compact
          onChange={(patch, key) => set(list.map((x) => (x.id === m.id ? { ...x, ...patch } : x)), key)}
          onRemove={() => set(list.filter((x) => x.id !== m.id))}
        />
      ))}
      {out.destinations.length ? (
        <TemplatePicker
          label={list.length ? '+ Ajouter un message…' : '+ Envoyer de l’OSC quand ce surtitre s’affiche…'}
          templates={CUE_TEMPLATES}
          onPick={(t) => set([...list, { id: uid('osc'), enabled: true, dest: out.destinations[0].id, address: t.address, args: t.args.map((a) => ({ ...a })), goOnly: false }])}
        />
      ) : (
        <p class="hint sb-osc-hint">
          Pour envoyer de l’OSC quand ce surtitre s’affiche, ajoutez d’abord une destination dans{' '}
          <button class="link" onClick={() => openModal('settings', { tab: 'oscout' })}>
            Réglages › Envoi OSC
          </button>
          .
        </p>
      )}
    </div>
  );
}

/** Messages d'un surtitre, en une ligne chacun (régie). */
export function OscCueSummary({ cue, project }) {
  const list = ((cue && cue.osc) || []).filter((m) => m.enabled);
  if (!list.length) return null;
  const armed = project.control.oscOut.armed;
  // Variables remplacées comme elles le seront quand ce surtitre s'affichera (numéro, textes…)
  const vars = oscVariables(project, { currentId: cue.id, number: numbersOf(project.cues).get(cue.id), blackout: false, total: numbersOf(project.cues).size });
  const show = (m) => describeOsc(project, { ...m, address: expandTemplate(m.address, vars), args: m.args.map((a) => ({ ...a, value: expandTemplate(a.value, vars) })) });
  return (
    <div class={`osc-summary ${armed ? '' : 'disarmed'}`} title={armed ? 'Partira quand ce surtitre s’affichera' : 'Envoi désarmé : ne partira pas'}>
      {list.slice(0, 3).map((m) => (
        <div key={m.id}>
          ↗ {show(m)}
          {m.goOnly ? ' (au GO)' : ''}
        </div>
      ))}
      {list.length > 3 && <div>↗ … et {list.length - 3} autre{list.length - 3 > 1 ? 's' : ''}</div>}
      {!armed && <div class="osc-disarmed">envoi désarmé</div>}
    </div>
  );
}
