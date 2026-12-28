const { contextBridge, ipcRenderer } = require('electron');

async function call(channel, ...args) {
  const answer = await ipcRenderer.invoke(channel, ...args);
  if (!answer.ok) throw new Error(answer.error);
  return answer.value;
}

contextBridge.exposeInMainWorld('api', {
  start: () => call('start'),
  load: (force) => call('load', { force }),
  settings: (change) => call('settings', change),
  watch: () => call('watch'),
  addon: () => call('addon'),
  install: (choose) => call('install', { choose }),
  item: (id) => call('item', id),
  hourly: (id) => call('hourly', id),
});
