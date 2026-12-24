'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const CALLS = ['get', 'pair', 'scan', 'probe', 'add', 'edit', 'adjust', 'remove', 'test', 'sheet', 'openDrawer', 'again', 'cancel', 'preview', 'pause', 'option', 'rename', 'unlink', 'forgetLink', 'openPanel', 'restart'];
const EVENTS = ['state', 'found', 'printed', 'sound', 'back'];
contextBridge.exposeInMainWorld('acendia', {
  ...Object.fromEntries(CALLS.map((c) => [c, (a) => ipcRenderer.invoke('ai:' + c, a)])),
  on: (ev, fn) => { if (EVENTS.includes(ev)) ipcRenderer.on(ev, (_e, d) => fn(d)); },
});
