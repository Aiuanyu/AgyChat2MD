// ==UserScript==
// @name         Agy Remote Local Markdown Exporter
// @namespace    http://127.0.0.1:18765/
// @version      1.0.3
// @description  Add a floating Download .md button on Antigravity Remote that exports the conversation from local agy-export server.
// @match        https://antigravity.google.com/r/*
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";

  const LOCAL_BASE = "http://127.0.0.1:18765";
  const BTN_ID = "agy-local-export-wrap";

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

  function buildUI() {
    if (document.getElementById(BTN_ID)) return;

    const wrap = document.createElement("div");
    wrap.id = BTN_ID;
    Object.assign(wrap.style, {
      position: "fixed",
      bottom: "18px",
      right: "18px",
      zIndex: "99999",
      display: "flex",
      flexDirection: "column",
      alignItems: "flex-end",
      gap: "6px",
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    });

    const panel = document.createElement("div");
    Object.assign(panel.style, {
      display: "none",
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

    const row = document.createElement("div");
    Object.assign(row.style, {
      display: "flex",
      alignItems: "center",
      gap: "4px",
    });

    const btn = document.createElement("button");
    btn.textContent = "⬇ Export .md";
    Object.assign(btn.style, {
      background: "#0284c7",
      color: "#fff",
      border: "none",
      borderRadius: "999px",
      padding: "8px 14px",
      fontSize: "13px",
      fontWeight: "600",
      cursor: "pointer",
      boxShadow: "0 4px 14px rgba(0,0,0,0.3)",
    });

    const gear = document.createElement("button");
    gear.textContent = "⚙";
    gear.title = "匯出選項";
    Object.assign(gear.style, {
      background: "#1e293b",
      color: "#e2e8f0",
      border: "1px solid #334155",
      borderRadius: "999px",
      padding: "8px 10px",
      fontSize: "13px",
      cursor: "pointer",
      boxShadow: "0 4px 14px rgba(0,0,0,0.3)",
    });

    gear.onclick = () => {
      panel.style.display = panel.style.display === "none" ? "flex" : "none";
    };

    btn.onclick = () => {
      const cid = getConversationId();
      if (!cid) {
        alert("無法從目前網址解析 conversation ID。");
        return;
      }
      const qs = new URLSearchParams({ download: "1" });
      const pageTitle = getPageTitle();
      if (pageTitle) qs.set("title", pageTitle);
      if (document.getElementById("agy-exp-thinking").checked) qs.set("thinking", "1");
      if (document.getElementById("agy-exp-tools").checked) qs.set("tools", "1");
      if (document.getElementById("agy-exp-system").checked) qs.set("system", "1");

      const origText = btn.textContent;
      btn.textContent = "⏳ 匯出中...";
      btn.disabled = true;

      GM_xmlhttpRequest({
        method: "GET",
        url: `${LOCAL_BASE}/api/export/${encodeURIComponent(cid)}?${qs.toString()}`,
        onload: (res) => {
          btn.textContent = origText;
          btn.disabled = false;
          if (res.status === 200) {
            const fname = parseFilename(res.responseHeaders || "", cid);
            triggerDownload(res.responseText, fname);
          } else {
            alert(`匯出失敗 (${res.status})：\n${res.responseText}`);
          }
        },
        onerror: () => {
          btn.textContent = origText;
          btn.disabled = false;
          alert("連不上本機 agy-export 服務 (127.0.0.1:18765)。\n請先在終端機執行：agy-export serve");
        },
      });
    };

    row.appendChild(btn);
    row.appendChild(gear);
    wrap.appendChild(panel);
    wrap.appendChild(row);
    document.body.appendChild(wrap);
  }

  buildUI();
  setInterval(() => {
    if (!document.getElementById(BTN_ID)) buildUI();
  }, 2000);
})();
