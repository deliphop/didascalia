// Télécommande web : une page servie sur le réseau local (tablette, téléphone,
// autre ordinateur) qui affiche le surtitre en cours et le suivant, avec GO / retour / noir.

import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};
const FILES = {
  '/': 'remote.html',
  '/remote.js': 'remote.js',
  '/remote.css': 'remote.css',
  '/brand.css': 'brand.css',
  '/brand/didascalia-symbole-nuit.svg': 'brand/didascalia-symbole-nuit.svg',
  '/fonts/space-grotesk-latin-wght-normal.woff2': 'fonts/space-grotesk-latin-wght-normal.woff2',
  '/fonts/space-grotesk-latin-ext-wght-normal.woff2': 'fonts/space-grotesk-latin-ext-wght-normal.woff2',
  '/fonts/jetbrains-mono-latin-wght-normal.woff2': 'fonts/jetbrains-mono-latin-wght-normal.woff2',
  '/fonts/jetbrains-mono-latin-ext-wght-normal.woff2': 'fonts/jetbrains-mono-latin-ext-wght-normal.woff2',
};

export function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push({ name, address: a.address });
    }
  }
  return out;
}

export class RemoteServer {
  constructor({ staticDir, onCommand }) {
    this.staticDir = staticDir;
    this.onCommand = onCommand;
    this.server = null;
    this.wss = null;
    this.pin = '';
    this.last = null;
    this.status = { enabled: false, listening: false, port: 0, error: '', clients: 0, urls: [] };
    this.onStatus = () => {};
  }

  start(port, pin) {
    this.stop();
    this.pin = String(pin || '').trim();
    this.status = { enabled: true, listening: false, port, error: '', clients: 0, urls: [] };
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      const file = FILES[url.pathname];
      if (!file) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Introuvable');
        return;
      }
      fs.readFile(path.join(this.staticDir, file), (err, data) => {
        if (err) {
          res.writeHead(500);
          res.end();
          return;
        }
        const ext = path.extname(file);
        res.writeHead(200, { 'Content-Type': TYPES[ext] || 'text/plain', 'Cache-Control': ext === '.woff2' || ext === '.svg' ? 'max-age=86400' : 'no-store' });
        res.end(data);
      });
    });
    const wss = new WebSocketServer({ server, path: '/ws' });
    wss.on('connection', (ws) => {
      ws.authed = !this.pin;
      ws.send(JSON.stringify({ type: 'hello', needPin: !!this.pin }));
      if (ws.authed && this.last) ws.send(JSON.stringify({ type: 'state', state: this.last }));
      this.updateClients();
      ws.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(String(raw));
        } catch {
          return;
        }
        if (msg.type === 'auth') {
          ws.authed = !this.pin || String(msg.pin || '').trim() === this.pin;
          ws.send(JSON.stringify({ type: 'auth', ok: ws.authed }));
          if (ws.authed && this.last) ws.send(JSON.stringify({ type: 'state', state: this.last }));
          return;
        }
        if (msg.type === 'cmd' && ws.authed) this.onCommand(msg.cmd, msg.arg);
      });
      ws.on('close', () => this.updateClients());
      ws.on('error', () => {});
    });
    server.on('error', (err) => {
      this.status.listening = false;
      this.status.error =
        err.code === 'EADDRINUSE' ? `Le port ${port} est déjà utilisé par un autre logiciel.` : String(err.message || err);
      this.onStatus(this.status);
    });
    server.listen(port, '0.0.0.0', () => {
      this.status.listening = true;
      this.status.urls = lanAddresses().map((a) => `http://${a.address}:${port}`);
      if (!this.status.urls.length) this.status.urls = [`http://localhost:${port}`];
      this.onStatus(this.status);
    });
    this.server = server;
    this.wss = wss;
  }

  updateClients() {
    if (!this.wss) return;
    this.status.clients = [...this.wss.clients].filter((c) => c.readyState === 1).length;
    this.onStatus(this.status);
  }

  broadcast(state) {
    this.last = state;
    if (!this.wss) return;
    const msg = JSON.stringify({ type: 'state', state });
    for (const c of this.wss.clients) if (c.readyState === 1 && c.authed) c.send(msg);
  }

  stop() {
    if (this.wss) {
      for (const c of this.wss.clients) c.terminate();
      this.wss.close();
      this.wss = null;
    }
    if (this.server) {
      this.server.close();
      this.server = null;
    }
    this.status = { ...this.status, enabled: false, listening: false, clients: 0 };
  }
}
