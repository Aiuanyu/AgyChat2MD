// ==UserScript==
// @name         Agy Remote Local Markdown Exporter
// @namespace    http://127.0.0.1:18765/
// @version      1.0.7
// @description  Add a Download .md button above #antigravity.agentSidePanelInputBox (or archived chat box) on Antigravity Remote that exports from local agy-export server.
// @match        https://antigravity.google.com/r/*
// @match        https://antigravity.static.usercontent.goog/web/*
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";

  const LOCAL_BASE = "http://127.0.0.1:18765";
  const BTN_ID = "agy-local-export-wrap";
  const TOP_ORIGIN = "https://antigravity.google.com";
  const IFRAME_ORIGIN = "https://antigravity.static.usercontent.goog";
  const isTop = window.self === window.top;

  // --- Top Window: handles conversation ID, title, and local HTTP export ---
  if (isTop) {
    function getConversationId() {
      const p = new URLSearchParams(window.location.search).get("p") || "";
      const m = p.match(/c\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
      if (m) return m[1];
      const m2 = window.location.href.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
      return m2 ? m2[1] : null;
    }

    function getPageTitle() {
      return (document.title || "")
        .replace(/\s*[—-]\s*Google Antigravity.*$/i, "")
        .replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D\s]+/u, "")
        .replace(/[\uD800-\uDFFF\uFFFD]/g, "")
        .trim();
    }

    function parseFilename(headers, fallbackId) {
      const m = headers.match(/filename\*=UTF-8''([^;\r\n]+)/i);
      if (m) {
        try {
          return decodeURIComponent(m[1].trim());
        } catch (_) {}
      }
      const title = (getPageTitle() || fallbackId || "conversation")
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D\uFFFD\x00-\x1f\x7f]/gu, "")
        .replace(/[\\/:*?"<>|]+/g, " ")
        .replace(/\s+/g, " ")
        .replace(/^[ .]+|[ .]+$/g, "")
        .slice(0, 80);
      return (title || fallbackId || "conversation") + ".md";
    }

    function triggerDownload(text, filename) {
      const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    let lastSyncedKey = "";
    function syncTitleToLocal() {
      const cid = getConversationId();
      const pageTitle = getPageTitle();
      if (!cid || !pageTitle) return;
      const key = `${cid}::${pageTitle}`;
      if (key === lastSyncedKey) return;
      lastSyncedKey = key;
      const qs = new URLSearchParams({ title: pageTitle });
      GM_xmlhttpRequest({
        method: "GET",
        url: `${LOCAL_BASE}/api/status/${encodeURIComponent(cid)}?${qs.toString()}`,
      });
    }

    syncTitleToLocal();
    const titleEl = document.querySelector("title");
    if (titleEl) {
      new MutationObserver(syncTitleToLocal).observe(titleEl, { childList: true, characterData: true, subtree: true });
    }
    setInterval(syncTitleToLocal, 3000);

    window.addEventListener("message", (ev) => {
      if (ev.origin !== IFRAME_ORIGIN) return;
      if (!ev.data) return;

      if (ev.data.type === "AGY_LOCAL_STATUS_CHECK") {
        const cid = getConversationId();
        if (!cid || !ev.source) return;
        const qs = new URLSearchParams();
        const pageTitle = getPageTitle();
        if (pageTitle) qs.set("title", pageTitle);
        GM_xmlhttpRequest({
          method: "GET",
          url: `${LOCAL_BASE}/api/status/${encodeURIComponent(cid)}?${qs.toString()}`,
          onload: (res) => {
            if (res.status === 200) {
              try {
                const status = JSON.parse(res.responseText);
                ev.source.postMessage({ type: "AGY_LOCAL_STATUS", status }, ev.origin);
              } catch (_) {}
            }
          },
        });
        return;
      }

      if (ev.data.type !== "AGY_LOCAL_EXPORT") return;

      const reply = (ok) => {
        if (ev.source) {
          ev.source.postMessage({ type: "AGY_LOCAL_EXPORT_DONE", ok }, ev.origin);
        }
      };

      const cid = getConversationId();
      if (!cid) {
        alert("無法從目前網址解析 conversation ID。");
        reply(false);
        return;
      }

      const opts = ev.data.options || {};
      const qs = new URLSearchParams({ download: "1" });
      const pageTitle = getPageTitle();
      if (pageTitle) qs.set("title", pageTitle);
      if (opts.thinking) qs.set("thinking", "1");
      if (opts.tools) qs.set("tools", "1");
      if (opts.system) qs.set("system", "1");

      GM_xmlhttpRequest({
        method: "GET",
        url: `${LOCAL_BASE}/api/export/${encodeURIComponent(cid)}?${qs.toString()}`,
        onload: (res) => {
          reply(res.status === 200);
          if (res.status === 200) {
            const fname = parseFilename(res.responseHeaders || "", cid);
            triggerDownload(res.responseText, fname);
          } else {
            alert(`匯出失敗 (${res.status})：\n${res.responseText}`);
          }
        },
        onerror: () => {
          reply(false);
          alert("連不上本機 agy-export 服務 (127.0.0.1:18765)。\n請先在終端機執行：agy-export serve");
        },
      });
    });
    return;
  }

  // --- Iframe: mounts button above #antigravity.agentSidePanelInputBox ---
  let exportBtn = null;
  let lastStatus = null;

  function applyStatus(status) {
    lastStatus = status;
    if (!exportBtn || exportBtn.disabled) return;
    if (status && status.exists) {
      if (status.has_update) {
        exportBtn.textContent = "↻ 有更新 .md";
        exportBtn.style.background = "#d97706";
        exportBtn.title = `本機已有 ${status.file}\n已存時間：${status.saved_time}\n最新時間：${status.current_time}`;
      } else {
        exportBtn.textContent = "✓ 已最新 .md";
        exportBtn.style.background = "#15803d";
        exportBtn.title = `本機已有 ${status.file}\n最後更新：${status.saved_time}`;
      }
    } else {
      exportBtn.textContent = "⬇ Export .md";
      exportBtn.style.background = "#0284c7";
      exportBtn.title = status && status.archive_configured ? "本機封存夾尚無此對話" : "匯出 Markdown";
    }
  }

  function requestStatusCheck() {
    window.top.postMessage({ type: "AGY_LOCAL_STATUS_CHECK" }, TOP_ORIGIN);
  }

  window.addEventListener("message", (ev) => {
    if (ev.origin !== TOP_ORIGIN || !ev.data) return;
    if (ev.data.type === "AGY_LOCAL_STATUS") {
      applyStatus(ev.data.status);
    } else if (ev.data.type === "AGY_LOCAL_EXPORT_DONE" && exportBtn) {
      exportBtn.disabled = false;
      applyStatus(lastStatus);
      setTimeout(requestStatusCheck, 1000);
    }
  });

  function findInputBox() {
    const input =
      document.getElementById("antigravity.agentSidePanelInputBox") ||
      document.querySelector("#antigravity.agentSidePanelInputBox");
    if (input) return input;

    // Fallback for archived chats ("This chat is archived." banner box)
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue && node.nodeValue.includes("This chat is archived.")) {
        let cur = node.parentElement;
        const maxBoxH = window.innerHeight * 0.45;
        while (
          cur &&
          cur.parentElement &&
          cur.parentElement !== document.body &&
          cur.parentElement.getBoundingClientRect().height < maxBoxH
        ) {
          cur = cur.parentElement;
        }
        return cur;
      }
    }
    return null;
  }

  function mountButton() {
    if (document.getElementById(BTN_ID)) return;
    const box = findInputBox();
    if (!box || !box.parentElement) return;

    const wrap = document.createElement("div");
    wrap.id = BTN_ID;
    Object.assign(wrap.style, {
      position: "relative",
      display: "flex",
      justifyContent: "flex-end",
      alignItems: "center",
      gap: "4px",
      width: "100%",
      padding: "0 2px 4px 2px",
      boxSizing: "border-box",
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    });

    const panel = document.createElement("div");
    Object.assign(panel.style, {
      display: "none",
      position: "absolute",
      bottom: "100%",
      right: "2px",
      marginBottom: "4px",
      zIndex: "99999",
      background: "#1e293b",
      color: "#e2e8f0",
      border: "1px solid #334155",
      borderRadius: "8px",
      padding: "8px 12px",
      fontSize: "12px",
      boxShadow: "0 6px 20px rgba(0,0,0,0.35)",
      flexDirection: "column",
      gap: "6px",
    });

    for (const [id, labelText] of [
      ["agy-exp-thinking", "Thinking"],
      ["agy-exp-tools", "Tool calls"],
      ["agy-exp-system", "System"],
    ]) {
      const lbl = document.createElement("label");
      Object.assign(lbl.style, {
        display: "flex",
        alignItems: "center",
        gap: "6px",
        cursor: "pointer",
      });
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.id = id;
      lbl.appendChild(cb);
      lbl.appendChild(document.createTextNode(labelText));
      panel.appendChild(lbl);
    }

    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "⬇ Export .md";
    Object.assign(btn.style, {
      background: "#0284c7",
      color: "#fff",
      border: "none",
      borderRadius: "999px",
      padding: "4px 10px",
      fontSize: "12px",
      fontWeight: "600",
      cursor: "pointer",
      lineHeight: "1.3",
    });
    exportBtn = btn;

    const gear = document.createElement("button");
    gear.type = "button";
    gear.textContent = "⚙";
    gear.title = "匯出選項";
    Object.assign(gear.style, {
      background: "#1e293b",
      color: "#e2e8f0",
      border: "1px solid #334155",
      borderRadius: "999px",
      padding: "4px 8px",
      fontSize: "12px",
      cursor: "pointer",
      lineHeight: "1.3",
    });

    gear.onclick = () => {
      panel.style.display = panel.style.display === "none" ? "flex" : "none";
    };

    btn.onclick = () => {
      btn.textContent = "⏳ 匯出中...";
      btn.disabled = true;
      window.top.postMessage(
        {
          type: "AGY_LOCAL_EXPORT",
          options: {
            thinking: !!document.getElementById("agy-exp-thinking")?.checked,
            tools: !!document.getElementById("agy-exp-tools")?.checked,
            system: !!document.getElementById("agy-exp-system")?.checked,
          },
        },
        TOP_ORIGIN
      );
    };

    wrap.appendChild(panel);
    wrap.appendChild(btn);
    wrap.appendChild(gear);
    box.parentElement.insertBefore(wrap, box);
    requestStatusCheck();
  }

  mountButton();
  setInterval(mountButton, 1500);
  setInterval(() => {
    if (!document.hidden && exportBtn) requestStatusCheck();
  }, 15000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && exportBtn) requestStatusCheck();
  });
})();
