// Télécommande web (téléphone, tablette, ordinateur sur le réseau local).
const $ = (id) => document.getElementById(id);
let ws = null;
let pin = localStorage.getItem('didascalia-pin') || localStorage.getItem('surtitreur-pin') || '';

function renderTexts(el, list) {
  el.replaceChildren();
  const items = (list || []).filter((x) => x.text.trim());
  if (!items.length) {
    const d = document.createElement('div');
    d.className = 'empty';
    d.textContent = '—';
    el.append(d);
    return;
  }
  for (const x of items) {
    const d = document.createElement('div');
    d.className = 't';
    const s = document.createElement('small');
    s.textContent = x.name;
    d.append(s, document.createTextNode(x.text));
    el.append(d);
  }
}

function render(st) {
  $('title').textContent = st.title || 'didascalia';
  $('num').textContent = st.number ? `n° ${st.number} / ${st.total}` : `— / ${st.total}`;
  $('nextnum').textContent = st.nextNumber ? `n° ${st.nextNumber}` : '';
  $('black').hidden = !st.blackout;
  // Tungstène seulement quand le public voit le surtitre (sorties affichées, pas au noir).
  $('currentPanel').classList.toggle('on-air', !!st.onAir);
  $('curLabel').textContent = st.onAir ? 'En direct' : 'En cours';
  $('blackBtn').classList.toggle('on', !!st.blackout);
  renderTexts($('current'), st.current);
  renderTexts($('next'), st.next);
}

function send(cmd, arg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'cmd', cmd, arg }));
  if (navigator.vibrate) navigator.vibrate(15);
}

function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onopen = () => {
    $('conn').textContent = 'Connecté';
    $('conn').className = 'conn on';
  };
  ws.onclose = () => {
    $('conn').textContent = 'Déconnecté';
    $('conn').className = 'conn off';
    setTimeout(connect, 1500);
  };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'hello' && msg.needPin) {
      if (pin) ws.send(JSON.stringify({ type: 'auth', pin }));
      else $('pin').hidden = false;
    } else if (msg.type === 'auth') {
      if (msg.ok) {
        $('pin').hidden = true;
        localStorage.setItem('didascalia-pin', pin);
      } else {
        $('pin').hidden = false;
        $('pinErr').textContent = pin ? 'Code incorrect' : '';
      }
    } else if (msg.type === 'state') render(msg.state);
  };
}

$('go').addEventListener('click', () => send('go'));
$('back').addEventListener('click', () => send('back'));
$('blackBtn').addEventListener('click', () => send('black'));
$('gotoForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const n = parseInt($('gotoNum').value, 10);
  if (n > 0) send('goto', n);
  $('gotoNum').value = '';
  $('gotoNum').blur();
});
$('pinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  pin = $('pinInput').value.trim();
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'auth', pin }));
});
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space' || e.code === 'ArrowRight' || e.code === 'PageDown') {
    e.preventDefault();
    send('go');
  } else if (e.code === 'ArrowLeft' || e.code === 'PageUp') send('back');
  else if (e.code === 'KeyB' || e.code === 'Period') send('black');
});
connect();
