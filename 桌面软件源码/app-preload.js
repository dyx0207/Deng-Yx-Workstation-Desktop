/**
 * Deng-Yx Workstation · 主窗口预加载脚本
 *
 * 只向页面暴露「检查更新」这一件事：查 GitHub 最新版、下载安装包、装完自动重启。
 * 页面本身拿不到 Node、也拿不到任意 IPC 通道。
 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("zkUpdate", {
  /** 当前软件版本，例如 1.0.7 */
  version: function () {
    return ipcRenderer.invoke("zk-update:version");
  },
  /** 查 GitHub 最新发布；返回 { ok, current, latest, hasUpdate, assetName, size, notes, error } */
  check: function () {
    return ipcRenderer.invoke("zk-update:check");
  },
  /** 下载安装包到临时目录，进度通过 onProgress 回传 */
  download: function () {
    return ipcRenderer.invoke("zk-update:download");
  },
  /** 安装已下载的包并自动重启；返回 { ok, error } */
  install: function () {
    return ipcRenderer.invoke("zk-update:install");
  },
  /** 监听下载进度：(pct, receivedBytes, totalBytes, bytesPerSecond) */
  onProgress: function (cb) {
    const h = function (_e, p) {
      try { cb(p && p.pct, p && p.received, p && p.total, p && p.speed); } catch (err) {}
    };
    ipcRenderer.on("zk-update:progress", h);
    return function () { ipcRenderer.removeListener("zk-update:progress", h); };
  }
});
