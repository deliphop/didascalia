// Mises à jour : bandeau discret (mode Édition seulement) et fenêtre « Mises à jour ».
// Rien n'est téléchargé ni installé sans un clic ; l'installation attend que les sorties soient masquées.
import { useState } from 'preact/hooks';
import { state, setState, closeModal, toast } from './store.js';
import { Modal, Check } from './ui.jsx';

/** États qui méritent le bandeau : une version plus récente existe. */
const BANNER = ['available', 'downloading', 'ready', 'installing'];

export function initUpdates() {
  window.api
    .invoke('update:state')
    .then((u) => setState({ update: u }))
    .catch(() => {});
  return window.api.on('update:status', (u) => setState({ update: u }));
}

/** Ouvre la fenêtre des mises à jour ; check : lance une recherche (menu « Rechercher une mise à jour… »). */
export function openUpdate(check) {
  if (state.mode !== 'edit') {
    toast('Passez en mode Édition pour les mises à jour (⌘1 / Ctrl+1).', 'warn');
    return;
  }
  setState({ modal: { type: 'update' } });
  const u = state.update;
  if (check && u && u.configured && !['checking', 'downloading', 'ready', 'installing'].includes(u.status)) {
    window.api.invoke('update:check').catch(() => {});
  }
}

const mo = (n) => `${Math.max(1, Math.round((n || 0) / 1e6))} Mo`;
function dateFr(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return '';
  return new Date(`${d}T12:00:00`).toLocaleDateString('fr-CH', { day: 'numeric', month: 'long', year: 'numeric' });
}
const dismiss = (version) => window.api.invoke('update:settings', { dismissed: version }).catch(() => {});

export function UpdateBanner({ s }) {
  const u = s.update;
  if (!u || s.mode !== 'edit' || !BANNER.includes(u.status) || !u.latest) return null;
  if (u.status === 'available' && u.dismissed === u.latest) return null;
  if (s.modal && s.modal.type === 'update') return null;
  const pct = u.size ? Math.min(100, Math.round((u.received / u.size) * 100)) : 0;
  const text = {
    available: (
      <>
        <b>Didascalia {u.latest}</b> est disponible (vous avez la {u.current}).
      </>
    ),
    downloading: (
      <>
        Téléchargement de <b>Didascalia {u.latest}</b>… {u.size ? `${pct} %` : mo(u.received)}
      </>
    ),
    ready: (
      <>
        <b>Didascalia {u.latest}</b> est téléchargée et vérifiée, prête à installer.
      </>
    ),
    installing: (
      <>
        Installation de <b>Didascalia {u.latest}</b>…
      </>
    ),
  }[u.status];
  return (
    <div class="update-banner" role="status">
      <span class="ub-dot" aria-hidden="true" />
      <span class="ub-text">{text}</span>
      <button class="btn small primary" onClick={() => openUpdate(false)}>
        {u.status === 'available' ? 'Voir les nouveautés' : u.status === 'ready' ? 'Installer…' : 'Voir'}
      </button>
      {u.status === 'available' && (
        <button class="btn small" title="Ne plus signaler cette version (le menu Aide permet toujours de l’installer)" onClick={() => dismiss(u.latest)}>
          Plus tard
        </button>
      )}
    </div>
  );
}

export function UpdateModal({ s }) {
  const u = s.update || { status: 'disabled' };
  const [busy, setBusy] = useState(false);
  const newer = u.latest && ['available', 'downloading', 'ready', 'installing', 'simulated'].includes(u.status);
  const check = () => window.api.invoke('update:check').catch(() => {});
  const download = () => window.api.invoke('update:download').catch(() => {});
  const cancel = () => window.api.invoke('update:cancel').catch(() => {});
  const install = async () => {
    setBusy(true);
    try {
      const r = await window.api.invoke('update:install');
      if (r && r.error) toast(r.error, 'warn', 9000);
    } finally {
      setBusy(false);
    }
  };
  const blocked = s.outputsVisible
    ? 'Masquez les sorties pour installer : la mise à jour ferme et relance Didascalia.'
    : s.rec && s.rec.recording
      ? 'Arrêtez l’enregistrement REC pour installer.'
      : '';
  const blockedDownload = s.outputsVisible
    ? 'Masquez les sorties pour télécharger : pas de gros téléchargement pendant que les surtitres sont à l’écran.'
    : s.rec && s.rec.recording
      ? 'Arrêtez l’enregistrement REC pour télécharger.'
      : '';
  const how = {
    darwin: 'Didascalia se ferme, remplace l’application par la nouvelle version (l’ancienne est gardée de côté) et se relance. macOS peut redemander l’autorisation du réseau local (OSC, NDI).',
    win32: 'Didascalia se ferme, l’installateur s’exécute sans fenêtre puis relance Didascalia.',
    linux: 'Le système demande le mot de passe administrateur pour installer le paquet, puis Didascalia se relance.',
  }[u.platform] || '';
  const pct = u.size ? Math.min(100, Math.round((u.received / u.size) * 100)) : 0;

  let status;
  let action = null;
  switch (u.status) {
    case 'disabled':
      status = (
        <p>
          Cette copie de Didascalia ne peut pas se mettre à jour d’elle-même : elle n’a pas été construite par GitHub (adresse du dépôt ou clé de
          signature absentes). Installez les nouvelles versions à la main.
        </p>
      );
      break;
    case 'idle':
      status = <p>Pas encore de recherche depuis le démarrage.</p>;
      break;
    case 'checking':
      status = <p class="upd-wait">Recherche en cours…</p>;
      break;
    case 'none':
      status = u.error ? <p class="upd-error">{u.error}</p> : <p class="upd-ok">✓ Didascalia est à jour.</p>;
      break;
    case 'error':
      status = <p class="upd-error">{u.error}</p>;
      action = u.file ? (
        <button class="btn primary" disabled={!!blockedDownload} onClick={download}>
          Réessayer le téléchargement
        </button>
      ) : null;
      break;
    case 'available':
      status = (
        <>
          <p>
            <b>Didascalia {u.latest}</b> est disponible.
          </p>
          {blockedDownload && <p class="upd-blocked">{blockedDownload}</p>}
        </>
      );
      action = (
        <button class="btn primary" disabled={!!blockedDownload} onClick={download}>
          Télécharger{u.size ? ` (${mo(u.size)})` : ''}
        </button>
      );
      break;
    case 'downloading':
      status = (
        <div class="upd-progress">
          <div class="upd-bar">
            <span style={{ width: `${pct}%` }} />
          </div>
          <span class="hint">
            {mo(u.received)}
            {u.size ? ` sur ${mo(u.size)}` : ''}
          </span>
        </div>
      );
      action = (
        <button class="btn" onClick={cancel}>
          Annuler le téléchargement
        </button>
      );
      break;
    case 'ready':
      status = (
        <>
          <p class="upd-ok">✓ Téléchargée et vérifiée : la signature de Didascalia est valide.</p>
          {u.error && <p class="upd-error">{u.error}</p>}
          <p class="hint">{how}</p>
          {blocked && <p class="upd-blocked">{blocked}</p>}
        </>
      );
      action = (
        <button class="btn primary" disabled={!!blocked || busy} onClick={install}>
          Installer et redémarrer
        </button>
      );
      break;
    case 'installing':
      status = <p class="upd-wait">Installation en cours… Didascalia va se fermer puis se relancer.</p>;
      break;
    case 'simulated':
      status = <p class="upd-ok">Installation simulée (mode test) : rien n’a été remplacé.</p>;
      break;
    default:
      status = null;
  }

  return (
    <Modal
      title="Mises à jour"
      onClose={closeModal}
      className="update-modal"
      footer={
        <>
          {u.configured && (
            <button class="btn" disabled={['checking', 'downloading', 'installing'].includes(u.status)} onClick={check}>
              Rechercher maintenant
            </button>
          )}
          <span class="spacer" />
          {action}
          <button class="btn" onClick={closeModal}>
            Fermer
          </button>
        </>
      }
    >
      <dl class="upd-versions">
        <dt>Version installée</dt>
        <dd>{u.current}</dd>
        {u.latest && (
          <>
            <dt>Dernière version publiée</dt>
            <dd>
              {u.latest}
              {dateFr(u.date) && <span class="hint"> · {dateFr(u.date)}</span>}
            </dd>
          </>
        )}
      </dl>
      <div class="upd-status">{status}</div>
      {u.checkedAt && u.status !== 'checking' && (
        <p class="hint upd-when">
          Dernière recherche : {new Date(u.checkedAt).toLocaleString('fr-CH', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
        </p>
      )}
      {newer && u.notes && (
        <>
          <h3>Nouveautés de la {u.latest}</h3>
          <div class="upd-notes">{u.notes}</div>
        </>
      )}
      {u.configured && (
        <div class="upd-auto">
          <Check checked={u.auto} onChange={(v) => window.api.invoke('update:settings', { auto: v })}>
            Rechercher les mises à jour automatiquement (au démarrage, puis toutes les 6 heures)
          </Check>
          <p class="hint">
            La recherche ne télécharge que la liste des versions. Rien n’est téléchargé ni installé sans votre clic, et chaque fichier est vérifié avec la
            signature de Didascalia avant l’installation.
          </p>
        </div>
      )}
    </Modal>
  );
}
