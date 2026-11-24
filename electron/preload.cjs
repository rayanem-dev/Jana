const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gc', {
  appel: (methode, args) => ipcRenderer.invoke('api', methode, args),
  sauvegarder: () => ipcRenderer.invoke('sauvegarder'),
  imprimer: () => ipcRenderer.invoke('imprimer'),
  pdf: (nom) => ipcRenderer.invoke('pdf', nom),
  reseau: {
    etat: () => ipcRenderer.invoke('reseau_etat'),
    postes: () => ipcRenderer.invoke('reseau_postes'),
    demarrer: (port) => ipcRenderer.invoke('reseau_demarrer', port),
    arreter: () => ipcRenderer.invoke('reseau_arreter'),
  },
});
