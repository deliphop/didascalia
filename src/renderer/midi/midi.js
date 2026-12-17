// Fenêtre invisible qui écoute les appareils MIDI (API Web MIDI, sans pilote à installer)
// et transmet les messages au processus principal.
let access = null;

function report(error = '') {
  const devices = access ? [...access.inputs.values()].map((i) => i.name) : [];
  window.api.send('midi:devices', { devices, error });
}

function attach() {
  for (const input of access.inputs.values()) {
    input.onmidimessage = (e) => {
      const [status, data1 = 0, data2 = 0] = e.data;
      if (status >= 0xf0) return; // messages système (horloge, etc.) ignorés
      window.api.send('midi:message', { device: input.name, status, data1, data2 });
    };
  }
}

async function start() {
  if (!navigator.requestMIDIAccess) {
    report('MIDI non disponible sur cet ordinateur.');
    return;
  }
  try {
    access = await navigator.requestMIDIAccess({ sysex: false });
    attach();
    report();
    access.onstatechange = () => {
      attach();
      report();
    };
  } catch (e) {
    report(`Accès MIDI refusé : ${e.message || e}`);
    setTimeout(start, 5000);
  }
}
start();
