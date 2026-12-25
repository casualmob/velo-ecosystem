const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('veloDesktop', {
  isDesktopExe: true,
  saveLocalBackup: (payload) => ipcRenderer.invoke('velo:save-local-backup', payload),
  listLocalBackups: () => ipcRenderer.invoke('velo:list-local-backups'),
});
