'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const CALLS = ['get', 'enter', 'show', 'open', 'look', 'nav', 'sync', 'resolve', 'retry', 'discard', 'item', 'copyDir', 'copySet', 'copyNow', 'copyShow', 'copyOff', 'copyOpen', 'leave', 'forgetLink', 'dev', 'restart', 'pause', 'option', 'rename', 'hubOn', 'hubOff', 'hubDrop', 'hubRetry', 'hubMoved',
  'scan', 'probe', 'add', 'edit', 'adjust', 'remove', 'test', 'sheet', 'openDrawer', 'again', 'cancel', 'preview'];
const EVENTS = ['state', 'found', 'sound', 'nav'];
contextBridge.exposeInMainWorld('acendia', {
  ...Object.fromEntries(CALLS.map((c) => [c, (a) => ipcRenderer.invoke('ai:' + c, a)])),
  on: (ev, fn) => { if (EVENTS.includes(ev)) ipcRenderer.on(ev, (_e, d) => fn(d)); },
});
