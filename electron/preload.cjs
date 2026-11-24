const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gc', {
  appel: (methode, args) => ipcRenderer.invoke('api', methode, args),
  sauvegarder: () => ipcRenderer.invoke('sauvegarder'),
  imprimer: () => ipcRenderer.invoke('imprimer'),
  pdf: (nom) => ipcRenderer.invoke('pdf', nom),
});
