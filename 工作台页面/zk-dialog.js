/**
 * Deng-Yx Workstation · 软件专属对话框（zk-dialog）
 *
 * 用来取代浏览器 / Electron 的系统 alert、confirm、prompt：
 * 白卡、圆角、浅灰细边、学科蓝渐变图标、黑主按钮，字体跟随软件当前皮肤。
 *
 * 对外接口：
 *   zkAlert(message[, title])            → 仅提示，无返回值（不阻塞脚本）
 *   zkConfirm(message[, title])          → Promise<boolean>
 *   zkPrompt(message[, defaultValue, title]) → Promise<string|null>
 *   zkDialog.open({...})                → Promise<any>，可自定义类型 / 标题 / 按钮
 *
 * 子页面（数学 / 语文 / 英语 / 物理 / 化学）也引入本文件：
 * 若处在 iframe 里且外层已有对话框，会自动转发到最外层，弹框居中在整个窗口，不被子页边界裁切。
 */
(function () {
  "use strict";
  if (window.__ZK_DIALOG__) return;

  /* ---------- 一、iframe 内转发到顶层 ---------- */
  var topWin = window;
  try { while (topWin.parent && topWin.parent !== topWin) topWin = topWin.parent; } catch (e) { topWin = window; }

  var outer = null;
  try { outer = (topWin !== window && topWin.__ZK_DIALOG__) ? topWin.__ZK_DIALOG__ : null; } catch (e) { outer = null; }

  if (outer) {
    window.__ZK_DIALOG__ = outer;
    window.zkDialog = outer;
    window.zkAlert = function (m, t) { return outer.alert(m, t); };
    window.zkConfirm = function (m, t) { return outer.confirm(m, t); };
    window.zkPrompt = function (m, d, t) { return outer.prompt(m, d, t); };
    /* 原生三件套兜底：提示类直接换成自绘框；confirm / prompt 无法同步等待，
       这里返回“否 / 空”并同时弹出框，避免任何未替换的调用点仍弹系统窗口。 */
    window.alert = function (m) { outer.alert(m); };
    window.confirm = function (m) { outer.confirm(m); return false; };
    window.prompt = function (m, d) { outer.prompt(m, d); return null; };
    return;
  }

  /* ---------- 二、顶层：自绘对话框 ---------- */
  var SVG = {
    info: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.2"></circle><path d="M12 11v5.2"></path><path d="M12 7.6h.01"></path></svg>',
    warn: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 21 19H3z"></path><path d="M12 9.4v4.2"></path><path d="M12 16.6h.01"></path></svg>',
    danger: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.2"></circle><path d="M12 7.6v5.4"></path><path d="M12 16.6h.01"></path></svg>',
    success: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.2"></circle><path d="M8 12.3l2.7 2.7L16.2 9.4"></path></svg>',
    question: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.2"></circle><path d="M9.4 9.3a2.7 2.7 0 0 1 5.2.9c0 1.8-2.6 2.4-2.6 2.4"></path><path d="M12 17h.01"></path></svg>'
  };

  var GRAD = {
    info: "linear-gradient(135deg,#2F54EB,#6B8CFF)",
    warn: "linear-gradient(135deg,#D97706,#FBBF24)",
    danger: "linear-gradient(135deg,#DC2626,#F87171)",
    success: "linear-gradient(135deg,#059669,#34D399)",
    question: "linear-gradient(135deg,#2F54EB,#6B8CFF)"
  };

  var CSS = [
    ".zk-mask{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:28px;background:rgba(15,23,42,.40);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);opacity:0;transition:opacity .16s ease;font-family:inherit;color:#1C1F26;-webkit-font-smoothing:antialiased;}",
    ".zk-mask.zk-on{opacity:1;}",
    ".zk-card{width:432px;max-width:100%;max-height:min(560px,82vh);display:flex;flex-direction:column;background:#FFFFFF;border:1px solid rgba(16,24,40,.07);border-radius:16px;box-shadow:0 30px 70px -20px rgba(15,23,42,.48),0 2px 6px rgba(15,23,42,.06);transform:translateY(10px) scale(.972);opacity:0;transition:transform .2s cubic-bezier(.2,.85,.25,1),opacity .18s ease;overflow:hidden;}",
    ".zk-mask.zk-on .zk-card{transform:translateY(0) scale(1);opacity:1;}",
    ".zk-head{display:flex;align-items:center;gap:11px;padding:20px 20px 0;}",
    ".zk-ico{flex:0 0 34px;width:34px;height:34px;border-radius:10px;display:flex;align-items:center;justify-content:center;color:#FFFFFF;background:linear-gradient(135deg,#2F54EB,#6B8CFF);box-shadow:0 7px 16px -7px rgba(47,84,235,.65);}",
    ".zk-ico svg{display:block;}",
    ".zk-title{flex:1;min-width:0;font-size:15.5px;font-weight:700;line-height:1.35;letter-spacing:.1px;color:#1C1F26;}",
    ".zk-x{flex:0 0 28px;width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:#9AA0A6;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:background .15s ease,color .15s ease;}",
    ".zk-x:hover{background:#F3F4F6;color:#3F4652;}",
    ".zk-body{padding:12px 20px 0;overflow-y:auto;font-size:13px;line-height:1.78;color:#5B6472;white-space:pre-wrap;word-break:break-word;}",
    ".zk-body strong{color:#1C1F26;font-weight:600;}",
    ".zk-inwrap{padding:14px 20px 0;}",
    ".zk-input{width:100%;box-sizing:border-box;height:36px;padding:0 11px;border:1px solid #E1E4E9;border-radius:9px;background:#FFFFFF;font-family:inherit;font-size:13px;color:#1C1F26;outline:none;transition:border-color .15s ease,box-shadow .15s ease;}",
    ".zk-input:focus{border-color:#2F54EB;box-shadow:0 0 0 3px rgba(47,84,235,.14);}",
    ".zk-foot{display:flex;justify-content:flex-end;gap:8px;padding:18px 20px;margin-top:18px;border-top:1px solid #F1F2F4;background:#FCFCFD;}",
    ".zk-btn{height:35px;padding:0 17px;border-radius:9px;font-family:inherit;font-size:13px;font-weight:500;cursor:pointer;border:1px solid transparent;transition:background .15s ease,border-color .15s ease,transform .1s ease;}",
    ".zk-btn:active{transform:translateY(1px);}",
    ".zk-btn.zk-ghost{background:#FFFFFF;border-color:#E1E4E9;color:#3F4652;}",
    ".zk-btn.zk-ghost:hover{background:#F5F6F8;border-color:#D6DAE0;}",
    ".zk-btn.zk-primary{background:#16181D;color:#FFFFFF;box-shadow:0 6px 14px -8px rgba(16,24,40,.6);}",
    ".zk-btn.zk-primary:hover{background:#2A2E37;}",
    ".zk-btn:focus-visible{outline:2px solid #2F54EB;outline-offset:2px;}",
    ".zk-mask.zk-lock{overscroll-behavior:contain;}",
    "@media (max-width:520px){.zk-card{width:100%;}.zk-foot{flex-wrap:wrap;}.zk-btn{flex:1;}}"
  ].join("\n");

  var mask = null, card = null, icoEl = null, titleEl = null, msgEl = null, inWrap = null, footEl = null, xBtn = null;
  var queue = [], active = null, escTimer = null;

  function injectCss() {
    if (document.getElementById("zk-dialog-style")) return;
    var st = document.createElement("style");
    st.id = "zk-dialog-style";
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  function build() {
    if (mask) return;
    injectCss();

    mask = document.createElement("div");
    mask.className = "zk-mask zk-lock";
    mask.setAttribute("role", "presentation");

    card = document.createElement("div");
    card.className = "zk-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");

    var head = document.createElement("div");
    head.className = "zk-head";

    icoEl = document.createElement("div");
    icoEl.className = "zk-ico";

    titleEl = document.createElement("div");
    titleEl.className = "zk-title";

    xBtn = document.createElement("button");
    xBtn.className = "zk-x";
    xBtn.type = "button";
    xBtn.setAttribute("aria-label", "关闭");
    xBtn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"></path></svg>';
    xBtn.onclick = function () { finishWith(cancelIndexOf()); };

    head.appendChild(icoEl);
    head.appendChild(titleEl);
    head.appendChild(xBtn);

    msgEl = document.createElement("div");
    msgEl.className = "zk-body";

    inWrap = document.createElement("div");
    inWrap.className = "zk-inwrap";
    inWrap.style.display = "none";

    footEl = document.createElement("div");
    footEl.className = "zk-foot";

    card.appendChild(head);
    card.appendChild(msgEl);
    card.appendChild(inWrap);
    card.appendChild(footEl);
    mask.appendChild(card);

    mask.addEventListener("mousedown", function (e) {
      if (e.target === mask) finishWith(cancelIndexOf());
    });

    document.body.appendChild(mask);

    document.addEventListener("keydown", onKey, true);
  }

  function cancelIndexOf() {
    if (!active) return null;
    var bs = active.buttons || [];
    for (var i = 0; i < bs.length; i++) { if (bs[i].cancel) return bs[i].value; }
    /* 没有显式取消项：单按钮提示直接取该按钮；多按钮取最后一个（通常是次要项） */
    if (bs.length === 1) return bs[0].value;
    return bs.length ? bs[bs.length - 1].value : null;
  }

  function onKey(e) {
    if (!active) return;
    if (e.key === "Escape") { e.preventDefault(); finishWith(cancelIndexOf()); }
    else if (e.key === "Enter") {
      var input = inWrap.querySelector(".zk-input");
      if (input && document.activeElement !== input) return;
      var bs = active.buttons || [];
      var primary = null;
      for (var i = 0; i < bs.length; i++) { if (bs[i].primary) primary = bs[i]; }
      if (!primary && bs.length) primary = bs[bs.length - 1];
      if (primary) { e.preventDefault(); finishWith(primary.value); }
    }
  }

  function finishWith(value) {
    if (!active) return;
    var it = active;
    active = null;
    if (escTimer) { clearTimeout(escTimer); escTimer = null; }
    mask.classList.remove("zk-on");
    setTimeout(function () {
      if (mask) mask.style.display = "none";
      document.documentElement.style.overflow = "";
    }, 160);
    it.resolve(value);
    setTimeout(next, 170);
  }

  function next() {
    if (active) return;
    var it = queue.shift();
    if (!it) return;
    active = it;
    render(it.opts || {});
    mask.style.display = "flex";
    document.documentElement.style.overflow = "hidden";
    requestAnimationFrame(function () { mask.classList.add("zk-on"); });
  }

  function render(o) {
    var type = o.type || "info";
    icoEl.style.background = GRAD[type] || GRAD.info;
    icoEl.innerHTML = SVG[type] || SVG.info;

    titleEl.textContent = o.title || (type === "question" ? "请确认" : (type === "danger" ? "操作提醒" : "提示"));

    msgEl.innerHTML = "";
    if (o.html) msgEl.innerHTML = o.html;
    else msgEl.textContent = o.message == null ? "" : String(o.message);
    msgEl.style.display = (o.html || (o.message != null && String(o.message) !== "")) ? "block" : "none";

    inWrap.innerHTML = "";
    if (o.input) {
      var inp = document.createElement("input");
      inp.className = "zk-input";
      inp.type = "text";
      inp.value = o.input.value == null ? "" : String(o.input.value);
      if (o.input.placeholder) inp.placeholder = o.input.placeholder;
      inWrap.appendChild(inp);
      inWrap.style.display = "block";
      setTimeout(function () { try { inp.focus(); inp.select(); } catch (e) {} }, 60);
    } else {
      inWrap.style.display = "none";
    }

    footEl.innerHTML = "";
    var bs = o.buttons || [{ text: "知道了", value: true, primary: true }];
    (function (list) { active.buttons = list; })(bs);

    for (var i = 0; i < bs.length; i++) {
      (function (b) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "zk-btn " + (b.primary ? "zk-primary" : "zk-ghost");
        btn.textContent = b.text || "确定";
        btn.onclick = function () {
          var val = b.value;
          if (o.input) {
            var inp = inWrap.querySelector(".zk-input");
            var raw = inp ? inp.value : "";
            if (typeof b.value === "boolean" && b.value === true) val = raw;
            else if (val === true) val = raw;
            else if (b.cancel) val = null;
          }
          finishWith(val);
        };
        footEl.appendChild(btn);
      })(bs[i]);
    }

    if (bs.length === 1) xBtn.style.display = "none"; else xBtn.style.display = "flex";
    /* 队列里已排进新的一条时，按钮列表以新条目为准 */
    active.buttons = bs;
  }

  function open(opts) {
    if (!document.body) {
      /* 极端情况下脚本早于 body：等 DOM 就绪 */
      return new Promise(function (res) {
        var run = function () { open(opts).then(res); };
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
        else setTimeout(run, 0);
      });
    }
    build();
    return new Promise(function (resolve) {
      queue.push({ opts: opts || {}, resolve: resolve });
      if (!active) next();
    });
  }

  var API = {
    open: open,
    alert: function (message, title) {
      return open({ type: "info", title: title || "提示", message: message, buttons: [{ text: "知道了", value: true, primary: true }] });
    },
    confirm: function (message, title) {
      return open({
        type: "question",
        title: title || "请确认",
        message: message,
        buttons: [{ text: "取消", value: false, cancel: true }, { text: "确定", value: true, primary: true }]
      });
    },
    prompt: function (message, defaultValue, title) {
      return open({
        type: "question",
        title: title || "请输入",
        message: message,
        input: { value: defaultValue == null ? "" : String(defaultValue) },
        buttons: [{ text: "取消", value: false, cancel: true }, { text: "确定", value: true, primary: true }]
      });
    }
  };

  window.__ZK_DIALOG__ = API;
  window.zkDialog = API;
  window.zkAlert = function (m, t) { return API.alert(m, t); };
  window.zkConfirm = function (m, t) { return API.confirm(m, t); };
  window.zkPrompt = function (m, d, t) { return API.prompt(m, d, t); };

  /* 顶层同样接管原生三件套：alert 换成自绘提示；confirm / prompt 因无法同步等待，
     改为弹出框并返回“否 / 空”，保证不会再冒出系统窗口（业务调用点已改用 zkConfirm）。 */
  window.alert = function (m) { API.alert(m); };
  window.confirm = function (m) { API.confirm(m); return false; };
  window.prompt = function (m, d) { API.prompt(m, d); return null; };
})();
