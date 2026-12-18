// Pont sécurisé entre les fenêtres et le processus principal.
const { contextBridge, ipcRenderer } = require('electron');

const INVOKE = new Set([
  'app:init',
  'file:new',
  'file:open',
  'file:save',
  'file:save-as',
  'glypheo:open',
  'import:pick',
  'export:run',
  'export:srt',
  'font:pick',
  'show:cmd',
  'displays:list',
  'outputs:show',
  'outputs:hide',
  'outputs:identify',
  'control:status',
  'oscout:test',
  'output:init',
  'backups:open',
  'app:info',
  'update:state',
  'update:check',
  'update:download',
  'update:cancel',
  'update:install',
  'update:settings',
  'mire:set',
]);
const SEND = new Set(['project:sync', 'midi:message', 'midi:devices', 'midi:learn', 'app:ready']);
const ON = new Set([
  'menu',
  'show:state',
  'show:config',
  'project:loaded',
  'glypheo:show',
  'project:status',
  'control:status',
  'midi:learned',
  'outputs:state',
  'displays:changed',
  'toast',
  'rec:status',
  'rec:finished',
  'review:mark',
  'ctx:action',
  'update:status',
]);

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  invoke: (channel, ...args) => {
    if (!INVOKE.has(channel)) return Promise.reject(new Error(`Canal interdit : ${channel}`));
    return ipcRenderer.invoke(channel, ...args);
  },
  send: (channel, payload) => {
    if (SEND.has(channel)) ipcRenderer.send(channel, payload);
  },
  on: (channel, cb) => {
    if (!ON.has(channel)) return () => {};
    const handler = (_e, ...args) => cb(...args);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },
});
