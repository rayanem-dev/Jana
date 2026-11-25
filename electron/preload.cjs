const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gc', {
  appel: (methode, args) => ipcRenderer.invoke('api', methode, args),
  sauvegarder: () => ipcRenderer.invoke('sauvegarder'),
  imprimer: () => ipcRenderer.invoke('imprimer'),
  pdf: (nom) => ipcRenderer.invoke('pdf', nom),
  demarrage: () => ipcRenderer.invoke('demarrage'),
  configurer: (o) => ipcRenderer.invoke('configurer', o),
  changerServeur: () => ipcRenderer.invoke('changer_serveur'),
  chercherServeurs: () => ipcRenderer.invoke('chercher_serveurs'),
  testerServeur: (url) => ipcRenderer.invoke('tester_serveur', url),
  installerMiseAJour: () => ipcRenderer.invoke('installer_mise_a_jour'),
  publierInstallateur: () => ipcRenderer.invoke('installateur_publier'),
  etatInstallateur: () => ipcRenderer.invoke('installateur_etat'),
  reseau: {
    etat: () => ipcRenderer.invoke('reseau_etat'),
    postes: () => ipcRenderer.invoke('reseau_postes'),
    demarrer: (port) => ipcRenderer.invoke('reseau_demarrer', port),
    arreter: () => ipcRenderer.invoke('reseau_arreter'),
  },
});
