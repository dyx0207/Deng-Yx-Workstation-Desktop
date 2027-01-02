/**
 * Deng-Yx Workstation · 桌面版主进程
 *
 * 双击 exe 打开独立窗口（不带浏览器地址栏、不依赖任何浏览器）；
 * 软件内部自带本地服务，把做题记录写进 exe 同级的「做题记录.txt」。
 */
const { app, BrowserWindow, Menu, shell, ipcMain, net } = require("electron");
const path = require("path");
const fs = require("fs");
const http = require("http");
const crypto = require("crypto");
const { spawn } = require("child_process");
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

/** 建立本地服务：优先复用已在跑的同类服务，端口被别的程序占用则报错 */async function ensureServer() {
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

/**
 * 本软件专属对话框：弹一个无边框小窗，里面是和软件界面同一套样式的卡片。
 * 全程不再使用系统原生对话框；返回 Promise<按钮下标>（Esc / 直接关窗按最后一个按钮算）。
 */
let dialogChain = Promise.resolve();
function showAppDialog(opt) {
  const o = opt || {};
  const run = () =>
    new Promise((resolve) => {
      const payload = JSON.stringify({
        type: o.type || "info",
        title: o.title || "提示",
        message: o.message || "",
        detail: o.detail || "",
        buttons: o.buttons && o.buttons.length ? o.buttons : ["好"]
      });

      const win = new BrowserWindow({
        width: 528,
        height: 340,
        frame: false,
        transparent: true,
        resizable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        show: true,
        hasShadow: false,
        backgroundColor: "#00000000",
        parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
        webPreferences: {
          preload: path.join(__dirname, "dialog-preload.js"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          spellcheck: false
        }
      });

      let settled = false;
      const finish = (idx) => {
        if (settled) return;
        settled = true;
        ipcMain.removeListener("zk-dialog:done", onMsg);
        try { if (!win.isDestroyed()) win.destroy(); } catch (e) {}
        resolve(idx);
      };
      const onMsg = (event, idx) => {
        if (event.sender === win.webContents) finish(Number(idx) || 0);
      };

      ipcMain.on("zk-dialog:done", onMsg);
      win.on("closed", () => { ipcMain.removeListener("zk-dialog:done", onMsg); if (!settled) { settled = true; resolve(-1); } });
      win.once("did-finish-load", () => { try { win.setAlwaysOnTop(true, "floating"); win.focus(); } catch (e) {} });
      win.loadFile(path.join(__dirname, "dialog.html"), { query: { p: payload } }).catch(() => finish(-1));
    });

  const p = dialogChain.then(run, run);
  dialogChain = p.catch(() => {});
  return p;
}

/* 窗口顶部那一行「文件 / 工具 / 视图 / 帮助」已按用户要求整体去掉：
   软件不再挂应用菜单，界面只剩软件自己的侧边栏与顶栏。 */
function createMenu() {
  Menu.setApplicationMenu(null);
}

/* ============================================================
   检查更新 · 与 GitHub Releases 比对版本、下载安装包、替换旧版本
   ============================================================ */
const UPD_REPO = "dyx0207/Deng-Yx-Workstation-Desktop";
const UPD_UA = "Deng-Yx-Workstation-Updater";
/**
 * 下载加速镜像：GitHub 自家存储节点在国内经常只有 0.03 MB/s，
 * 这几条公共镜像会把请求转发过去，实测单段就快好几倍。
 * 下载完一定用官方 sha256 摘要校验，镜像给的东西不对就直接丢弃。
 */
const UPD_MIRRORS = ["https://gh-proxy.com/", "https://ghproxy.net/"];
const UPD_TMP = path.join(app.getPath("temp"), "deng-yx-update");
const RECORD_FILES = ["做题记录.txt", "做题记录_备份.json"];
const AUX_FILES = ["app-preload.js", "dialog.html", "dialog-preload.js"];

/** 取若干段数字版本号：[1,0,7] */
function verParts(v) {
  const m = String(v || "").match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return [0, 0, 0];
  return [Number(m[1] || 0), Number(m[2] || 0), Number(m[3] || 0)];
}

/** a>b 返回 1，相等 0，a<b 返回 -1 */
function verCompare(a, b) {
  const x = verParts(a);
  const y = verParts(b);
  for (let i = 0; i < 3; i++) {
    if (x[i] > y[i]) return 1;
    if (x[i] < y[i]) return -1;
  }
  return 0;
}

/** 取网络上的文本（走 Chromium 网络栈，跟随重定向、系统代理与系统证书） */
function netText(url, accept) {
  return new Promise((resolve, reject) => {
    let req;
    try {
      req = net.request({ method: "GET", url: url, redirect: "follow" });
    } catch (e) {
      return reject(new Error("请求地址不合法"));
    }
    req.setHeader("User-Agent", UPD_UA);
    if (accept) req.setHeader("Accept", accept);
    const timer = setTimeout(() => { try { req.abort(); } catch (e) {} }, 20000);
    req.on("response", (res) => {
      let b = "";
      if (res.setEncoding) res.setEncoding("utf8");
      res.on("data", (c) => (b += c));
      res.on("end", () => {
        clearTimeout(timer);
        if (res.statusCode !== 200) return reject(new Error("GitHub 返回 " + res.statusCode));
        resolve(b);
      });
      res.on("error", (e) => { clearTimeout(timer); reject(new Error(e && e.message ? e.message : "读取失败")); });
    });
    req.on("error", (e) => { clearTimeout(timer); reject(new Error(e && e.message ? e.message : "网络请求失败")); });
    req.end();
  });
}

/** 取网络上的 JSON */
function netJson(url) {
  return netText(url, "application/vnd.github+json").then((b) => {
    try { return JSON.parse(b); } catch (e) { throw new Error("返回内容无法解析"); }
  });
}

/** 流式下载安装包，边写边把百分比推给界面 */
function downloadFile(url, dest, onPct) {
  return new Promise((resolve, reject) => {
    let req;
    try {
      req = net.request({ method: "GET", url: url, redirect: "follow" });
    } catch (e) {
      return reject(new Error("下载地址不合法"));
    }
    req.setHeader("User-Agent", UPD_UA);
    req.on("response", (res) => {
      if (res.statusCode !== 200) {
        try { res.resume(); } catch (e) {}
        return reject(new Error("下载失败，GitHub 返回 " + res.statusCode));
      }
      const total = Number(res.headers["content-length"] || 0);
      let got = 0;
      const ws = fs.createWriteStream(dest);
      ws.on("error", reject);
      ws.on("finish", () => ws.close(() => resolve({ size: got })));
      res.on("data", (c) => {
        got += c.length;
        try { onPct(total ? Math.min(99, Math.round((got / total) * 100)) : null, got, total); } catch (e) {}
      });
      res.on("error", (e) => reject(new Error(e && e.message ? e.message : "下载中断")));
      res.pipe(ws);
    });
    req.on("error", (e) => reject(new Error(e && e.message ? e.message : "网络请求失败")));
    req.end();
  });
}

/** 探测远端文件的大小，以及服务器是否支持分段（Range）下载 */
function probeRemote(url) {
  return new Promise((resolve) => {
    let req;
    try {
      req = net.request({ method: "GET", url: url, redirect: "follow" });
    } catch (e) {
      return resolve(null);
    }
    req.setHeader("User-Agent", UPD_UA);
    req.setHeader("Range", "bytes=0-0");
    const timer = setTimeout(() => { try { req.abort(); } catch (e) {} resolve(null); }, 15000);
    req.on("response", (res) => {
      clearTimeout(timer);
      const cr = String((res.headers && res.headers["content-range"]) || "");
      const m = /\/(\d+)\s*$/.exec(cr);
      const size = m ? Number(m[1]) : 0;
      try { res.resume(); } catch (e) {}
      resolve(res.statusCode === 206 && size > 0 ? size : null);
    });
    req.on("error", () => { clearTimeout(timer); resolve(null); });
    req.end();
  });
}

/**
 * 试下一个源前 256KB 的实际速度（MB/s），失败返回 0。
 * 走 Chromium 网络栈：用系统证书库和系统代理，装过抓包/杀软证书或开着代理的机器也能正常下载。
 */
function speedProbe(url) {
  return new Promise((resolve) => {
    let req;
    try {
      req = net.request({ method: "GET", url: url, redirect: "follow" });
    } catch (e) {
      return resolve(0);
    }
    req.setHeader("User-Agent", UPD_UA);
    req.setHeader("Range", "bytes=0-262143");
    req.setHeader("Accept-Encoding", "identity");
    let settled = false;
    const fin = (v) => {
      if (settled) return;
      settled = true;
      try { req.abort(); } catch (e) {}
      resolve(v);
    };
    const t0 = Date.now();
    let got = 0;
    const timer = setTimeout(() => fin(0), 14000);
    req.on("response", (res) => {
      if (res.statusCode !== 200 && res.statusCode !== 206) {
        clearTimeout(timer);
        try { res.resume(); } catch (e) {}
        return fin(0);
      }
      res.on("data", (c) => {
        got += c.length;
        if (got >= 262144) {
          clearTimeout(timer);
          fin(got / 1048576 / Math.max((Date.now() - t0) / 1000, 0.05));
        }
      });
      res.on("end", () => { clearTimeout(timer); fin(got / 1048576 / Math.max((Date.now() - t0) / 1000, 0.05)); });
      res.on("error", () => { clearTimeout(timer); fin(0); });
    });
    req.on("error", () => { clearTimeout(timer); fin(0); });
    req.end();
  });
}

/** 把直连与各镜像一起测一遍，只留下速度够接近的源，按快慢排序 */
async function pickEndpoints(url) {
  const list = [url].concat(UPD_MIRRORS.map((m) => m + url));
  const scored = await Promise.all(list.map((u) => speedProbe(u).then((v) => ({ url: u, speed: v }))));
  const ok = scored.filter((s) => s.speed > 0).sort((a, b) => b.speed - a.speed);
  if (!ok.length) return [url];
  // 明显偏慢的源不参与分流，否则会把整条下载拖成最慢那个
  const best = ok[0].speed;
  const keep = ok.filter((s) => s.speed >= best * 0.35);
  return keep.map((s) => s.url);
}

/** 算文件的 sha256（校验安装包没被镜像动过手脚） */
function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    const rs = fs.createReadStream(file);
    rs.on("data", (c) => h.update(c));
    rs.on("error", reject);
    rs.on("end", () => resolve(h.digest("hex")));
  });
}

/**
 * 下载一个分段。出错就换下一个端点重试（直连挂了走镜像），最多 5 次；
 * 换端点时会先把这一段已经收下的字节从进度里退掉，进度条不会虚高。
 */
function fetchSegment(urls, dest, start, end, onBytes, startIndex) {
  const total = end - start + 1;
  const list = Array.isArray(urls) ? urls : [urls];
  let tries = 0;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      tries += 1;
      const url = list[((startIndex || 0) + tries - 1) % list.length];
      let settled = false;
      let got = 0;
      let cur = null;
      let ws = null;
      const retry = (msg) => {
        if (settled) return;
        settled = true;
        try { if (cur) cur.destroy(); } catch (e) {}
        try { if (ws) ws.destroy(); } catch (e) {}
        if (got) { try { onBytes(-got); } catch (e) {} }
        if (tries >= 5) return reject(new Error(msg || "下载中断"));
        setTimeout(attempt, 300 * tries);
      };
      let req;
      try {
        req = net.request({ method: "GET", url: url, redirect: "follow" });
      } catch (e) {
        return reject(new Error("下载地址不合法"));
      }
      req.setHeader("User-Agent", UPD_UA);
      req.setHeader("Range", "bytes=" + start + "-" + end);
      req.setHeader("Accept-Encoding", "identity");
      cur = req;
      ws = fs.createWriteStream(dest, { flags: "r+", start: start });
      ws.on("error", (e) => retry(e && e.message ? e.message : "写文件失败"));
      ws.on("finish", () => {
        if (settled) return;
        if (got !== total) return retry("分段数据不完整");
        settled = true;
        resolve();
      });
      req.on("response", (res) => {
        if (res.statusCode !== 206) {
          try { res.resume(); } catch (e) {}
          return retry("这个下载源不支持分段（" + res.statusCode + "）");
        }
        cur = res;
        res.on("data", (c) => {
          got += c.length;
          try { onBytes(c.length); } catch (e) {}
        });
        res.on("error", (e) => retry(e && e.message ? e.message : "下载中断"));
        res.pipe(ws);
      });
      req.on("error", (e) => retry(e && e.message ? e.message : "网络请求失败"));
      req.end();
    };
    attempt();
  });
}

/**
 * 多段并发 + 多源择优下载安装包。
 * 先用 256KB 试跑给「直连」和几个镜像排序，挑最快的当主轴，32 段同时拉；
 * 某段失败就换下一个源重试。下完拿官方 sha256 校验，不一致直接删掉重来。
 */
async function downloadFileFast(url, dest, onPct, expectSha) {
  const size = await probeRemote(url);
  const SEG = !size ? 1 : size > 24 * 1024 * 1024 ? 32 : size > 6 * 1024 * 1024 ? 8 : 1;

  if (SEG <= 1) {
    // 拿不到大小或文件很小：退回单连接（Chromium 网络栈，代理/证书兼容性最好）
    await downloadFile(url, dest, onPct);
    if (expectSha) {
      const h = await sha256File(dest);
      if (String(h).toLowerCase() !== String(expectSha).toLowerCase()) {
        try { fs.unlinkSync(dest); } catch (e) {}
        throw new Error("安装包校验没通过（sha256 不一致），已删除，请重试");
      }
    }
    return { size: 0, segments: 1, endpoints: 1 };
  }

  try {
    const fd = fs.openSync(dest, "w");
    fs.ftruncateSync(fd, size);
    fs.closeSync(fd);
  } catch (e) {
    await downloadFile(url, dest, onPct);
    return { size: 0, segments: 1, endpoints: 1 };
  }

  const endpoints = await pickEndpoints(url);

  let got = 0;
  let lastAt = Date.now();
  let lastGot = 0;
  const onBytes = (n) => {
    got += n;
    if (got < 0) got = 0;
    const now = Date.now();
    if (now - lastAt < 250) return;
    const speed = ((got - lastGot) * 1000) / (now - lastAt);
    lastGot = got;
    lastAt = now;
    try { onPct(Math.min(99, Math.round((got / size) * 100)), got, size, speed); } catch (e) {}
  };

  const base = Math.floor(size / SEG);
  const jobs = [];
  for (let i = 0; i < SEG; i++) {
    const start = i * base;
    const end = i === SEG - 1 ? size - 1 : start + base - 1;
    jobs.push(fetchSegment(endpoints, dest, start, end, onBytes, i % endpoints.length));
  }
  try {
    await Promise.all(jobs);
  } catch (e) {
    try { fs.unlinkSync(dest); } catch (e2) {}
    await downloadFile(url, dest, onPct);
    return { size: 0, segments: 1, endpoints: endpoints.length };
  }

  try { onPct(100, size, size, 0); } catch (e) {}

  if (expectSha) {
    const h = await sha256File(dest);
    if (String(h).toLowerCase() !== String(expectSha).toLowerCase()) {
      try { fs.unlinkSync(dest); } catch (e) {}
      throw new Error("安装包校验没通过（sha256 不一致），已删除，请重试");
    }
  }
  return { size: size, segments: SEG, endpoints: endpoints.length };
}

/** 已下载好的安装包路径（记住上一次成功下载的那个） */
let pendingInstaller = null;

/** 检查最新版本 */
async function checkForUpdate() {
  const current = app.getVersion();
  try {
    const rel = await netJson("https://api.github.com/repos/" + UPD_REPO + "/releases/latest");
    const latest = String(rel.tag_name || rel.name || "").trim();
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const asset =
      assets.find((a) => /-setup\.exe$/i.test(a.name || "")) ||
      assets.find((a) => /\.exe$/i.test(a.name || "")) ||
      null;
    return {
      ok: true,
      current: current,
      latest: latest.replace(/^v/i, ""),
      hasUpdate: verCompare(latest, current) > 0,
      assetName: asset ? asset.name : "",
      assetUrl: asset ? asset.browser_download_url : "",
      assetSha: asset ? String(asset.digest || "").replace(/^sha256:/i, "") : "",
      size: asset ? asset.size : 0,
      notes: String(rel.body || "").slice(0, 1200),
      pageUrl: rel.html_url || "https://github.com/" + UPD_REPO + "/releases/latest"
    };
  } catch (e) {
    return { ok: false, current: current, error: String((e && e.message) || e) };
  }
}

/** 下载最新安装包；失败时抛出 */
async function downloadUpdate() {
  const info = await checkForUpdate();
  if (!info.ok) throw new Error(info.error || "检查更新失败");
  if (!info.hasUpdate) return { ok: true, noUpdate: true, current: info.current };
  if (!info.assetUrl) throw new Error("这个版本在 GitHub 上没有找到安装包（.exe）");

  fs.mkdirSync(UPD_TMP, { recursive: true });
  const dest = path.join(UPD_TMP, info.assetName || "Deng-Yx-Workstation-Setup.exe");
  try { if (fs.existsSync(dest)) fs.unlinkSync(dest); } catch (e) {}

  const push = (pct, got, total, speed) => {
    try {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("zk-update:progress", { pct: pct, received: got, total: total, speed: speed || 0 });
      }
    } catch (e) {}
  };
  await downloadFileFast(info.assetUrl, dest, push, info.assetSha);
  push(100);
  pendingInstaller = dest;
  return { ok: true, file: dest, latest: info.latest, current: info.current };
}

/** 装好后要跑的收尾脚本：等本进程退出 → 静默装到原目录 → 恢复做题记录 → 启动新版 */
function writeApplyScript(installer) {
  const backupDir = path.join(UPD_TMP, "records-backup");
  fs.mkdirSync(backupDir, { recursive: true });
  for (const f of RECORD_FILES) {
    try {
      const src = path.join(DATA_DIR, f);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(backupDir, f));
    } catch (e) {}
  }
  // 主进程依赖的辅助页（对话框、更新桥）也留一份：万一新安装包没带，装完补回去
  for (const f of AUX_FILES) {
    try {
      const src = path.join(__dirname, f);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(backupDir, f));
    } catch (e) {}
  }

  const exePath = process.execPath;
  const ps1 = path.join(UPD_TMP, "apply-update.ps1");
  const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  const lines = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "Start-Sleep -Seconds 2",
    "try { Get-Process -Name 'Deng-Yx Workstation' | Where-Object { $_.Id -ne $PID } | Wait-Process -Timeout 20 } catch {}",
    "$p = Start-Process -FilePath " + q(installer) + " -ArgumentList '/S /D=" + DATA_DIR + "' -Wait -PassThru",
    "Start-Sleep -Seconds 4",
    "foreach ($f in @(" + RECORD_FILES.map(q).join(", ") + ")) {",
    "  $src = Join-Path " + q(backupDir) + " $f",
    "  $dst = Join-Path " + q(DATA_DIR) + " $f",
    "  if (Test-Path -LiteralPath $src) { Copy-Item -LiteralPath $src -Destination $dst -Force }",
    "}",
    "foreach ($f in @(" + AUX_FILES.map(q).join(", ") + ")) {",
    "  $src = Join-Path " + q(backupDir) + " $f",
    "  $dst = Join-Path " + q(path.join(DATA_DIR, "resources", "app")) + " $f",
    "  if ((Test-Path -LiteralPath $src) -and -not (Test-Path -LiteralPath $dst)) { Copy-Item -LiteralPath $src -Destination $dst -Force }",
    "}",
    "if (Test-Path -LiteralPath " + q(exePath) + ") { Start-Process -FilePath " + q(exePath) + " }",
    "else { Start-Process -FilePath " + q(installer) + " }",
    "Remove-Item -LiteralPath " + q(ps1) + " -Force"
  ];
  // 必须带 UTF-8 BOM：Windows PowerShell 5.1 读无 BOM 脚本会按 ANSI 解码，中文文件名会变乱码
  fs.writeFileSync(ps1, "\uFEFF" + lines.join("\r\n"), { encoding: "utf8" });
  return ps1;
}

/** 真正执行替换：交给独立进程去做，本进程退出把安装目录让出来 */
function installUpdate() {
  if (!pendingInstaller || !fs.existsSync(pendingInstaller)) {
    return { ok: false, error: "安装包还没下载好" };
  }
  try {
    const ps1 = writeApplyScript(pendingInstaller);
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", ps1],
      { detached: true, windowsHide: true, stdio: "ignore" }
    );
    child.unref();
    setTimeout(() => { try { app.quit(); } catch (e) { app.exit(0); } }, 900);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

ipcMain.handle("zk-update:version", () => app.getVersion());
ipcMain.handle("zk-update:check", async () => checkForUpdate());
ipcMain.handle("zk-update:download", async () => {
  try { return await downloadUpdate(); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
});
ipcMain.handle("zk-update:install", () => installUpdate());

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
      preload: path.join(__dirname, "app-preload.js"),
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
    await showAppDialog({
      type: "danger",
      title: "启动失败",
      message: "本地服务没能起来。",
      detail: String((e && e.message) || e || ""),
      buttons: ["退出"]
    });
    app.quit();
    return;
  }

  if (info.busy) {
    await showAppDialog({
      type: "warn",
      title: "端口被占用",
      message: "127.0.0.1:5178 已被其他程序占用，工作台的记录服务需要这个端口。",
      detail: "请先关闭占用它的程序（例如另一个正在运行的网页版工作台窗口），或重启电脑后再打开本软件。",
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
