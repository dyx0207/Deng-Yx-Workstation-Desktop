/**
 * Deng-Yx Workstation · 自绘对话框窗口的预加载脚本
 * 只负责把按钮点击回传给主进程，不暴露任何其它能力。
 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("zkNative", {
  done: function (index) {
    try { ipcRenderer.send("zk-dialog:done", Number(index) || 0); } catch (e) {}
  }
});
