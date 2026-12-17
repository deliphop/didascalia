// OSC (Open Sound Control) sur UDP : réception des commandes (QLab, Millumin,
// TouchOSC…) et renvoi optionnel de l'état. Codec minimal conforme à OSC 1.0.

import dgram from 'node:dgram';

function readString(buf, off) {
  let end = off;
  while (end < buf.length && buf[end] !== 0) end++;
  const s = buf.toString('utf8', off, end);
  return [s, (end + 4) & ~3];
}

function decodeMessage(buf) {
  let [address, off] = readString(buf, 0);
  if (!address.startsWith('/')) throw new Error('Adresse OSC invalide');
  const args = [];
  if (off >= buf.length) return { address, args };
  let tags;
  [tags, off] = readString(buf, off);
  if (!tags.startsWith(',')) return { address, args };
  for (const t of tags.slice(1)) {
    switch (t) {
      case 'i':
        args.push(buf.readInt32BE(off));
        off += 4;
        break;
      case 'f':
        args.push(buf.readFloatBE(off));
        off += 4;
        break;
      case 'd':
        args.push(buf.readDoubleBE(off));
        off += 8;
        break;
      case 'h':
        args.push(Number(buf.readBigInt64BE(off)));
        off += 8;
        break;
      case 's':
      case 'S': {
        let s;
        [s, off] = readString(buf, off);
        args.push(s);
        break;
      }
      case 'b': {
        const n = buf.readInt32BE(off);
        off += 4;
        args.push(buf.subarray(off, off + n));
        off += (n + 3) & ~3;
        break;
      }
      case 'T':
        args.push(true);
        break;
      case 'F':
        args.push(false);
        break;
      case 'N':
        args.push(null);
        break;
      case 'I':
        args.push(true);
        break;
      case 't':
        off += 8;
        break;
      case 'c':
      case 'r':
      case 'm':
        args.push(buf.readInt32BE(off));
        off += 4;
        break;
      default:
        return { address, args }; // type inconnu : on garde ce qui a été lu
    }
  }
  return { address, args };
}

/** Décode un paquet OSC (message ou bundle) en liste de messages. */
export function decodePacket(buf) {
  if (buf.length >= 16 && buf.toString('ascii', 0, 8) === '#bundle\0') {
    const out = [];
    let off = 16;
    while (off + 4 <= buf.length) {
      const size = buf.readInt32BE(off);
      off += 4;
      if (size <= 0 || off + size > buf.length) break;
      out.push(...decodePacket(buf.subarray(off, off + size)));
      off += size;
    }
    return out;
  }
  return [decodeMessage(buf)];
}

function padString(s) {
  const b = Buffer.from(s + '\0', 'utf8');
  const pad = (4 - (b.length % 4)) % 4;
  return Buffer.concat([b, Buffer.alloc(pad)]);
}

/**
 * Encode un message OSC. Un argument typé { type: 'i' | 'f' | 's', value } part dans ce type ;
 * sinon les nombres entiers partent en « i », les autres en « f ».
 */
export function encodeMessage(address, args = []) {
  let tags = ',';
  const parts = [];
  for (const raw of args) {
    let a = raw;
    if (raw && typeof raw === 'object' && !Buffer.isBuffer(raw) && 'type' in raw) {
      if (raw.type === 'i') {
        const n = Math.round(Number(raw.value));
        tags += 'i';
        const b = Buffer.alloc(4);
        b.writeInt32BE(Number.isFinite(n) ? Math.max(-2147483648, Math.min(2147483647, n)) : 0);
        parts.push(b);
        continue;
      }
      if (raw.type === 'f') {
        const n = Number(raw.value);
        tags += 'f';
        const b = Buffer.alloc(4);
        b.writeFloatBE(Number.isFinite(n) ? n : 0);
        parts.push(b);
        continue;
      }
      a = String(raw.value ?? '');
    }
    if (typeof a === 'number' && Number.isInteger(a)) {
      tags += 'i';
      const b = Buffer.alloc(4);
      b.writeInt32BE(a);
      parts.push(b);
    } else if (typeof a === 'number') {
      tags += 'f';
      const b = Buffer.alloc(4);
      b.writeFloatBE(a);
      parts.push(b);
    } else if (typeof a === 'boolean') {
      tags += a ? 'T' : 'F';
    } else {
      tags += 's';
      parts.push(padString(String(a ?? '')));
    }
  }
  return Buffer.concat([padString(address), padString(tags), ...parts]);
}

export class OscServer {
  constructor(onMessage) {
    this.onMessage = onMessage;
    this.socket = null;
    this.sender = null;
    this.status = { enabled: false, listening: false, port: 0, error: '', lastMessage: '' };
    this.onStatus = () => {};
  }

  start(port) {
    this.stop();
    this.status = { enabled: true, listening: false, port, error: '', lastMessage: '' };
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    this.socket = sock;
    sock.on('message', (buf, rinfo) => {
      let msgs;
      try {
        msgs = decodePacket(buf);
      } catch {
        return;
      }
      for (const m of msgs) {
        this.status.lastMessage = `${m.address} ${m.args.map((a) => JSON.stringify(a)).join(' ')}`.trim();
        try {
          this.onMessage(m, rinfo);
        } catch (e) {
          console.error('OSC', e);
        }
      }
      this.onStatus(this.status);
    });
    sock.on('error', (err) => {
      this.status.listening = false;
      this.status.error =
        err.code === 'EADDRINUSE' ? `Le port ${port} est déjà utilisé par un autre logiciel.` : String(err.message || err);
      this.onStatus(this.status);
      try {
        sock.close();
      } catch {}
      if (this.socket === sock) this.socket = null;
    });
    sock.on('listening', () => {
      this.status.listening = true;
      this.onStatus(this.status);
    });
    try {
      sock.bind(port, '0.0.0.0');
    } catch (e) {
      this.status.error = String(e.message || e);
      this.onStatus(this.status);
    }
  }

  stop() {
    if (this.socket) {
      try {
        this.socket.close();
      } catch {}
      this.socket = null;
    }
    this.status = { ...this.status, enabled: false, listening: false };
  }

  /** Envoie un message. done(erreur) est appelé quand le paquet est parti, ou ne peut pas partir. */
  send(host, port, address, args, done = () => {}) {
    if (!host || !port) return done(new Error('destination incomplète'));
    if (!this.sender) {
      this.sender = dgram.createSocket('udp4');
      this.sender.on('error', () => {});
    }
    try {
      const buf = encodeMessage(address, args);
      this.sender.send(buf, Number(port), host, (err) => done(err || null));
    } catch (err) {
      done(err);
    }
  }
}

/**
 * Traduit un message OSC en commande. Préfixes acceptés : /didascalia/…, /surtitreur/… (ancien nom), /surtitres/… ou aucun.
 * Renvoie { cmd, arg } ou null.
 */
export function oscToCommand({ address, args }) {
  const parts = address.split('/').filter(Boolean).map((p) => p.toLowerCase());
  if (!parts.length) return null;
  if (['didascalia', 'surtitreur', 'surtitres', 'surtitre'].includes(parts[0])) parts.shift();
  if (!parts.length) return null;
  let [cmd, sub] = parts;
  let a0 = args.length ? args[0] : undefined;
  // /didascalia/goto/12 : le numéro peut être dans l'adresse.
  if (sub !== undefined && a0 === undefined && /^\d+$/.test(sub)) a0 = Number(sub);
  // Les boutons de TouchOSC envoient 1 à l'appui et 0 au relâchement : on ignore le relâchement.
  const released = a0 === 0 || a0 === false;
  switch (cmd) {
    case 'go':
    case 'next':
    case 'suivant':
      return released ? null : { cmd: 'go' };
    case 'back':
    case 'prev':
    case 'previous':
    case 'precedent':
      return released ? null : { cmd: 'back' };
    case 'goto':
    case 'cue':
      return a0 === undefined || a0 === null ? null : { cmd: 'goto', arg: Number(a0) };
    case 'black':
    case 'noir':
      if (sub === 'toggle') return released ? null : { cmd: 'black' };
      if (a0 === undefined) return { cmd: 'black' };
      return { cmd: 'black', arg: !released };
    case 'blacktoggle':
      return released ? null : { cmd: 'black' };
    case 'first':
    case 'reset':
    case 'debut':
      return released ? null : { cmd: 'first' };
    case 'revoir':
    case 'review':
    case 'flag':
      // Marque « à revoir » le surtitre en cours (pendant un filage).
      return released ? null : { cmd: 'review' };
    case 'rec':
      if (sub === 'toggle') return released ? null : { cmd: 'rec' };
      if (a0 === undefined) return { cmd: 'rec' };
      return { cmd: 'rec', arg: !released };
    case 'layout':
    case 'miseenpage':
      return { cmd: 'layout', arg: a0 === undefined ? null : a0 };
    case 'bg':
    case 'fond':
      return { cmd: 'bg', arg: a0 === undefined ? null : a0 };
    default:
      return null;
  }
}
