const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
  beginGrab: () => ipcRenderer.send("world:grab", "begin"),
  moveGrab: () => ipcRenderer.send("world:grab", "move"),
  endGrab: () => ipcRenderer.send("world:grab", "end"),
  setMode: (mode) => ipcRenderer.invoke("world:mode", mode),
  hide: () => ipcRenderer.send("world:hide"),
  quit: () => ipcRenderer.send("world:quit"),
  openExternal: (url) => ipcRenderer.send("world:open-external", url),
  searchKey: (action, value) => ipcRenderer.invoke("world:search-key", action, value),
  setAppGuard: (active, allowed) => ipcRenderer.send("world:app-guard", active === true, Array.isArray(allowed) ? allowed : []),
  openApps: () => ipcRenderer.invoke("world:open-apps"),
  onOffList: (listener) => {
    const handler = (_event, detail) => listener({ exe: String(detail?.exe ?? "") });
    ipcRenderer.on("world:off-list", handler);
    return () => ipcRenderer.removeListener("world:off-list", handler);
  },
  onMode: (listener) => {
    const handler = (_event, mode) => listener(mode);
    ipcRenderer.on("world:mode", handler);
    return () => ipcRenderer.removeListener("world:mode", handler);
  },
});
