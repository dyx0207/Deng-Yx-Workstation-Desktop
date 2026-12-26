/**
 * Deng-Yx Workstation · 内置本地服务
 *
 * 职责与原来的 server.ps1 完全一致：
 *   ① 把工作台页面当本地站点提供出来（http://127.0.0.1:5178）
 *   ② 接收页面推来的做题记录，写进软件目录的「做题记录.txt」和「做题记录_备份.json」
 *
 * 记录文件格式、合并去重规则、统计口径都保持原样，老的记录文件可以直接接上继续用。
 */
const http = require("http");
const fs = require("fs");
const path = require("path");

const MIME = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".txt": "text/plain; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".gif": "image/gif", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf",
  ".mp3": "audio/mpeg", ".mp4": "video/mp4"
};

function pad(n, w) { return String(n).padStart(w, " "); }
function stamp(d) {
  const p = (x) => String(x).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " +
    p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
}

function normWho(w) {
  if (w == null) return "我";
  let s = String(w).trim().replace(/^["'\u201C\u201D\u2018\u2019]+|["'\u201C\u201D\u2018\u2019]+$/g, "").trim();
  if (s === "") return "我";
  if (s.indexOf("本次更新") >= 0 || s.indexOf("更新：") >= 0) return "我";
  return s;
}

function recKey(r) {
  return normWho(r.who) + "|" + r.sub + "|" + r.type + "|" + r.count + "|" + Math.round(r.ts / 1000);
}

function sanitize(list) {
  const seen = Object.create(null);
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== "object") continue;
    const count = Math.max(0, parseInt(String(raw.count), 10) || 0);
    const ts = parseFloat(String(raw.ts)) || 0;
    const rec = { who: normWho(raw.who), sub: String(raw.sub == null ? "" : raw.sub), type: String(raw.type == null ? "" : raw.type), count: count, ts: ts };
    if (rec.ts <= 0 || rec.type === "") continue;
    const k = recKey(rec);
    if (seen[k]) continue;
    seen[k] = 1;
    out.push(rec);
  }
  return out;
}

function mergeAll(a, b) {
  const all = [];
  for (const r of Array.isArray(a) ? a : []) if (r) all.push(r);
  for (const r of Array.isArray(b) ? b : []) if (r) all.push(r);
  return sanitize(all).sort((x, y) => x.ts - y.ts);
}

function subjectOf(sub) {
  const s = String(sub || "");
  if (s.indexOf("数学") >= 0) return "数学";
  if (s.indexOf("语文") >= 0) return "语文";
  if (s.indexOf("英语") >= 0) return "英语";
  if (s.indexOf("物理") >= 0) return "物理";
  return "其他";
}

function buildTxt(records) {
  const lines = [];
  const now = new Date();
  lines.push("Deng-Yx Workstation · 做题记录");
  lines.push("这是工作台自动写出的记录文件，删掉不会影响网页运行，但删了就没有这份存档了。");
  lines.push("最后更新：" + stamp(now));
  let totalQ = 0;
  const bySub = Object.create(null);
  for (const r of records) {
    totalQ += Number(r.count) || 0;
    const k = subjectOf(r.sub);
    bySub[k] = (bySub[k] || 0) + (Number(r.count) || 0);
  }
  lines.push("合计：" + records.length + " 条记录 / " + totalQ + " 道题");
  lines.push("=========================================================");
  if (records.length === 0) {
    lines.push("（还没有记录：在任意科目做完一次练习后，这里会自动出现）");
  }
  let i = 0;
  for (const r of records) {
    i += 1;
    const t = new Date(Number(r.ts));
    lines.push(pad(i, 3) + ". " + stamp(t) + "  " + r.who + "  " + r.sub + " · " + r.type + "  " + r.count + " 道");
  }
  lines.push("=========================================================");
  const stat = [];
  for (const k of ["数学", "语文", "英语", "物理", "其他"]) {
    if (bySub[k]) stat.push(k + " " + bySub[k] + " 道");
  }
  lines.push(stat.length ? ("按学科：" + stat.join(" / ")) : "按学科：暂无");
  lines.push("");
  return lines.join("\r\n") + "\r\n";
}

function readMerged(jsonPath) {
  try {
    if (!fs.existsSync(jsonPath)) return [];
    const raw = fs.readFileSync(jsonPath, "utf8").replace(/^\uFEFF/, "");
    const o = JSON.parse(raw);
    if (!o) return [];
    if (o.records) return sanitize(o.records);
    return sanitize(o);
  } catch (e) {
    return [];
  }
}

function saveRecords(dataDir, records) {
  const txtPath = path.join(dataDir, "做题记录.txt");
  const jsonPath = path.join(dataDir, "做题记录_备份.json");
  fs.writeFileSync(txtPath, buildTxt(records), "utf8");
  const obj = { app: "zkcz", ver: 1, savedAt: stamp(new Date()), records: records };
  fs.writeFileSync(jsonPath, JSON.stringify(obj, null, 2), "utf8");
  return { txtPath: txtPath, jsonPath: jsonPath };
}

function send(res, code, ctype, body, extra) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), "utf8");
  const head = Object.assign({
    "Content-Type": ctype,
    "Content-Length": buf.length,
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  }, extra || {});
  res.writeHead(code, head);
  res.end(buf);
}

function createServer(opts) {
  const webDir = opts.webDir;
  const dataDir = opts.dataDir;
  const port = opts.port;

  return http.createServer((req, res) => {
    try {
      if (req.method === "OPTIONS") { res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" }); res.end(); return; }

      const u = new URL(req.url, "http://127.0.0.1:" + port);
      const pathname = decodeURIComponent(u.pathname);

      if (pathname === "/api/ping") {
        send(res, 200, "application/json; charset=utf-8", JSON.stringify({ ok: true, name: "zkcz-local-server", port: port }));
        return;
      }

      if (pathname === "/api/records") {
        if (req.method === "POST") {
          const chunks = [];
          let size = 0;
          req.on("data", (c) => {
            size += c.length;
            if (size > 16 * 1024 * 1024) { req.destroy(); return; }
            chunks.push(c);
          });
          req.on("end", () => {
            /* 必须等全部数据到齐再整体按 UTF-8 解码，逐块 toString 会把中文截断成乱码 */
            const body = Buffer.concat(chunks).toString("utf8");
            let incoming = [];
            try {
              const parsed = JSON.parse(body || "null");
              if (Array.isArray(parsed)) incoming = parsed;
              else if (parsed && parsed.records) incoming = parsed.records;
            } catch (e) { incoming = []; }
            try {
              const merged = mergeAll(readMerged(path.join(dataDir, "做题记录_备份.json")), incoming);
              const saved = saveRecords(dataDir, merged);
              if (opts.onSaved) opts.onSaved(merged.length, saved);
              send(res, 200, "application/json; charset=utf-8", JSON.stringify({ ok: true, count: merged.length }));
            } catch (e) {
              send(res, 500, "application/json; charset=utf-8", JSON.stringify({ ok: false, error: String(e && e.message || e) }));
            }
          });
          return;
        }
        if (req.method === "GET") {
          const merged = readMerged(path.join(dataDir, "做题记录_备份.json"));
          send(res, 200, "application/json; charset=utf-8", JSON.stringify({ ok: true, savedAt: stamp(new Date()), records: merged }));
          return;
        }
        send(res, 405, "application/json; charset=utf-8", JSON.stringify({ ok: false }));
        return;
      }

      if (req.method !== "GET" && req.method !== "HEAD") { send(res, 405, "text/plain; charset=utf-8", "405"); return; }

      let rel = pathname === "/" || pathname === "" ? "/index.html" : pathname;
      rel = rel.replace(/^\/+/, "");
      const rootAbs = path.resolve(webDir);
      const full = path.resolve(rootAbs, rel);
      if (full !== rootAbs && !full.startsWith(rootAbs + path.sep)) { send(res, 403, "text/plain; charset=utf-8", "403"); return; }
      let stat = null;
      try { stat = fs.statSync(full); } catch (e) { stat = null; }
      if (!stat || !stat.isFile()) {
        // 目录请求退回首页
        const idx = path.join(rootAbs, "index.html");
        if (fs.existsSync(idx)) { send(res, 200, MIME[".html"], fs.readFileSync(idx)); return; }
        send(res, 404, "text/plain; charset=utf-8", "404 Not Found: " + rel);
        return;
      }
      const ctype = MIME[path.extname(full).toLowerCase()] || "application/octet-stream";
      const bytes = fs.readFileSync(full);
      if (req.method === "HEAD") { send(res, 200, ctype, Buffer.alloc(0), { "Content-Length": bytes.length }); return; }
      send(res, 200, ctype, bytes);
    } catch (e) {
      try { send(res, 500, "text/plain; charset=utf-8", "500"); } catch (e2) {}
    }
  });
}

function startServer(opts) {
  return new Promise((resolve, reject) => {
    const srv = createServer(opts);
    srv.once("error", (e) => reject(e));
    srv.listen(opts.port, "127.0.0.1", () => resolve(srv));
  });
}

module.exports = { startServer: startServer, buildTxt: buildTxt, sanitize: sanitize, mergeAll: mergeAll, saveRecords: saveRecords };
