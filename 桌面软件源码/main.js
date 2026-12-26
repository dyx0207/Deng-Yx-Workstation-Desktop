/**
 * Deng-Yx Workstation · 桌面版主进程
 *
 * 双击 exe 打开独立窗口（不带浏览器地址栏、不依赖任何浏览器）；
 * 软件内部自带本地服务，把做题记录写进 exe 同级的「做题记录.txt」。
 */
const { app, BrowserWindow, Menu, shell, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const http = require("http");
const { startServer } = require("./server");

const PORT = 5178;
const APP_TITLE = "Deng-Yx Workstation";

const IS_PACKED = app.isPackaged;
// 打包后：数据（做题记录）写在 exe 所在目录
const DATA_DIR = IS_PACKED ? path.dirname(process.execPath) : __dirname;
// 打包后：网页资源在 resources\app\web
const WEB_DIR = IS_PACKED ? path.join(process.resourcesPath, "app", "web") : path.join(__dirname, "web");
const STATE_FILE = path.join(app.getPath("userData"), "window-state.json");

let mainWindow = null;
let localServer = null;
let ownServerStarted = false;

function readState() {
  try {
    const o = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    if (o && o.width > 800 && o.height > 600) return o;
  } catch (e) {}
  return null;
}

function saveState(win) {
  try {
    if (!win || win.isDestroyed() || win.isMinimized() || win.isMaximized()) return;
    const b = win.getNormalBounds();
    fs.writeFileSync(STATE_FILE, JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() }), "utf8");
  } catch (e) {}
}

function pingExisting(timeout) {
  return new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port: PORT, path: "/api/ping", timeout: timeout || 1200 }, (res) => {
      let b = "";
      res.on("data", (c) => (b += c));
      res.on("end", () => {
        try {
          const o = JSON.parse(b);
          resolve(o && o.name === "zkcz-local-server" ? o : null);
        } catch (e) { resolve(null); }
      });
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => { req.destroy(); resolve(null); });
  });
}

/** 建立本地服务：优先复用已在跑的同类服务，端口被别的程序占用则报错 */
async function ensureServer() {
  const existing = await pingExisting();
  if (existing) return { port: PORT, reused: true };

  try {
    localServer = await startServer({
      webDir: WEB_DIR,
      dataDir: DATA_DIR,
      port: PORT,
      onSaved: function (n, saved) {
        try { console.log("[记录] 合并后 " + n + " 条 → " + saved.txtPath); } catch (e) {}
      }
    });
    ownServerStarted = true;
    return { port: PORT, reused: false };
  } catch (e) {
    if (e && e.code === "EADDRINUSE") return { port: 0, reused: false, busy: true };
    throw e;
  }
}

function createMenu() {
  const template = [
    {
      label: "文件",
      submenu: [
        { label: "打开做题记录（做题记录.txt）", click: () => { const p = path.join(DATA_DIR, "做题记录.txt"); if (fs.existsSync(p)) shell.openPath(p); else dialog.showMessageBox({ type: "info", message: "还没有做题记录：任意科目做一次练习后会自动生成。" }); } },
        { label: "打开软件所在文件夹", click: () => shell.openPath(DATA_DIR) },
        { type: "separator" },
        { label: "退出", accelerator: "Alt+F4", click: () => app.quit() }
      ]
    },
    {
      label: "工具",
      submenu: [
        { label: "自动刷题", click: () => openWindow("/auto-solve.html", "自动刷题 · Deng-Yx Workstation", 1360, 900) },
        { label: "打开做题记录文件夹", click: () => shell.openPath(DATA_DIR) }
      ]
    },
    {
      label: "视图",
      submenu: [
        { role: "reload", label: "重新加载" },
        { role: "forceReload", label: "强制重新加载" },
        { type: "separator" },
        { role: "resetZoom", label: "实际大小" },
        { role: "zoomIn", label: "放大" },
        { role: "zoomOut", label: "缩小" },
        { type: "separator" },
        { role: "togglefullscreen", label: "全屏" },
        { role: "toggleDevTools", label: "开发者工具" }
      ]
    },
    {
      label: "帮助",
      submenu: [
        {
          label: "关于 Deng-Yx Workstation",
          click: () => {
            dialog.showMessageBox({
              type: "info",
              title: "关于",
              message: APP_TITLE,
              detail: "中考冲刺工作台 · 桌面版\n版本：" + app.getVersion() +
                "\n数据目录：" + DATA_DIR +
                "\n本地服务：http://127.0.0.1:" + PORT,
              buttons: ["好"]
            });
          }
        }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function openWindow(hashOrPath, title, w, h) {
  const st = readState();
  const win = new BrowserWindow({
    width: w || (st ? st.width : 1440),
    height: h || (st ? st.height : 920),
    x: st ? st.x : undefined,
    y: st ? st.y : undefined,
    minWidth: 1040,
    minHeight: 680,
    title: title || APP_TITLE,
    backgroundColor: "#F6F1E6",
    show: false,
    autoHideMenuBar: false,
    icon: path.join(__dirname, "build", "app.ico"),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false
    }
  });

  win.once("ready-to-show", () => { win.show(); if (st && st.maximized) win.maximize(); });
  win.on("page-title-updated", (e) => e.preventDefault());
  win.on("resize", () => saveState(win));
  win.on("move", () => saveState(win));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.indexOf("http://127.0.0.1") === 0) return { action: "allow" };
    shell.openExternal(url);
    return { action: "deny" };
  });

  win.loadURL("http://127.0.0.1:" + PORT + (hashOrPath || "/"));
  return win;
}

async function boot() {
  createMenu();

  let info;
  try {
    info = await ensureServer();
  } catch (e) {
    dialog.showErrorBox("启动失败", "本地服务没能起来：" + (e && e.message || e));
    app.quit();
    return;
  }

  if (info.busy) {
    const r = await dialog.showMessageBox({
      type: "warning",
      title: "端口被占用",
      message: "127.0.0.1:5178 已被其他程序占用",
      detail: "工作台的记录服务需要这个端口。请先关闭占用它的程序（例如另一个正在运行的 web 版工作台窗口），或重启电脑后再打开本软件。",
      buttons: ["退出"]
    });
    app.quit();
    return;
  }

  mainWindow = openWindow("/", APP_TITLE);
  mainWindow.on("closed", () => { mainWindow = null; });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(boot);

  app.on("window-all-closed", () => {
    app.quit();
  });

  app.on("before-quit", () => {
    try { if (ownServerStarted && localServer) localServer.close(); } catch (e) {}
  });
}
