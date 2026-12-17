// BLAKE2b-512 (RFC 7693) en JavaScript pur.
// Les signatures minisign hachent le fichier avec BLAKE2b, mais le Node d'Electron (BoringSSL) ne le propose pas :
// crypto.createHash('blake2b512') y échoue. Cette version est comparée à celle d'OpenSSL dans les tests.
// Les mots de 64 bits sont rangés en deux moitiés de 32 bits (basse, haute).

const IV = new Uint32Array([
  0xf3bcc908, 0x6a09e667, 0x84caa73b, 0xbb67ae85, 0xfe94f82b, 0x3c6ef372, 0x5f1d36f1, 0xa54ff53a,
  0xade682d1, 0x510e527f, 0x2b3e6c1f, 0x9b05688c, 0xfb41bd6b, 0x1f83d9ab, 0x137e2179, 0x5be0cd19,
]);

// Permutations des 12 tours (les tours 10 et 11 reprennent les deux premières), multipliées par 2 :
// indices dans le tableau des demi-mots du bloc.
const SIGMA = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
  14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3,
  11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4,
  7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8,
  9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13,
  2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9,
  12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11,
  13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10,
  6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5,
  10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0,
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
  14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3,
].map((x) => x * 2);

const v = new Uint32Array(32);
const m = new Uint32Array(32);

// v[a] += v[b] (64 bits)
function add64(a, b) {
  const lo = v[a] + v[b];
  v[a + 1] = v[a + 1] + v[b + 1] + (lo > 0xffffffff ? 1 : 0);
  v[a] = lo;
}
// v[a] += m[x] (64 bits)
function add64m(a, x) {
  const lo = v[a] + m[x];
  v[a + 1] = v[a + 1] + m[x + 1] + (lo > 0xffffffff ? 1 : 0);
  v[a] = lo;
}

function G(a, b, c, d, x, y) {
  add64(a, b);
  add64m(a, x);
  // d = (d ^ a) >>> 32
  let lo = v[d] ^ v[a];
  let hi = v[d + 1] ^ v[a + 1];
  v[d] = hi;
  v[d + 1] = lo;
  add64(c, d);
  // b = (b ^ c) >>> 24
  lo = v[b] ^ v[c];
  hi = v[b + 1] ^ v[c + 1];
  v[b] = (lo >>> 24) ^ (hi << 8);
  v[b + 1] = (hi >>> 24) ^ (lo << 8);
  add64(a, b);
  add64m(a, y);
  // d = (d ^ a) >>> 16
  lo = v[d] ^ v[a];
  hi = v[d + 1] ^ v[a + 1];
  v[d] = (lo >>> 16) ^ (hi << 16);
  v[d + 1] = (hi >>> 16) ^ (lo << 16);
  add64(c, d);
  // b = (b ^ c) >>> 63
  lo = v[b] ^ v[c];
  hi = v[b + 1] ^ v[c + 1];
  v[b] = (hi >>> 31) ^ (lo << 1);
  v[b + 1] = (lo >>> 31) ^ (hi << 1);
}

function compress(h, block, t, last) {
  for (let i = 0; i < 16; i++) {
    v[i] = h[i];
    v[i + 16] = IV[i];
  }
  v[24] ^= t >>> 0;
  v[25] ^= Math.floor(t / 0x100000000);
  if (last) {
    v[28] = ~v[28];
    v[29] = ~v[29];
  }
  for (let i = 0; i < 32; i++) {
    const j = i * 4;
    m[i] = block[j] | (block[j + 1] << 8) | (block[j + 2] << 16) | (block[j + 3] << 24);
  }
  for (let r = 0; r < 192; r += 16) {
    G(0, 8, 16, 24, SIGMA[r], SIGMA[r + 1]);
    G(2, 10, 18, 26, SIGMA[r + 2], SIGMA[r + 3]);
    G(4, 12, 20, 28, SIGMA[r + 4], SIGMA[r + 5]);
    G(6, 14, 22, 30, SIGMA[r + 6], SIGMA[r + 7]);
    G(0, 10, 20, 30, SIGMA[r + 8], SIGMA[r + 9]);
    G(2, 12, 22, 24, SIGMA[r + 10], SIGMA[r + 11]);
    G(4, 14, 16, 26, SIGMA[r + 12], SIGMA[r + 13]);
    G(6, 8, 18, 28, SIGMA[r + 14], SIGMA[r + 15]);
  }
  for (let i = 0; i < 16; i++) h[i] = h[i] ^ v[i] ^ v[i + 16];
}

/** Hachage BLAKE2b-512 par morceaux : update(données)… puis digest() → Buffer de 64 octets. */
export class Blake2b512 {
  constructor() {
    this.h = new Uint32Array(IV);
    this.h[0] ^= 0x01010040; // 64 octets de sortie, sans clé
    this.b = new Uint8Array(128);
    this.c = 0; // octets en attente dans le bloc
    this.t = 0; // octets déjà comprimés
    this.done = false;
  }

  update(data) {
    if (this.done) throw new Error('BLAKE2b : hachage déjà terminé');
    const d = data instanceof Uint8Array ? data : Buffer.from(data);
    let i = 0;
    while (i < d.length) {
      // Le dernier bloc est comprimé à part (drapeau « dernier ») : on ne comprime un bloc plein que s'il en vient un autre.
      if (this.c === 128) {
        this.t += 128;
        compress(this.h, this.b, this.t, false);
        this.c = 0;
      }
      const take = Math.min(128 - this.c, d.length - i);
      this.b.set(d.subarray(i, i + take), this.c);
      this.c += take;
      i += take;
    }
    return this;
  }

  digest() {
    if (this.done) throw new Error('BLAKE2b : hachage déjà terminé');
    this.done = true;
    this.t += this.c;
    this.b.fill(0, this.c);
    compress(this.h, this.b, this.t, true);
    const out = Buffer.alloc(64);
    for (let i = 0; i < 16; i++) out.writeUInt32LE(this.h[i], i * 4);
    return out;
  }
}

export const blake2b512 = (data) => new Blake2b512().update(data).digest();
