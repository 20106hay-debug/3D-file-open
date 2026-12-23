export function buildStandaloneSingleFileHtml(): string {
  return `<!DOCTYPE html>
<html lang="zh-Hant-HK" translate="no">
<head>
  <meta charset="UTF-8" />
  <meta name="google" content="notranslate" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
  <meta name="theme-color" content="#0f172a" />
  <meta name="mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="apple-mobile-web-app-title" content="CSDI 3D" />
  <link rel="manifest" href="./manifest.webmanifest" />
  <link rel="icon" type="image/svg+xml" href="./icon.svg" />
  <link rel="apple-touch-icon" href="./apple-touch-icon.png" />
  <title>HK CSDI 3D Map ZIP Viewer</title>
  <style>
    :root {
      --bg: #020617;
      --surface: #0f172a;
      --surface-2: #1e293b;
      --border: rgba(255, 255, 255, 0.1);
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #0ea5e9;
      --danger: #ef4444;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%; height: 100%; overflow: hidden;
      background: var(--bg); color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      overscroll-behavior: none;
      -webkit-tap-highlight-color: transparent;
    }
    .app-shell { display: flex; flex-direction: column; height: 100%; width: 100%; }
    .top-bar {
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      z-index: 20;
      flex-shrink: 0;
    }
    .tab-row {
      display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
      padding: 6px 10px;
    }
    .tab-item {
      display: inline-flex; align-items: center;
      border-radius: 8px; border: 1px solid transparent;
      background: transparent; flex-shrink: 0;
    }
    .tab-item.active {
      background: var(--surface-2);
      border-color: rgba(14, 165, 233, 0.45);
    }
    .tab-btn {
      display: inline-flex; align-items: center; gap: 6px;
      min-height: 40px; padding: 0 8px 0 10px;
      border: none; background: transparent; color: var(--muted);
      font-size: 13px; font-weight: 500; cursor: pointer;
      white-space: nowrap;
    }
    .tab-item.active .tab-btn { color: var(--text); }
    .tab-close {
      display: inline-flex; align-items: center; justify-content: center;
      width: 24px; height: 24px; border-radius: 6px;
      border: none; background: transparent; color: var(--muted);
      font-size: 15px; cursor: pointer;
    }
    .tab-close:hover { background: rgba(255,255,255,0.1); color: var(--text); }
    .action-btn {
      min-height: 38px; padding: 0 12px;
      border-radius: 8px; border: 1px solid var(--border);
      background: var(--surface-2); color: var(--text);
      font-size: 12px; font-weight: 600; cursor: pointer;
      white-space: nowrap; flex-shrink: 0;
    }
    .action-btn.primary { background: var(--accent); border-color: var(--accent); color: #020617; }
    .action-btn.danger { color: #fca5a5; border-color: rgba(239,68,68,0.35); }
    .spacer { flex: 1; }
    .telemetry-row {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 8px; padding: 6px 12px;
      border-top: 1px solid var(--border);
      font-size: 12px; color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .telemetry-group { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .sep { opacity: 0.4; }
    select.mode-select {
      background: var(--surface-2); color: var(--text);
      border: 1px solid var(--border); border-radius: 6px;
      padding: 4px 8px; font-size: 12px; min-height: 30px;
    }
    .overlay-center {
      position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 16px 16px calc(140px + env(safe-area-inset-bottom, 0px)) 16px; z-index: 45; pointer-events: none; overflow-y: auto;
      background: rgba(9, 13, 22, 0.78);
    }
    .overlay-center > * {
      pointer-events: auto;
    }
    .sr-only-input {
      position: fixed; top: -10000px; left: -10000px; width: 1px; height: 1px;
      opacity: 0; overflow: hidden; clip: rect(0, 0, 0, 0);
    }
    .drop-card {
      width: 100%; max-width: 480px;
      background: var(--surface); border: 1px dashed rgba(148, 163, 184, 0.4);
      border-radius: 16px; padding: 28px 22px; text-align: center;
    }
    .drop-card.dragover { border-color: var(--accent); background: #0c192c; }
    .drop-card h2 { font-size: 18px; font-weight: 700; margin-bottom: 8px; color: var(--text); }
    .drop-card p { font-size: 13px; line-height: 1.5; color: var(--muted); margin-bottom: 18px; }
    .progress-bar-wrap {
      width: 100%; height: 8px; border-radius: 9999px;
      background: var(--surface-2); overflow: hidden; margin: 14px 0 8px;
    }
    .progress-bar-fill {
      height: 100%; background: var(--accent); width: 0%;
      transition: width 120ms ease-out;
    }
    .tile-drawer {
      position: absolute; top: 12px; right: 12px; bottom: 86px; z-index: 30;
      width: min(380px, 92vw);
      background: #0f172a;
      border: 1px solid rgba(255,255,255,0.14); border-radius: 12px;
      display: flex; flex-direction: column; overflow: hidden;
      box-shadow: 0 20px 40px rgba(0,0,0,0.45);
    }
    @media (max-width: 639px) {
      .tile-drawer { left: 12px; width: auto; bottom: auto; max-height: calc(100% - 120px); }
    }
    .drawer-head {
      display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;
      padding: 10px 12px; border-bottom: 1px solid var(--border);
    }
    .drawer-title { font-size: 13px; font-weight: 700; color: var(--text); }
    .drawer-sub { font-size: 11px; color: var(--muted); margin-top: 2px; word-break: break-all; }
    .drawer-controls {
      padding: 8px 12px; border-bottom: 1px solid var(--border);
      background: rgba(2, 6, 23, 0.45);
      display: flex; flex-direction: column; gap: 6px;
    }
    .drawer-sort-row { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
    .drawer-sort-row select { flex: 1; }
    .drawer-bulk-row { display: flex; gap: 6px; }
    .drawer-bulk-row button { flex: 1; min-height: 32px; font-size: 11px; }
    .drawer-list { flex: 1; overflow-y: auto; }
    .tile-row { padding: 8px 12px; border-bottom: 1px solid rgba(255,255,255,0.06); }
    .tile-row-top { display: flex; align-items: flex-start; gap: 6px; }
    .tile-meta { flex: 1; min-width: 0; }
    .tile-id-line { font-size: 11px; color: #7dd3fc; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tile-name { font-size: 12px; font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tile-sub { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
    .tile-actions { display: flex; gap: 4px; flex-shrink: 0; }
    .mini-btn {
      min-height: 30px; padding: 0 6px; border-radius: 6px;
      border: 1px solid var(--border); background: var(--surface-2);
      color: var(--text); font-size: 11px; font-weight: 600; cursor: pointer; white-space: nowrap;
    }
    .mini-btn.danger { color: #fca5a5; border-color: rgba(239,68,68,0.35); }
    .drawer-tabs {
      display: grid; grid-template-columns: 1fr 1fr; gap: 4px;
      padding: 4px; background: rgba(2,6,23,0.7); border-bottom: 1px solid var(--border);
    }
    .drawer-tab {
      min-height: 30px; border-radius: 6px; border: none; background: transparent;
      color: var(--muted); font-size: 11px; font-weight: 600; cursor: pointer;
    }
    .drawer-tab.active { background: var(--surface-2); color: var(--text); }
    .drawer-tab.warn { color: #fcd34d; }
    .drawer-tab.err { color: #fca5a5; }
    .issue-banner {
      width: 100%; border: none; border-bottom: 1px solid var(--border);
      padding: 7px 12px; font-size: 11px; font-weight: 600; text-align: left;
      cursor: pointer; display: flex; justify-content: space-between; align-items: center;
    }
    .issue-banner.warn { background: rgba(120,53,15,0.45); color: #fde68a; }
    .issue-banner.err { background: rgba(127,29,29,0.5); color: #fecaca; }
    .issue-card {
      border-radius: 8px; padding: 8px 10px; font-size: 11px; line-height: 1.5;
      border: 1px solid var(--border); background: rgba(30,41,59,0.65); margin-bottom: 8px;
    }
    .issue-card.warn { background: rgba(120,53,15,0.3); border-color: rgba(245,158,11,0.35); }
    .issue-card.err { background: rgba(127,29,29,0.35); border-color: rgba(239,68,68,0.4); }
    .issue-detail {
      margin-top: 4px; padding: 4px 6px; border-radius: 4px;
      background: rgba(2,6,23,0.7); color: #94a3b8; font-size: 10px;
      font-family: ui-monospace, SFMono-Regular, monospace; word-break: break-all; white-space: pre-wrap;
    }
    .fatal-card { text-align: left; max-width: 480px; }
    .fatal-box {
      background: rgba(2,6,23,0.7); border: 1px solid var(--border); border-radius: 10px;
      padding: 12px; font-size: 12px; line-height: 1.55; margin: 12px 0 16px;
    }
    .ctrl-btn.warn { color: #fde68a; border-color: rgba(245,158,11,0.45); background: rgba(120,53,15,0.45); }
    .ctrl-btn.err { color: #fecaca; border-color: rgba(239,68,68,0.5); background: rgba(127,29,29,0.5); }
    .mini-btn.accent { color: #7dd3fc; border-color: rgba(14,165,233,0.45); }
    .companion-list {
      margin: 6px 0 0 26px; padding-left: 8px;
      border-left: 1px solid var(--border);
      font-size: 11px; color: var(--muted);
      display: flex; flex-direction: column; gap: 2px;
    }
    .bottom-dock {
      position: absolute; bottom: 14px; left: 50%; transform: translateX(-50%);
      width: min(780px, 94vw); z-index: 35;
      display: flex; flex-direction: column; align-items: center;
      pointer-events: none;
    }
    .dock-toggle {
      pointer-events: auto;
      min-height: 32px; padding: 0 12px; margin-bottom: 6px;
      border-radius: 8px; border: 1px solid var(--border);
      background: rgba(15, 23, 42, 0.94); color: var(--muted);
      font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .dock-panel {
      pointer-events: auto; width: 100%;
      background: rgba(15, 23, 42, 0.95);
      border: 1px solid var(--border); border-radius: 12px;
      padding: 10px 12px;
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
    }
    .dock-panel.hidden { display: none; }
    .ctrl-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .ctrl-btn {
      min-height: 40px; padding: 0 12px; border-radius: 8px;
      border: 1px solid var(--border); background: var(--surface-2);
      color: var(--text); font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .ctrl-btn.on { background: rgba(14, 165, 233, 0.2); border-color: var(--accent); color: #7dd3fc; }
    .slider-wrap { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
    input[type="range"] { width: 96px; accent-color: var(--accent); }
    .offline-badge {
      display: inline-flex; align-items: center; gap: 5px;
      padding: 4px 10px; border-radius: 6px;
      border: 1px solid rgba(245,158,11,0.45);
      background: rgba(120,53,15,0.45); color: #fde68a;
      font-size: 11px; font-weight: 600; white-space: nowrap; flex-shrink: 0;
    }
    .cache-wrap { position: relative; flex-shrink: 0; }
    .cache-popover {
      position: absolute; top: calc(100% + 6px); right: 0; z-index: 60;
      width: min(300px, 90vw);
      background: #0f172a; border: 1px solid rgba(255,255,255,0.16);
      border-radius: 12px; padding: 12px;
      box-shadow: 0 20px 40px rgba(0,0,0,0.55);
      font-size: 12px; color: var(--text);
    }
    .cache-row {
      display: flex; align-items: center; justify-content: space-between;
      gap: 8px; padding: 4px 0; color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .cache-row strong { color: var(--text); font-weight: 600; }
    .cache-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    .cache-actions button { flex: 1; min-height: 32px; font-size: 11px; }
    .cdn-banner {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 8px 12px; background: rgba(127,29,29,0.55);
      border-top: 1px solid rgba(239,68,68,0.4);
      color: #fecaca; font-size: 12px; line-height: 1.4;
    }
    .restored-card { text-align: left; max-width: 520px; border-style: solid; border-color: rgba(14,165,233,0.45); }
    .meta-grid {
      background: rgba(2,6,23,0.7); border: 1px solid var(--border); border-radius: 10px;
      padding: 10px 12px; font-size: 12px; line-height: 1.6; margin: 12px 0;
      font-variant-numeric: tabular-nums;
    }
    .meta-grid div { word-break: break-all; }
    .meta-label { color: var(--muted); }
    .meta-note { font-size: 11px; color: #94a3b8; line-height: 1.45; margin-bottom: 14px; }
    .hidden { display: none !important; }
  </style>
  <script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"></script>
  <script type="importmap">
    {
      "imports": {
        "three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
        "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/",
        "@zip.js/zip.js": "https://cdn.jsdelivr.net/npm/@zip.js/zip.js@2.28.0/index.js"
      }
    }
  </script>
</head>
<body>
<div class="app-shell">
  <header class="top-bar">
    <div class="tab-row" id="tab-row">
      <div id="tabs-container" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"></div>
      <button class="action-btn primary" id="new-tab-btn" type="button">+ New Tab</button>
      <div class="spacer"></div>
      <span class="offline-badge hidden" id="offline-badge">離線模式（已快取）</span>
      <div class="cache-wrap">
        <button class="action-btn" id="cache-status-btn" type="button" aria-expanded="false">快取狀態</button>
        <div class="cache-popover hidden" id="cache-status-panel" role="dialog" aria-label="快取與儲存狀態">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <strong style="font-size:13px;">離線快取與狀態</strong>
            <button class="tab-close" id="cache-close-btn" type="button" aria-label="關閉快取狀態">&times;</button>
          </div>
          <div class="cache-row"><span>連線狀態</span><strong id="cs-online">--</strong></div>
          <div class="cache-row"><span>Service Worker</span><strong id="cs-sw">--</strong></div>
          <div class="cache-row"><span>快取項目</span><strong id="cs-count">--</strong></div>
          <div class="cache-row"><span>已存工作階段</span><strong id="cs-saved">--</strong></div>
          <div class="cache-row"><span>上次儲存</span><strong id="cs-time">--</strong></div>
          <div class="cache-actions">
            <button class="mini-btn" id="cache-refresh-btn" type="button">重新整理</button>
            <button class="mini-btn" id="clear-cache-btn" type="button">清除快取</button>
            <button class="mini-btn danger" id="clear-state-btn" type="button" style="flex-basis:100%;">清除已存狀態</button>
          </div>
          <div id="cs-msg" style="margin-top:6px;font-size:11px;color:#7dd3fc;"></div>
        </div>
      </div>
      <button class="action-btn" id="keep-current-btn" type="button">Keep Current Only</button>
      <button class="action-btn danger" id="release-all-btn" type="button">Release All</button>
    </div>
    <div class="cdn-banner hidden" id="cdn-error-banner" role="alert">
      <span id="cdn-error-text">CDN 資源暫時無法連線（離線模式），現已沿用快取介面；請連線後重試載入 3D 引擎。</span>
      <button class="mini-btn" id="cdn-retry-btn" type="button">重新載入</button>
    </div>
    <div class="telemetry-row">
      <div class="telemetry-group">
        <span id="device-tier-lbl">Device Tier: --</span>
        <span class="sep">&middot;</span>
        <span id="fps-lbl">FPS: --</span>
        <span class="sep">&middot;</span>
        <span id="mode-active-lbl">Mode: Auto</span>
        <select class="mode-select" id="mode-select" aria-label="Loading Mode">
          <option value="auto">Auto</option>
          <option value="power-save">Power Save (Anti-Crash)</option>
          <option value="balanced">Balanced</option>
          <option value="turbo">Turbo</option>
        </select>
      </div>
      <div class="telemetry-group" id="model-stats-lbl">
        <span>No model loaded</span>
      </div>
    </div>
  </header>

  <main class="stage" id="main-stage">
    <div id="canvas-host"></div>

    <div id="collapsed-guide-bar" class="hidden" style="position:absolute;top:14px;left:50%;transform:translateX(-50%);z-index:25;display:flex;align-items:center;gap:8px;padding:6px 14px;border-radius:9999px;border:1px solid rgba(56,189,248,0.4);background:rgba(15,23,42,0.95);color:#e2e8f0;font-size:12px;font-weight:600;box-shadow:0 10px 25px rgba(0,0,0,0.4);pointer-events:auto;">
      <span style="display:inline-block;width:8px;height:8px;border-radius:9999px;background:#f59e0b;"></span>
      <span style="color:#94a3b8;">尚未載入圖塊</span>
      <span style="color:#475569;">|</span>
      <button type="button" id="expand-guide-btn" style="background:none;border:none;color:#38bdf8;cursor:pointer;font-weight:600;padding:2px 4px;font-size:12px;">展開引導卡</button>
      <span style="color:#475569;">|</span>
      <label for="zip-file-input" style="color:#7dd3fc;cursor:pointer;padding:2px 4px;font-size:12px;">.zip</label>
      <label for="folder-file-input" style="color:#7dd3fc;cursor:pointer;padding:2px 4px;font-size:12px;">資料夾</label>
    </div>

    <div class="overlay-center" id="empty-overlay">
      <div class="drop-card" id="drop-zone" style="position:relative;">
        <div style="display:flex;justify-content:flex-end;margin-bottom:8px;">
          <button type="button" id="collapse-guide-btn" class="action-btn" style="min-height:30px;padding:0 10px;font-size:12px;">收合引導卡</button>
        </div>
        <h2>HK CSDI 3D Map (.zip / 資料夾)</h2>
        <p>直接開啟 CSDI .zip 壓縮檔或已解壓多層資料夾（如 11-SE-20A/11-SE-20A-1/...）。自動略過 .trashed-*、__MACOSX、._*、.DS_Store 同縮圖快取，並按編號自然排序。</p>
        <input type="file" id="zip-file-input" accept=".zip,application/zip,application/x-zip-compressed" class="sr-only-input" />
        <input type="file" id="folder-file-input" webkitdirectory directory multiple class="sr-only-input" />
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <label class="action-btn primary" id="pick-file-btn" for="zip-file-input" role="button" tabindex="0" style="display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 20px;font-size:14px;touch-action:manipulation;user-select:none;">選擇 .zip</label>
          <label class="action-btn" id="pick-folder-btn" for="folder-file-input" role="button" tabindex="0" style="display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 20px;font-size:14px;border-color:rgba(14,165,233,0.5);color:#e0f2fe;touch-action:manipulation;user-select:none;">選擇資料夾</label>
        </div>
        <div id="picker-feedback" class="hidden" style="margin-top:12px;padding:10px 12px;border-radius:10px;font-size:12px;line-height:1.5;text-align:left;border:1px solid rgba(56,189,248,0.4);background:rgba(12,74,110,0.35);color:#e0f2fe;"></div>
      </div>
    </div>

    <div class="overlay-center hidden" id="restored-overlay">
      <div class="drop-card restored-card">
        <h2 style="color:#7dd3fc;">已還原上次工作階段</h2>
        <p style="margin-bottom:6px;">為避免爆容量或被清快取，大型 .zip 與貼圖唔會存入 IndexedDB；已還原以下來源紀錄與設定：</p>
        <div class="meta-grid" id="restored-meta-box"></div>
        <div class="meta-note">請重新選擇同一個本機檔案或資料夾以重新授權／掛載，系統會自動套用上次嘅軸向、排序同相機視角。</div>
        <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
          <button class="action-btn danger" id="restored-clear-btn" type="button" style="min-height:40px;padding:0 12px;">清除此分頁</button>
          <button class="action-btn" id="restored-log-btn" type="button" style="min-height:40px;padding:0 12px;">查看上次記錄</button>
          <button class="action-btn" id="reauth-alt-btn" type="button" style="min-height:40px;padding:0 12px;">改選資料夾</button>
          <button class="action-btn primary" id="reauth-primary-btn" type="button" style="min-height:40px;padding:0 16px;">重新授權／掛載本機檔案</button>
        </div>
      </div>
    </div>

    <div class="overlay-center hidden" id="progress-overlay">
      <div class="drop-card">
        <h2 id="progress-title">Extracting Archive...</h2>
        <p id="progress-step" style="font-family:monospace;font-size:12px;">Queued...</p>
        <div class="progress-bar-wrap"><div class="progress-bar-fill" id="progress-fill"></div></div>
        <div style="display:flex;align-items:center;justify-content:space-between;font-size:12px;color:var(--muted);margin-bottom:12px;">
          <span>Monotonic progress</span>
          <span id="progress-pct">0%</span>
        </div>
        <button class="action-btn" id="progress-cancel-btn" type="button" style="min-height:38px;padding:0 16px;">Cancel</button>
      </div>
    </div>

    <div class="overlay-center hidden" id="error-overlay">
      <div class="drop-card fatal-card">
        <h2 style="color:#fca5a5;" id="fatal-title">無法載入 ZIP 壓縮檔</h2>
        <div style="font-size:12px;color:#7dd3fc;word-break:break-all;margin-top:4px;" id="fatal-target"></div>
        <div class="fatal-box">
          <div id="fatal-reason"></div>
          <div id="fatal-suggestion" style="margin-top:6px;"></div>
          <div id="fatal-detail" class="issue-detail hidden"></div>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
          <button class="action-btn" id="fatal-copy-btn" type="button" style="min-height:40px;padding:0 14px;">複製錯誤記錄</button>
          <button class="action-btn" id="fatal-back-btn" type="button" style="min-height:40px;padding:0 14px;">返回</button>
          <button class="action-btn primary" id="retry-btn" type="button" style="min-height:40px;padding:0 18px;">選擇其他 .zip</button>
        </div>
      </div>
    </div>

    <aside class="tile-drawer hidden" id="tile-drawer" aria-label="已排序 Tile 清單與錯誤記錄">
      <div class="drawer-head">
        <div style="min-width:0;">
          <div class="drawer-title" id="drawer-title">Tiles (0/0)</div>
          <div class="drawer-sub" id="drawer-sub"></div>
        </div>
        <button class="tab-close" id="drawer-close-btn" type="button" aria-label="關閉抽屜">&times;</button>
      </div>
      <div class="drawer-tabs">
        <button class="drawer-tab active" id="drawer-tab-tiles" type="button">Tile 清單</button>
        <button class="drawer-tab" id="drawer-tab-log" type="button">錯誤記錄 (0)</button>
      </div>
      <button class="issue-banner hidden" id="drawer-issue-banner" type="button"></button>
      <div class="drawer-controls" id="drawer-tile-controls">
        <div class="drawer-sort-row">
          <label for="tile-sort-select">排序方式</label>
          <select class="mode-select" id="tile-sort-select">
            <option value="id-asc">編號／座標升序</option>
            <option value="id-desc">編號／座標降序</option>
            <option value="filename">檔名</option>
            <option value="size">檔案大小</option>
          </select>
        </div>
        <div class="drawer-bulk-row">
          <button class="mini-btn accent" id="load-all-tiles-btn" type="button">全部載入</button>
          <button class="mini-btn" id="unload-all-tiles-btn" type="button">全部卸載</button>
        </div>
      </div>
      <div class="drawer-controls hidden" id="drawer-log-controls">
        <div class="drawer-bulk-row">
          <button class="mini-btn accent" id="log-copy-btn" type="button">複製記錄</button>
          <button class="mini-btn" id="log-clear-btn" type="button">清除記錄</button>
        </div>
      </div>
      <div class="drawer-list" id="drawer-list"></div>
    </aside>

    <div class="bottom-dock" id="bottom-dock">
      <button class="dock-toggle" id="dock-toggle-btn" type="button">Hide Controls</button>
      <div class="dock-panel" id="dock-panel">
        <div class="ctrl-group">
          <button class="ctrl-btn hidden" id="tiles-toggle-btn" type="button">Tiles (0/0)</button>
          <button class="ctrl-btn hidden" id="issues-toggle-btn" type="button">異常 (0)</button>
          <button class="ctrl-btn on" id="axis-btn" type="button">Axis: Z-Up</button>
          <button class="ctrl-btn" id="wireframe-btn" type="button">Wireframe</button>
          <button class="ctrl-btn" id="reset-btn" type="button">Reset View</button>
        </div>
        <div class="slider-wrap">
          <label for="ambient-slider">Light</label>
          <input type="range" id="ambient-slider" min="0.2" max="2.5" step="0.05" value="0.95" />
          <span id="ambient-val">0.95</span>
        </div>
      </div>
    </div>
  </main>
</div>

<script>
(function () {
  var STORAGE_KEY = 'csdi_3d_viewer_session_v1';
  var offlineBadge = document.getElementById('offline-badge');
  var cdnBanner = document.getElementById('cdn-error-banner');
  var cdnText = document.getElementById('cdn-error-text');
  var cdnRetry = document.getElementById('cdn-retry-btn');
  var cacheBtn = document.getElementById('cache-status-btn');
  var cachePanel = document.getElementById('cache-status-panel');
  var cacheClose = document.getElementById('cache-close-btn');
  var cacheRefresh = document.getElementById('cache-refresh-btn');
  var clearCacheBtn = document.getElementById('clear-cache-btn');
  var clearStateBtn = document.getElementById('clear-state-btn');
  var csOnline = document.getElementById('cs-online');
  var csSw = document.getElementById('cs-sw');
  var csCount = document.getElementById('cs-count');
  var csSaved = document.getElementById('cs-saved');
  var csTime = document.getElementById('cs-time');
  var csMsg = document.getElementById('cs-msg');

  function updateOnlineBadge() {
    var online = navigator.onLine !== false;
    if (offlineBadge) offlineBadge.classList.toggle('hidden', online);
    if (csOnline) csOnline.textContent = online ? '線上' : '離線（已快取）';
  }
  function showCdnBanner(detail) {
    if (!cdnBanner) return;
    if (cdnText && detail) cdnText.textContent = detail;
    cdnBanner.classList.remove('hidden');
  }
  function fmtSavedBytes() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { label: '無紀錄', time: '--' };
      var parsed = JSON.parse(raw);
      var kb = Math.max(0.1, raw.length / 1024).toFixed(1) + ' KB';
      var t = parsed && parsed.savedAt ? new Date(parsed.savedAt).toLocaleString('zh-HK', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '--';
      return { label: kb + '（' + ((parsed && parsed.tabs && parsed.tabs.length) || 0) + ' 分頁）', time: t };
    } catch (e) {
      return { label: '無法讀取', time: '--' };
    }
  }
  function refreshCacheStatus() {
    updateOnlineBadge();
    var info = fmtSavedBytes();
    if (csSaved) csSaved.textContent = info.label;
    if (csTime) csTime.textContent = info.time;
    if (!('serviceWorker' in navigator)) {
      if (csSw) csSw.textContent = '不支援 / 檔案模式';
      if (csCount) csCount.textContent = '--';
      return;
    }
    navigator.serviceWorker.getRegistration().then(function (reg) {
      if (!reg) {
        if (csSw) csSw.textContent = '未註冊';
        if (csCount) csCount.textContent = '0 項';
        return;
      }
      var state = reg.active ? '已啟用' : reg.waiting ? '待更新' : reg.installing ? '安裝中' : '就緒';
      if (csSw) csSw.textContent = state;
      if (window.caches && typeof window.caches.keys === 'function') {
        window.caches.keys().then(function (keys) {
          return Promise.all(keys.map(function (k) {
            return window.caches.open(k).then(function (c) { return c.keys(); });
          }));
        }).then(function (lists) {
          var total = 0;
          for (var i = 0; i < lists.length; i++) total += lists[i].length;
          if (csCount) csCount.textContent = total + ' 項';
        }).catch(function () {
          if (csCount) csCount.textContent = '--';
        });
      }
    }).catch(function () {
      if (csSw) csSw.textContent = '無法查詢';
    });
  }

  window.addEventListener('online', updateOnlineBadge);
  window.addEventListener('offline', updateOnlineBadge);
  window.addEventListener('error', function (ev) {
    var tgt = ev && ev.target;
    var src = tgt && (tgt.src || tgt.href || '');
    if (src && /cdn\\.jsdelivr\\.net/i.test(src)) {
      showCdnBanner('CDN 資源暫時無法連線（離線模式），現已沿用快取介面；請連線後重新載入以啟用完整 3D 解壓與渲染。');
    }
  }, true);
  window.addEventListener('load', function () {
    if (typeof window.JSZip !== 'function') {
      showCdnBanner('JSZip CDN 暫時無法連線（離線模式），現已保留已儲存工作階段與介面；連線後按「重新載入」即可繼續開啟 .zip。');
    }
    refreshCacheStatus();
  });
  if (cdnRetry) cdnRetry.onclick = function () { window.location.reload(); };
  if (cacheBtn && cachePanel) {
    cacheBtn.onclick = function () {
      var willShow = cachePanel.classList.contains('hidden');
      cachePanel.classList.toggle('hidden', !willShow);
      cacheBtn.setAttribute('aria-expanded', String(willShow));
      if (willShow) { if (csMsg) csMsg.textContent = ''; refreshCacheStatus(); }
    };
  }
  if (cacheClose && cachePanel && cacheBtn) {
    cacheClose.onclick = function () { cachePanel.classList.add('hidden'); cacheBtn.setAttribute('aria-expanded', 'false'); };
  }
  if (cacheRefresh) cacheRefresh.onclick = refreshCacheStatus;
  if (clearCacheBtn) {
    clearCacheBtn.onclick = function () {
      if (!window.caches || typeof window.caches.keys !== 'function') {
        if (csMsg) csMsg.textContent = '目前環境不支援 Cache API。';
        return;
      }
      window.caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (k) { return window.caches.delete(k); }));
      }).then(function () {
        if (csMsg) csMsg.textContent = '已清除離線快取，重新載入後將重建快取。';
        refreshCacheStatus();
      }).catch(function () {
        if (csMsg) csMsg.textContent = '清除快取失敗，請稍後再試。';
      });
    };
  }
  if (clearStateBtn) {
    clearStateBtn.onclick = function () {
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      if (typeof window.__csdiClearSessionState === 'function') {
        window.__csdiClearSessionState();
      }
      if (csMsg) csMsg.textContent = '已清除已存工作階段與書籤紀錄。';
      refreshCacheStatus();
    };
  }
  window.__csdiRefreshCacheStatus = refreshCacheStatus;
  updateOnlineBadge();

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(function (reg) {
      if (typeof reg.update === 'function') reg.update().catch(function () {});
      var watch = function (w) {
        if (!w) return;
        w.addEventListener('statechange', function () {
          if (w.state === 'installed' || w.state === 'activated') refreshCacheStatus();
        });
      };
      watch(reg.installing);
      watch(reg.waiting);
      refreshCacheStatus();
      navigator.serviceWorker.ready.then(refreshCacheStatus);
    }).catch(function () {
      if (csSw) csSw.textContent = '未註冊（無 sw.js）';
    });
  }
})();
</script>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BlobReader, BlobWriter, TextWriter, ZipReader, configure as configureZipJs } from '@zip.js/zip.js';

configureZipJs({ useWebWorkers: false });
const ZIP64_BOUNDARY_BYTES = 2 * 1024 * 1024 * 1024;
const JSZIP_LEGACY_MAX_BYTES = 512 * 1024 * 1024;

const TEXTURE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp']);
const MTL_MAP_DIRS = new Set(['map_ka','map_kd','map_ks','map_ke','map_ns','map_d','map_bump','bump','disp','decal','refl','norm']);

function detectSoftwareGl() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const p = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(p) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch { return true; }
}

const isSoftwareGl = detectSoftwareGl();
const nativeDpr = Math.min(window.devicePixelRatio || 1, 2.5);
const mem = navigator.deviceMemory || null;
const cores = navigator.hardwareConcurrency || 4;
const deviceTier = isSoftwareGl ? 'Low' : ((mem !== null && mem <= 3) || cores <= 4) ? 'Low' : ((mem !== null && mem >= 8 && cores >= 8) ? 'High' : 'Mid');

let modeSetting = 'auto';
let liveFps = 60;
let isCurrentlyLoading = false;

function getEffectiveMode() {
  if (modeSetting !== 'auto') return modeSetting;
  if (liveFps > 0 && liveFps < 24) return 'power-save';
  if (deviceTier === 'Low') return 'power-save';
  if ((liveFps > 0 && liveFps < 45) || deviceTier === 'Mid') return 'balanced';
  return 'turbo';
}

function getThrottleConfig() {
  const m = getEffectiveMode();
  if (m === 'power-save') return { mode: m, label: 'Power Save', texBatch: 1, texPause: 40, meshChunk: 4, meshPause: 18, maxTex: 512, yieldBudgetMs: 0, loadDpr: 1, idleDpr: isSoftwareGl ? 1 : Math.min(nativeDpr, 1.25) };
  if (m === 'balanced') return { mode: m, label: 'Balanced', texBatch: 3, texPause: 16, meshChunk: 12, meshPause: 8, maxTex: 1024, yieldBudgetMs: 16, loadDpr: 1, idleDpr: isSoftwareGl ? 1 : Math.min(nativeDpr, 1.75) };
  return { mode: m, label: 'Turbo', texBatch: 8, texPause: 0, meshChunk: 32, meshPause: 0, maxTex: 2048, yieldBudgetMs: 16, loadDpr: isSoftwareGl ? 1 : Math.min(nativeDpr, 1.5), idleDpr: isSoftwareGl ? 1 : Math.min(nativeDpr, 2) };
}

const LARGE_OBJ_BYTES = 12 * 1024 * 1024;
function createTimeSliceYielder() {
  let last = performance.now();
  return {
    reset() { last = performance.now(); },
    async maybeYield(budgetMs, pauseMs) {
      const now = performance.now();
      if (budgetMs > 0 && now - last < budgetMs && pauseMs <= 0) return;
      await yieldMain(pauseMs || 0);
      last = performance.now();
    }
  };
}
function waitNextFrameOrTimeout(fallbackMs) {
  const fb = fallbackMs || 60;
  return new Promise((res) => {
    if (typeof requestAnimationFrame !== 'function') { setTimeout(res, 0); return; }
    let done = false, rafId = 0;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(t);
      if (typeof cancelAnimationFrame === 'function' && rafId) cancelAnimationFrame(rafId);
      res();
    };
    const t = setTimeout(finish, fb);
    rafId = requestAnimationFrame(finish);
  });
}
function yieldMain(ms) {
  return ms <= 0 ? waitNextFrameOrTimeout(60) : new Promise(res => setTimeout(() => waitNextFrameOrTimeout(60).then(res), ms));
}
function fmtBytes(b) {
  if (!b || b <= 0) return '0 KB';
  const gb = b / (1024 * 1024 * 1024);
  if (gb >= 1) return gb.toFixed(2) + ' GB';
  const mb = b / (1024 * 1024);
  return mb < 0.1 ? Math.max(1, Math.round(b / 1024)) + ' KB' : mb.toFixed(1) + ' MB';
}
function normPath(raw) {
  const cleaned = raw.replace(/\\\\/g, '/').replace(/^blob:https?:\\/\\/[^/]+\\//i, '').trim();
  const out = [];
  for (const s of cleaned.split('/')) {
    if (!s || s === '.') continue;
    if (s === '..') out.pop(); else out.push(s);
  }
  return out.join('/').toLowerCase();
}
function origName(p) { return p.replace(/\\\\/g, '/').split('/').pop() || p; }
function baseName(p) { return origName(p).toLowerCase(); }
function extOf(p) { const b = baseName(p); const i = b.lastIndexOf('.'); return i >= 0 ? b.slice(i + 1) : ''; }
function stemOf(p) { const b = baseName(p); const i = b.lastIndexOf('.'); return i >= 0 ? b.slice(0, i) : b; }
function dirOf(p) { const n = normPath(p); const i = n.lastIndexOf('/'); return i >= 0 ? n.slice(0, i) : ''; }
function natCmp(a, b) { return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }); }
const SUPPORTED_EXT = new Set(['obj', 'mtl', 'jpg', 'jpeg', 'png', 'webp', 'bmp']);
function isJunkAssetPath(rawPath) {
  const norm = String(rawPath || '').replace(/\\\\/g, '/').replace(/^\\/+/, '');
  if (!norm || norm.endsWith('/')) return true;
  const segs = norm.toLowerCase().split('/').filter(Boolean);
  if (!segs.length) return true;
  for (const s of segs) {
    if (s === '__macosx' || s === '.thumbnails' || s === 'thumbnails' || s === '.trashed' || s === 'cache' || s === '.cache') return true;
    if (s.startsWith('.trashed-') || s.startsWith('._') || s.startsWith('thumbcache')) return true;
    if (s === '.ds_store' || s === 'thumbs.db' || s === 'desktop.ini') return true;
  }
  const base = segs[segs.length - 1];
  return base.endsWith('.thm') || base.endsWith('.tmp') || base.endsWith('.part');
}
function isSupportedAssetPath(rawPath) {
  return !isJunkAssetPath(rawPath) && SUPPORTED_EXT.has(extOf(rawPath));
}
function filterFolderFiles(fileList) {
  const valid = [];
  let skipped = 0;
  let rootName = '';
  for (let i = 0; i < fileList.length; i++) {
    const f = fileList[i];
    const rel = String(f.webkitRelativePath || f.name || '').replace(/\\\\/g, '/').replace(/^\\.\\//, '').replace(/^\\/+/, '');
    if (!rootName && rel.includes('/')) rootName = rel.split('/')[0] || '';
    if (!isSupportedAssetPath(rel)) { skipped++; continue; }
    valid.push({ path: rel, file: f });
  }
  return { valid, skipped, rootName };
}
function parseShareLaunchParams(search) {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const raw = (params.get('file') || params.get('zip') || params.get('url') || params.get('src') || params.get('share_url') || '').trim();
  const title = params.get('title') || params.get('name') || null;
  if (!raw || /^(?:javascript|vbscript|data):/i.test(raw)) return { fileUrl: null, title };
  const okAbs = /^(?:https?|blob):/i.test(raw);
  const okRel = /^(\\/|\\.\\/|\\.\\.\\/|[A-Za-z0-9_\\-.])/.test(raw) && !/^[a-zA-Z]+:/.test(raw);
  return { fileUrl: (okAbs || okRel) ? raw : null, title };
}

function parseTileId(name) {
  const stem = origName(name).replace(/\\.[^.]+$/, '').trim();
  const nums = (stem.match(/-?\\d+(?:\\.\\d+)?/g) || []).map(Number).filter(Number.isFinite);
  const xy = stem.match(/(?:^|[_\\-\\s])X([+-]?\\d+(?:\\.\\d+)?)[_\\-\\s]+Y([+-]?\\d+(?:\\.\\d+)?)(?:[_\\-\\s]+Z?([+-]?\\d+(?:\\.\\d+)?))?/i);
  if (xy) {
    const x = Number(xy[1]), y = Number(xy[2]), z = xy[3] !== undefined ? Number(xy[3]) : undefined;
    return { kind: 'coord', x, y, z, nums: z !== undefined ? [x,y,z] : [x,y], label: 'X' + x + ' Y' + y + (z !== undefined ? ' #' + z : ''), key: 'c_' + x + '_' + y + (z !== undefined ? '_' + z : '') };
  }
  const tc = stem.match(/(?:tile|block|chunk|grid|cell)?[_\\-\\s]*([+-]\\d+(?:\\.\\d+)?)[_\\-\\s]+([+-]\\d+(?:\\.\\d+)?)(?:[_\\-\\s]+([+-]?\\d+(?:\\.\\d+)?))?/i)
    || stem.match(/(?:^|[_\\-\\s])(?:tile|block|chunk|grid|cell)[_\\-\\s]+(\\d+(?:\\.\\d+)?)[_\\-\\s]+(\\d+(?:\\.\\d+)?)(?:[_\\-\\s]+(\\d+(?:\\.\\d+)?))?/i);
  if (tc) {
    const x = Number(tc[1]), y = Number(tc[2]), z = tc[3] !== undefined ? Number(tc[3]) : undefined;
    const f = v => (v >= 0 ? '+' : '') + v;
    return { kind: 'coord', x, y, z, nums: z !== undefined ? [x,y,z] : [x,y], label: '(' + f(x) + ', ' + f(y) + (z !== undefined ? ', ' + z : '') + ')', key: 'c_' + x + '_' + y + (z !== undefined ? '_' + z : '') };
  }
  const sh = stem.match(/(?:^|[^A-Za-z0-9])(\\d{1,2})[-_]?([NS][EW])[-_]?(\\d{1,2})([A-D])?(?:[-_](\\d+))?(?:$|[^A-Za-z0-9])/i);
  if (sh) {
    const sn = Number(sh[1]), sq = sh[2].toUpperCase(), ssub = Number(sh[3]), sl = (sh[4] || '').toUpperCase(), si = sh[5] !== undefined ? Number(sh[5]) : undefined;
    const label = sn + '-' + sq + '-' + ssub + sl + (si !== undefined ? '-' + si : '');
    return { kind: 'sheet', sn, sq, ssub, sl, si, nums: si !== undefined ? [sn,ssub,si] : [sn,ssub], label, key: 's_' + label.toLowerCase() };
  }
  if (nums.length) {
    return { kind: 'numeric', nums, label: '#' + nums[nums.length - 1], key: stem.toLowerCase() };
  }
  return { kind: 'alpha', nums: [], label: stem.slice(0, 14) || 'Tile', key: stem.toLowerCase() };
}

const KIND_ORD = { coord: 0, sheet: 1, numeric: 2, alpha: 3 };
function cmpTileIds(a, b) {
  const A = a.parsedId, B = b.parsedId;
  if (A.kind !== B.kind) return KIND_ORD[A.kind] - KIND_ORD[B.kind];
  if (A.kind === 'coord') {
    if (A.x !== B.x) return A.x - B.x;
    if (A.y !== B.y) return A.y - B.y;
    if ((A.z ?? -Infinity) !== (B.z ?? -Infinity)) return (A.z ?? -Infinity) - (B.z ?? -Infinity);
  } else if (A.kind === 'sheet') {
    if (A.sn !== B.sn) return A.sn - B.sn;
    if (A.sq !== B.sq) return A.sq.localeCompare(B.sq);
    if (A.ssub !== B.ssub) return A.ssub - B.ssub;
    if (A.sl !== B.sl) return A.sl.localeCompare(B.sl);
    if ((A.si ?? -1) !== (B.si ?? -1)) return (A.si ?? -1) - (B.si ?? -1);
  } else if (A.kind === 'numeric') {
    const len = Math.max(A.nums.length, B.nums.length);
    for (let i = 0; i < len; i++) {
      if (A.nums[i] === undefined) return -1;
      if (B.nums[i] === undefined) return 1;
      if (A.nums[i] !== B.nums[i]) return A.nums[i] - B.nums[i];
    }
  }
  const fc = natCmp(a.folder || '', b.folder || '');
  if (fc !== 0) return fc;
  return natCmp(a.objName, b.objName);
}
function sortTiles(tiles, mode) {
  const arr = [...tiles];
  if (mode === 'id-asc') return arr.sort(cmpTileIds);
  if (mode === 'id-desc') return arr.sort((a, b) => cmpTileIds(b, a));
  if (mode === 'filename') return arr.sort((a, b) => natCmp(a.folder || '', b.folder || '') || natCmp(a.objName, b.objName));
  return arr.sort((a, b) => (b.totalSize - a.totalSize) || natCmp(a.objName, b.objName));
}

function normalizeMtl(text) {
  return text.split(/\\r?\\n/).map(line => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return line;
    const sp = t.search(/\\s/);
    if (sp < 0) return line;
    const dir = t.slice(0, sp).toLowerCase();
    if (!MTL_MAP_DIRS.has(dir)) return line;
    const tokens = t.slice(sp).trim().split(/\\s+/);
    let idx = 0;
    while (idx < tokens.length - 1) {
      const k = tokens[idx];
      if (k === '-s' || k === '-o' || k === '-t') idx += 4;
      else if (k === '-mm') idx += 3;
      else if (k.startsWith('-')) idx += 2;
      else break;
    }
    if (idx >= tokens.length) idx = tokens.length - 1;
    const prefix = tokens.slice(0, idx).join(' ');
    const path = normPath(tokens.slice(idx).join(' '));
    return dir + ' ' + (prefix ? prefix + ' ' : '') + path;
  }).join('\\n');
}

function extractMtlTexRefs(text) {
  const refs = [];
  for (const raw of text.split(/\\r?\\n/)) {
    const m = raw.trim().match(/^(?:map_ka|map_kd|map_ks|map_ke|map_ns|map_d|map_bump|bump|disp|decal|refl|norm)\\s+(.+)$/i);
    if (!m) continue;
    const tokens = m[1].trim().split(/\\s+/);
    let idx = 0;
    while (idx < tokens.length - 1) {
      const k = tokens[idx];
      if (k === '-s' || k === '-o' || k === '-t') idx += 4;
      else if (k === '-mm') idx += 3;
      else if (k.startsWith('-')) idx += 2;
      else break;
    }
    refs.push(normPath(tokens.slice(Math.min(idx, tokens.length - 1)).join(' ')));
  }
  return refs;
}

// Three.js single renderer lifecycle
const host = document.getElementById('canvas-host');
const renderer = new THREE.WebGLRenderer({ antialias: !isSoftwareGl, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(nativeDpr, 2));
renderer.setSize(host.clientWidth, host.clientHeight);
renderer.domElement.style.touchAction = 'none';
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x090d16);
scene.fog = new THREE.FogExp2(0x090d16, 0.00018);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
pmrem.dispose();

const camera = new THREE.PerspectiveCamera(45, host.clientWidth / host.clientHeight, 0.5, 100000);
camera.position.set(160, 120, 160);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = !isSoftwareGl;
controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI * 0.495;
controls.maxDistance = 80000;
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

const ambientLight = new THREE.AmbientLight(0xffffff, 0.95);
scene.add(ambientLight);
scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.65));
const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.45);
keyLight.position.set(280, 420, 220);
scene.add(keyLight);
const grid = new THREE.GridHelper(600, 30, 0x334155, 0x1e293b);
scene.add(grid);
const stageGroup = new THREE.Group();
scene.add(stageGroup);

let renderBusy = false, renderDirty = false;
function requestRender() {
  if (renderBusy) { renderDirty = true; return; }
  renderBusy = true;
  requestAnimationFrame(() => {
    renderDirty = false;
    const damp = controls.enableDamping && controls.update();
    renderer.render(scene, camera);
    renderBusy = false;
    if (renderDirty || damp) requestRender();
  });
}
controls.addEventListener('change', () => {
  const t = getActiveTab();
  if (t) {
    t.camPos = [camera.position.x, camera.position.y, camera.position.z];
    t.camTarget = [controls.target.x, controls.target.y, controls.target.z];
    t.near = camera.near; t.far = camera.far;
    if (typeof scheduleSaveSession === 'function') scheduleSaveSession(450);
  }
  requestRender();
});
window.addEventListener('resize', () => {
  camera.aspect = host.clientWidth / host.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(host.clientWidth, host.clientHeight);
  requestRender();
});

// FPS Monitor
let fpsCount = 0, fpsStart = performance.now();
function fpsTick(now) {
  fpsCount++;
  const dt = now - fpsStart;
  if (dt >= 900) {
    liveFps = Math.max(1, Math.min(144, Math.round((fpsCount * 1000) / dt)));
    fpsCount = 0; fpsStart = now;
    updateTelemetryUI();
  }
  requestAnimationFrame(fpsTick);
}
requestAnimationFrame(fpsTick);

let queueChain = Promise.resolve();
function enqueueZipTask(fn) {
  const next = queueChain.then(fn, fn);
  queueChain = next.catch(() => {});
  return next;
}

// Multi-tab state & lightweight session persistence (no large ZIP/texture blobs stored)
const SESSION_STORAGE_KEY = 'csdi_3d_viewer_session_v1';
const SESSION_SCHEMA_VERSION = 1;
const MAX_PERSISTED_TABS = 12;
const MAX_PERSISTED_BOOKMARKS = 150;
const MAX_PERSISTED_ISSUES = 80;

let nextTabSeq = 1;
const tabs = [];
let activeTabId = null;
let saveTimer = null;
let emptyGuideCollapsed = false;

function yieldForPaint() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function updateProgressDom(tab) {
  if (!tab || activeTabId !== tab.id || tab.status !== 'loading') return;
  const titleEl = document.getElementById('progress-title');
  const stepEl = document.getElementById('progress-step');
  const fillEl = document.getElementById('progress-fill');
  const pctEl = document.getElementById('progress-pct');
  if (titleEl) titleEl.textContent = 'Loading ' + tab.title;
  if (stepEl) stepEl.textContent = tab.step || 'Processing...';
  if (fillEl) fillEl.style.width = (tab.progress || 0) + '%';
  if (pctEl) pctEl.textContent = (tab.progress || 0) + '%';
}

function setTabProgress(tab, percent, step, forceReset) {
  if (!tab) return;
  const clamped = Math.max(0, Math.min(100, Math.round(Number.isFinite(percent) ? percent : (tab.progress || 0))));
  if (forceReset) {
    tab.progress = clamped;
  } else {
    tab.progress = Math.max(tab.progress || 0, clamped);
  }
  if (step !== undefined) tab.step = step;
  updateProgressDom(tab);
}

function createTab() {
  const id = 'tab-' + (nextTabSeq++);
  const tab = {
    id, title: 'New Tab', fileName: '', sourceKind: 'zip', archiveId: null,
    status: 'empty', progress: 0, step: '', error: '', fatalIssue: null, issues: [],
    axisMode: 'z-up', wireframe: false,
    sortMode: 'id-asc', drawerOpen: false, drawerView: 'tiles', expanded: {},
    source: null, sourceMeta: null, zip: null, zipReader: null, zipEngine: 'zip.js', archiveBytes: 0, isZip64: false,
    tiles: [], tileBookmarks: [],
    loadedTileIds: [], loadedTileNames: [], pendingRestoreCamera: null,
    assetMaps: null, unassignedMtls: [], unassignedTexs: [],
    failedIds: new Set(), quickStats: {}, previewingIds: {}, usedWorker: false,
    loadedAssets: new Map(), sharedOrigin: null,
    vertices: 0, memBytes: 0, textures: 0,
    rootGroup: null, modelObject: null,
    camPos: [160, 120, 160], camTarget: [0, 10, 0], near: 0.5, far: 100000, defaultDist: 180
  };
  tabs.push(tab);
  return tab;
}

function buildSourceMetaFromFile(file) {
  return {
    name: (file && file.name) || 'local-file.zip',
    sizeBytes: (file && Number.isFinite(file.size)) ? Math.max(0, file.size) : 0,
    relativePath: (file && (file.webkitRelativePath || file.name)) || '',
    lastModified: (file && Number.isFinite(file.lastModified)) ? file.lastModified : 0,
    fileCount: 1,
  };
}

function buildSourceMetaFromFolder(files, label) {
  let total = 0, latest = 0, firstRel = '';
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (f && Number.isFinite(f.size)) total += Math.max(0, f.size);
    if (f && Number.isFinite(f.lastModified) && f.lastModified > latest) latest = f.lastModified;
    if (!firstRel && f && f.webkitRelativePath) firstRel = f.webkitRelativePath;
  }
  const rel = firstRel ? (firstRel.split('/')[0] || label) : label;
  return { name: label || rel || 'Local Folder', sizeBytes: total, relativePath: rel, lastModified: latest, fileCount: files.length };
}

function buildSessionSnapshot() {
  const ambientEl = document.getElementById('ambient-slider');
  const ambientIntensity = ambientEl ? parseFloat(ambientEl.value) || 0.95 : 0.95;
  return {
    schemaVersion: SESSION_SCHEMA_VERSION,
    savedAt: Date.now(),
    activeTabId: activeTabId || (tabs[0] && tabs[0].id) || 'tab-1',
    modeSetting,
    ambientIntensity,
    tabSeq: nextTabSeq,
    tabs: tabs.slice(0, MAX_PERSISTED_TABS).map(t => {
      const hasLiveTiles = t.tiles && t.tiles.length > 0;
      const loadedIds = hasLiveTiles ? Array.from(t.loadedAssets.keys()) : (t.loadedTileIds || []);
      const loadedSet = new Set(loadedIds);
      const loadedNames = hasLiveTiles
        ? t.tiles.filter(x => loadedSet.has(x.id)).map(x => x.objName)
        : (t.loadedTileNames || []);
      const bookmarks = hasLiveTiles
        ? t.tiles.slice(0, MAX_PERSISTED_BOOKMARKS).map(x => ({
            id: x.id, objPath: x.objPath, objName: x.objName, folder: x.folder || '',
            objSizeBytes: x.objSize || 0, totalSizeBytes: x.totalSize || 0,
            parsedId: x.parsedId, wasLoaded: loadedSet.has(x.id),
          }))
        : (t.tileBookmarks || []).slice(0, MAX_PERSISTED_BOOKMARKS);
      const cam = (t.camPos && t.camTarget)
        ? { position: [...t.camPos], target: [...t.camTarget], near: t.near || 0.5, far: t.far || 100000 }
        : null;
      return {
        id: t.id,
        title: t.title || 'New Tab',
        fileName: t.fileName || null,
        sourceKind: t.sourceKind || 'zip',
        sourceMeta: t.sourceMeta || null,
        lastStatus: t.status,
        progress: t.progress || 0,
        step: t.step || '',
        axisMode: t.axisMode === 'y-up' ? 'y-up' : 'z-up',
        wireframe: !!t.wireframe,
        sortMode: t.sortMode || 'id-asc',
        archiveId: t.archiveId || null,
        camera: cam,
        loadedTileIds: loadedIds.slice(0, MAX_PERSISTED_BOOKMARKS),
        loadedTileNames: loadedNames.slice(0, MAX_PERSISTED_BOOKMARKS),
        tileBookmarks: bookmarks,
        quickStatsByTileId: t.quickStats || {},
        issues: (t.issues || []).slice(-MAX_PERSISTED_ISSUES),
        fatalIssue: t.fatalIssue || null,
      };
    }),
  };
}

function saveSessionState() {
  const snap = buildSessionSnapshot();
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(snap));
  } catch {
    try {
      const minimal = {
        ...snap,
        tabs: snap.tabs.map(t => ({
          ...t,
          tileBookmarks: (t.tileBookmarks || []).slice(0, 20),
          issues: (t.issues || []).slice(-10),
          quickStatsByTileId: {},
        })),
      };
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(minimal));
    } catch {}
  }
  if (typeof window.__csdiRefreshCacheStatus === 'function') window.__csdiRefreshCacheStatus();
}

function scheduleSaveSession(delayMs = 260) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; saveSessionState(); }, delayMs);
}

function loadSessionState() {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!p || p.schemaVersion !== SESSION_SCHEMA_VERSION || !Array.isArray(p.tabs) || !p.tabs.length) return null;
    return p;
  } catch { return null; }
}

function clearSessionState() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try { localStorage.removeItem(SESSION_STORAGE_KEY); } catch {}
  while (tabs.length) disposeTabResources(tabs.pop());
  nextTabSeq = 1;
  modeSetting = 'auto';
  const modeSel = document.getElementById('mode-select');
  if (modeSel) modeSel.value = 'auto';
  const fresh = createTab();
  switchTab(fresh.id);
}
window.__csdiClearSessionState = clearSessionState;

function hydrateTabFromPersisted(pt) {
  const tab = createTab();
  tab.id = pt.id || tab.id;
  tab.title = pt.title || 'New Tab';
  tab.fileName = pt.fileName || '';
  tab.sourceKind = (pt.sourceKind === 'folder' || pt.sourceKind === 'url') ? pt.sourceKind : 'zip';
  tab.sourceMeta = pt.sourceMeta || null;
  tab.archiveBytes = (pt.sourceMeta && Number.isFinite(pt.sourceMeta.sizeBytes)) ? pt.sourceMeta.sizeBytes : 0;
  tab.isZip64 = tab.sourceKind !== 'folder' && tab.archiveBytes >= ZIP64_BOUNDARY_BYTES;
  tab.archiveId = pt.archiveId || null;
  tab.axisMode = pt.axisMode === 'y-up' ? 'y-up' : 'z-up';
  tab.wireframe = !!pt.wireframe;
  tab.sortMode = (pt.sortMode === 'id-desc' || pt.sortMode === 'filename' || pt.sortMode === 'size') ? pt.sortMode : 'id-asc';
  tab.issues = Array.isArray(pt.issues) ? pt.issues : [];
  tab.fatalIssue = pt.fatalIssue || null;
  tab.quickStats = pt.quickStatsByTileId && typeof pt.quickStatsByTileId === 'object' ? pt.quickStatsByTileId : {};
  tab.tileBookmarks = Array.isArray(pt.tileBookmarks) ? pt.tileBookmarks : [];
  tab.loadedTileIds = Array.isArray(pt.loadedTileIds) ? pt.loadedTileIds : [];
  tab.loadedTileNames = Array.isArray(pt.loadedTileNames) ? pt.loadedTileNames : [];
  if (pt.camera && Array.isArray(pt.camera.position) && Array.isArray(pt.camera.target)) {
    tab.camPos = pt.camera.position;
    tab.camTarget = pt.camera.target;
    tab.near = pt.camera.near || 0.5;
    tab.far = pt.camera.far || 100000;
    tab.pendingRestoreCamera = pt.camera;
  }
  const hasRecord = Boolean(tab.fileName || tab.sourceMeta || tab.tileBookmarks.length || tab.issues.length);
  tab.status = hasRecord ? 'restored' : 'empty';
  tab.progress = pt.progress || 0;
  tab.step = hasRecord ? '等待重新授權／掛載本機檔案' : '';
  return tab;
}

window.addEventListener('pagehide', () => { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; } saveSessionState(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; } saveSessionState(); } });

function makeIssue(severity, code, tileName, title, reason, suggestion, detail, tileId) {
  return {
    id: 'i-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    ts: Date.now(), severity, code, tileName, title, reason, suggestion,
    detail: detail || '', tileId: tileId || ''
  };
}

function getErrName(err) {
  if (err && typeof err.originalName === 'string') return err.originalName;
  return (err && err.name) ? String(err.name) : '';
}
function getErrMsg(err) {
  if (err && typeof err.originalMessage === 'string') return err.originalMessage;
  if (err && err.message) return String(err.message);
  return String(err || 'Unknown error');
}
function isPermissionErr(err) {
  const name = getErrName(err);
  const msg = getErrMsg(err);
  if (name === 'NotReadableError' || name === 'SecurityError') return true;
  return /permission problems that have occurred after a reference to a file was acquired|NotReadableError|SecurityError|could not be read.*permission|permission denied/i.test(msg);
}
function isZip64LimitErr(msg) {
  return /asked index = -\d+|ERR_UNSUPPORTED_FORMAT|ERR_UNSUPPORTED_UINT64|uint64|64-bit|zip64|exceeds maximum|offset.*negative/i.test(String(msg || ''));
}
function isZipTruncErr(msg) {
  return /ERR_EOCDR_NOT_FOUND|ERR_EOCDR_LOCATOR_ZIP64_NOT_FOUND|end of central directory|unexpected end of file|truncated|EOF reached/i.test(String(msg || ''));
}
function makeStageErr(stage, origErr, attempts, ctx) {
  const e = new Error(getErrMsg(origErr));
  e.stage = stage;
  e.originalName = getErrName(origErr) || 'Error';
  e.originalMessage = getErrMsg(origErr) || 'Unknown error';
  e.attempts = attempts || [];
  e.ctx = ctx || null;
  return e;
}
function formatErrDetail(err, ctx) {
  const name = getErrName(err) || 'Error';
  const msg = getErrMsg(err) || 'Unknown error';
  const effCtx = (err && err.ctx) ? err.ctx : ctx;
  let out = name + ': ' + msg;
  if (effCtx) {
    const parts = [];
    if (effCtx.fileSizeBytes > 0) parts.push('檔案大小：' + fmtBytes(effCtx.fileSizeBytes));
    parts.push('ZIP64：' + (effCtx.isZip64 ? '已啟用' : '否'));
    if (effCtx.engine) parts.push('引擎：' + effCtx.engine);
    out += '\\n檔案資訊：' + parts.join('｜');
  }
  if (err && Array.isArray(err.attempts) && err.attempts.length) {
    out += '\\n嘗試途徑：' + err.attempts.join(' → ');
  }
  return out;
}

function classifyErr(err, targetName, stage, ctx) {
  const effStage = (err && err.stage) ? err.stage : stage;
  const effCtx = (err && err.ctx) ? err.ctx : ctx;
  const msg = getErrMsg(err);
  const name = getErrName(err);
  const detail = formatErrDetail(err, effCtx);
  const sizeNote = effCtx && effCtx.fileSizeBytes > 0
    ? ('（' + fmtBytes(effCtx.fileSizeBytes) + (effCtx.isZip64 ? ' · ZIP64' : '') + '）')
    : '';

  // 1. Android file permission / content:// access lost MUST come BEFORE ZIP/CORRUPT_ZIP
  if (isPermissionErr(err)) {
    return makeIssue(
      'error',
      'FILE_PERMISSION_LOST',
      targetName,
      '檔案／資料夾存取權限已失效',
      'Android／系統檔案存取權限已失效' + sizeNote + '，請於檔案選擇器切換至本機 Download 資料夾重新授權或揀選 .zip／資料夾（避免由『最近』或搜尋結果揀檔）',
      '請按下方「重新授權此資料夾／檔案」，喺選擇器左側選單揀選本機儲存空間嘅「Download」／「下載」資料夾重新開啟。',
      detail
    );
  }
  // 2. ZIP64 (>2GB) / 32-bit offset overflow / unsupported compression method
  if (isZip64LimitErr(msg)) {
    return makeIssue(
      'error',
      'ZIP64_UNSUPPORTED',
      targetName,
      'ZIP64 超大型壓縮檔格式或偏移量受限',
      '檔案「' + targetName + '」' + sizeNote + ' 觸及 ZIP64／32-bit 偏移量上限或使用了瀏覽器未支援之壓縮演算法（例如 Deflate64 / BZIP2 / 加密）。',
      '系統已預設啟用 @zip.js/zip.js ZIP64 串流讀取；若原檔使用非標準壓縮或已加密，請改以標準 Deflate / Store 重新壓縮成 ZIP64，或解壓後用「選擇資料夾」開啟。',
      detail
    );
  }
  if (name === 'RangeError' || /out of memory|array buffer allocation|allocation failed|memory limit|cannot allocate/i.test(msg)) {
    return makeIssue('error', 'OUT_OF_MEMORY', targetName, '記憶體不足', '處理「' + targetName + '」' + sizeNote + ' 時瀏覽器記憶體耗盡。', '請切換至 Power Save 模式、關閉其他分頁，或利用按需串流逐個載入 Tile。', detail);
  }
  if (effStage === 'webgl' || /context lost|webgl/i.test(msg)) {
    return makeIssue('error', 'WEBGL_CONTEXT_LOST', targetName, 'WebGL 繪圖內容中斷', 'GPU 驅動或瀏覽器因負載過高回收 3D 內容。', '請按 Release All 並切換至 Power Save 模式再重新載入。', detail);
  }
  if (/no \\.obj file/i.test(msg)) {
    return makeIssue('error', 'EMPTY_ARCHIVE', targetName, '找不到有效的 .obj 模型檔', '「' + targetName + '」' + sizeNote + ' 不含任何有效嘅 .obj 3D 模型。', '請確認下載的是 CSDI OBJ 格式 .zip 或已解壓資料夾，且並非只有快取／垃圾檔。', detail);
  }
  if (effStage === 'file-read') {
    return makeIssue(
      'error',
      'FILE_READ_ERROR',
      targetName,
      '無法讀取本機檔案／資料夾（非壓縮檔損毀）',
      '瀏覽器未能讀取「' + targetName + '」' + sizeNote + ' 之位元組（串流分塊或權限檢查未通過）。',
      '請確認檔案或資料夾仍存在於本機「Download」資料夾且未有被其他 App 鎖定或同步中，再按「重新授權此資料夾／檔案」重試。',
      detail
    );
  }
  if (effStage === 'unzip' || isZipTruncErr(msg) || /central directory|bad crc|crc|invalid zip|not a zip|bad zip|corrupted zip|corrupt|invalid signature|signature|compressed data/i.test(msg)) {
    const truncated = isZipTruncErr(msg);
    return makeIssue(
      'error',
      'CORRUPT_ZIP',
      targetName,
      truncated ? 'ZIP 檔尾截斷／下載未完成' : 'ZIP 壓縮檔損毀或簽名錯誤',
      truncated
        ? '掃描 Central Directory 失敗，找不到檔尾 End of Central Directory / ZIP64 Locator，檔案「' + targetName + '」' + sizeNote + ' 可能尚未下載完成或於傳輸途中被截斷。'
        : '進入 ZIP 解壓階段後發生中央目錄／CRC／簽名錯誤，「' + targetName + '」' + sizeNote + ' 內部資料塊可能損毀。',
      truncated
        ? '請核對檔案大小是否與 CSDI 網站標示一致，建議重新下載完整 .zip 後再匯入。'
        : '請從 CSDI 門戶重新下載，或改用「選擇資料夾」載入已成功解壓的內容。',
      detail
    );
  }
  return makeIssue('error', 'TILE_LOAD_ERROR', targetName, 'Tile 解析或載入失敗', '載入「' + targetName + '」' + sizeNote + ' 時發生異常。', '請檢查是否缺 .mtl 或貼圖，或略過此 Tile 繼續瀏覽。', detail);
}

function readViaFileReader(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error('FileReader did not return an ArrayBuffer.'));
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader failed to read file.'));
    reader.onabort = () => reject(new DOMException('File reading aborted', 'AbortError'));
    reader.readAsArrayBuffer(file);
  });
}

async function readViaStream(file, onChunkProgress) {
  const reader = file.stream().getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        total += value.byteLength;
        if (onChunkProgress && file.size > 0) {
          onChunkProgress(Math.min(100, Math.round((total / file.size) * 100)));
        }
      }
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  const merged = new Uint8Array(total);
  let off = 0;
  for (const ch of chunks) { merged.set(ch, off); off += ch.byteLength; }
  return merged.buffer;
}

function buildFlatAssetMaps(entries) {
  const pathMap = new Map(), baseMap = new Map(), stemMap = new Map();
  for (const e of entries) {
    const p = e.path;
    const np = normPath(p);
    if (!pathMap.has(np)) pathMap.set(np, p);
    const bn = baseName(p);
    if (!baseMap.has(bn)) baseMap.set(bn, p);
    const st = stemOf(p);
    if (!stemMap.has(st)) stemMap.set(st, p);
  }
  return { pathMap, baseMap, stemMap };
}

function countUniqueObjFolders(tiles) {
  const dirs = new Set();
  for (const t of tiles) dirs.add((t.folder || '').toLowerCase());
  return dirs.size;
}

// Chunked byte-level streaming OBJ parser (runs inside an inline Web Worker with Transferables).
const OBJ_PARSE_CHUNK_BYTES = 2 * 1024 * 1024;
const OBJ_WORKER_CODE = [
  'const POW10 = new Float64Array(61);',
  'for (let i = -30; i <= 30; i++) POW10[i + 30] = Math.pow(10, i);',
  'const isSp = (c) => c === 32 || c === 9 || c === 13;',
  'const skipSp = (b, p, e) => { while (p < e && isSp(b[p])) p++; return p; };',
  'function parseF(b, s, e) {',
  '  let p = skipSp(b, s, e); if (p >= e) return { v: 0, n: p };',
  '  let sg = 1; if (b[p] === 45) { sg = -1; p++; } else if (b[p] === 43) p++;',
  '  let iv = 0, dg = 0; while (p < e) { const d = b[p] - 48; if (d < 0 || d > 9) break; iv = iv * 10 + d; dg++; p++; }',
  '  let fv = 0, fs = 1; if (p < e && b[p] === 46) { p++; while (p < e) { const d = b[p] - 48; if (d < 0 || d > 9) break; if (fs < 1e15) { fv = fv * 10 + d; fs *= 10; } dg++; p++; } }',
  '  if (!dg) { while (p < e && !isSp(b[p]) && b[p] !== 35) p++; return { v: 0, n: p }; }',
  '  let val = iv + (fs > 1 ? fv / fs : 0);',
  '  if (p < e && (b[p] === 101 || b[p] === 69)) {',
  '    p++; let es = 1; if (p < e && b[p] === 45) { es = -1; p++; } else if (p < e && b[p] === 43) p++;',
  '    let ex = 0; while (p < e) { const d = b[p] - 48; if (d < 0 || d > 9) break; ex = ex * 10 + d; p++; }',
  '    const se = es * ex; val *= (se >= -30 && se <= 30) ? POW10[se + 30] : Math.pow(10, se);',
  '  }',
  '  return { v: sg * val, n: p };',
  '}',
  'function parseI(b, s, e) {',
  '  let p = s; if (p >= e) return { v: 0, ok: false, n: p };',
  '  let sg = 1; if (b[p] === 45) { sg = -1; p++; } else if (b[p] === 43) p++;',
  '  let iv = 0, ok = false; while (p < e) { const d = b[p] - 48; if (d < 0 || d > 9) break; iv = iv * 10 + d; ok = true; p++; }',
  '  return { v: ok ? sg * iv : 0, ok, n: p };',
  '}',
  'class GF32 {',
  '  constructor(cap) { this.buf = new Float32Array(cap || 1024); this.len = 0; }',
  '  grow(ex) { const need = this.len + ex; if (need <= this.buf.length) return; let nc = Math.ceil(this.buf.length * 1.5); if (nc < need) nc = need; const nb = new Float32Array(nc); nb.set(this.buf.subarray(0, this.len)); this.buf = nb; }',
  '  p3(a, b, c) { this.grow(3); const l = this.len; this.buf[l] = a; this.buf[l + 1] = b; this.buf[l + 2] = c; this.len = l + 3; }',
  '  p2(a, b) { this.grow(2); const l = this.len; this.buf[l] = a; this.buf[l + 1] = b; this.len = l + 2; }',
  '  trim() { if (!this.len) return new Float32Array(0); return this.len === this.buf.length ? this.buf : this.buf.slice(0, this.len); }',
  '}',
  'class GU32 {',
  '  constructor(cap) { this.buf = new Uint32Array(cap || 32); this.len = 0; }',
  '  push(v) { if (this.len >= this.buf.length) { const nb = new Uint32Array(Math.ceil(this.buf.length * 1.5)); nb.set(this.buf); this.buf = nb; } this.buf[this.len++] = v >>> 0; }',
  '}',
  'function flatNormals(pos) {',
  '  const out = new Float32Array(pos.length);',
  '  for (let i = 0; i + 8 < pos.length; i += 9) {',
  '    const ax = pos[i], ay = pos[i+1], az = pos[i+2];',
  '    const bx = pos[i+3]-ax, by = pos[i+4]-ay, bz = pos[i+5]-az;',
  '    const cx = pos[i+6]-ax, cy = pos[i+7]-ay, cz = pos[i+8]-az;',
  '    let nx = by*cz - bz*cy, ny = bz*cx - bx*cz, nz = bx*cy - by*cx;',
  '    const il = Math.hypot(nx, ny, nz);',
  '    if (il > 1e-12) { nx /= il; ny /= il; nz /= il; } else { nx = 0; ny = 0; nz = 1; }',
  '    out[i]=nx; out[i+1]=ny; out[i+2]=nz; out[i+3]=nx; out[i+4]=ny; out[i+5]=nz; out[i+6]=nx; out[i+7]=ny; out[i+8]=nz;',
  '  }',
  '  return out;',
  '}',
  'self.onmessage = async (ev) => {',
  '  try {',
  '    const req = ev.data; const blob = req.blob; const chunkBytes = req.chunkBytes || 2097152;',
  '    const dec = new TextDecoder("utf-8");',
  '    const posPool = new GF32(4096), uvPool = new GF32(4096), normPool = new GF32(4096);',
  '    const buckets = new Map();',
  '    const getB = (n) => { let b = buckets.get(n); if (!b) { b = { name: n, pos: new GF32(1024), norm: new GF32(1024), uv: new GF32(1024), hasN: false, hasU: false }; buckets.set(n, b); } return b; };',
  '    let active = getB(""); let mtllib = null; let faces = 0; let left = null; let bytesRead = 0; let lastEmit = 0;',
  '    const fV = new GU32(16), fVt = new GU32(16), fVn = new GU32(16), hVt = new Uint8Array(256), hVn = new Uint8Array(256);',
  '    const resI = (r, c) => r > 0 ? r - 1 : (r < 0 ? c + r : -1);',
  '    const emitV = (bk, vi, ti, hasT, ni, hasN) => {',
  '      const pa = posPool.buf, po = vi * 3;',
  '      if (po >= 0 && po + 2 < posPool.len) bk.pos.p3(pa[po], pa[po+1], pa[po+2]); else bk.pos.p3(0,0,0);',
  '      if (hasT) { const ua = uvPool.buf, uo = ti * 2; if (uo >= 0 && uo + 1 < uvPool.len) { bk.uv.p2(ua[uo], ua[uo+1]); bk.hasU = true; } else bk.uv.p2(0,0); } else if (bk.hasU) bk.uv.p2(0,0);',
  '      if (hasN) { const na = normPool.buf, no = ni * 3; if (no >= 0 && no + 2 < normPool.len) { bk.norm.p3(na[no], na[no+1], na[no+2]); bk.hasN = true; } else bk.norm.p3(0,0,1); } else if (bk.hasN) bk.norm.p3(0,0,1);',
  '    };',
  '    const parseLine = (b, st, re) => {',
  '      let s = skipSp(b, st, re); if (s >= re || b[s] === 35) return;',
  '      let e = re; for (let k = s; k < re; k++) if (b[k] === 35) { e = k; break; }',
  '      while (e > s && isSp(b[e-1])) e--; if (s >= e) return;',
  '      const b0 = b[s];',
  '      if (b0 === 118) {',
  '        const b1 = s + 1 < e ? b[s+1] : 0;',
  '        if (isSp(b1)) { const r0 = parseF(b, s+2, e), r1 = parseF(b, r0.n, e), r2 = parseF(b, r1.n, e); posPool.p3(r0.v, r1.v, r2.v); return; }',
  '        if (b1 === 116 && s + 2 < e && isSp(b[s+2])) { const r0 = parseF(b, s+3, e), r1 = parseF(b, r0.n, e); uvPool.p2(r0.v, r1.v); return; }',
  '        if (b1 === 110 && s + 2 < e && isSp(b[s+2])) { const r0 = parseF(b, s+3, e), r1 = parseF(b, r0.n, e), r2 = parseF(b, r1.n, e); normPool.p3(r0.v, r1.v, r2.v); return; }',
  '        return;',
  '      }',
  '      if (b0 === 102 && s + 1 < e && isSp(b[s+1])) {',
  '        let p = skipSp(b, s+2, e); fV.len = 0; fVt.len = 0; fVn.len = 0;',
  '        const vc = Math.floor(posPool.len / 3), tc = Math.floor(uvPool.len / 2), nc = Math.floor(normPool.len / 3);',
  '        let cnt = 0, anyT = false, anyN = false;',
  '        while (p < e) {',
  '          const vt = parseI(b, p, e); p = vt.n; if (!vt.ok) { while (p < e && !isSp(b[p])) p++; p = skipSp(b, p, e); continue; }',
  '          const vi = resI(vt.v, vc); let ti = 0, ht = false, ni = 0, hn = false;',
  '          if (p < e && b[p] === 47) {',
  '            p++; if (p < e && b[p] !== 47) { const t = parseI(b, p, e); p = t.n; if (t.ok) { ti = resI(t.v, tc); ht = ti >= 0 && ti < tc; } }',
  '            if (p < e && b[p] === 47) { p++; const n = parseI(b, p, e); p = n.n; if (n.ok) { ni = resI(n.v, nc); hn = ni >= 0 && ni < nc; } }',
  '          }',
  '          while (p < e && !isSp(b[p])) p++; p = skipSp(b, p, e);',
  '          if (vi < 0 || vi >= vc) continue;',
  '          fV.push(vi); fVt.push(ht ? ti : 0); fVn.push(hn ? ni : 0);',
  '          if (cnt < 256) { hVt[cnt] = ht ? 1 : 0; hVn[cnt] = hn ? 1 : 0; }',
  '          if (ht) anyT = true; if (hn) anyN = true; cnt++;',
  '        }',
  '        if (cnt >= 3) {',
  '          const cv = Math.floor(active.pos.len / 3);',
  '          if (anyT && !active.hasU) { for (let q = 0; q < cv; q++) active.uv.p2(0,0); active.hasU = true; }',
  '          if (anyN && !active.hasN) { for (let q = 0; q < cv; q++) active.norm.p3(0,0,1); active.hasN = true; }',
  '          const v0 = fV.buf[0], t0 = fVt.buf[0], n0 = fVn.buf[0], ht0 = hVt[0] === 1, hn0 = hVn[0] === 1;',
  '          for (let k = 1; k + 1 < cnt; k++) {',
  '            emitV(active, v0, t0, ht0, n0, hn0);',
  '            emitV(active, fV.buf[k], fVt.buf[k], k < 256 && hVt[k] === 1, fVn.buf[k], k < 256 && hVn[k] === 1);',
  '            emitV(active, fV.buf[k+1], fVt.buf[k+1], k+1 < 256 && hVt[k+1] === 1, fVn.buf[k+1], k+1 < 256 && hVn[k+1] === 1);',
  '          }',
  '          faces++;',
  '        }',
  '        return;',
  '      }',
  '      if (b0 === 117 && e - s >= 7 && b[s+1] === 115 && b[s+2] === 101 && b[s+3] === 109 && b[s+4] === 116 && b[s+5] === 108 && isSp(b[s+6])) {',
  '        active = getB(dec.decode(b.subarray(skipSp(b, s+7, e), e)).trim()); return;',
  '      }',
  '      if (mtllib === null && (b0 === 109 || b0 === 77) && e - s >= 7 && (b[s+1]===116||b[s+1]===84) && (b[s+2]===108||b[s+2]===76) && (b[s+3]===108||b[s+3]===76) && (b[s+4]===105||b[s+4]===73) && (b[s+5]===98||b[s+5]===66) && isSp(b[s+6])) {',
  '        const nm = dec.decode(b.subarray(skipSp(b, s+7, e), e)).trim(); if (nm) mtllib = nm;',
  '      }',
  '    };',
  '    const total = blob.size;',
  '    for (let off = 0; off < total; off += chunkBytes) {',
  '      const end = Math.min(total, off + chunkBytes);',
  '      const ab = await blob.slice(off, end).arrayBuffer();',
  '      const chunk = new Uint8Array(ab); bytesRead += chunk.byteLength;',
  '      let data = chunk;',
  '      if (left && left.byteLength) { data = new Uint8Array(left.byteLength + chunk.byteLength); data.set(left, 0); data.set(chunk, left.byteLength); left = null; }',
  '      let ls = 0; for (let i = 0; i < data.byteLength; i++) if (data[i] === 10) { parseLine(data, ls, i); ls = i + 1; }',
  '      if (ls < data.byteLength) left = data.slice(ls);',
  '      const now = Date.now(); if (now - lastEmit >= 120 || end >= total) { lastEmit = now; self.postMessage({ type: "progress", bytesRead, totalBytes: total, vertices: Math.floor(posPool.len / 3), faces, phase: "parsing" }); }',
  '    }',
  '    if (left && left.byteLength) parseLine(left, 0, left.byteLength);',
  '    self.postMessage({ type: "progress", bytesRead, totalBytes: total, vertices: Math.floor(posPool.len / 3), faces, phase: "finalizing" });',
  '    const meshes = []; const transfer = []; let totalVerts = 0, totalTris = 0;',
  '    for (const bk of buckets.values()) {',
  '      const vc = Math.floor(bk.pos.len / 3); if (vc < 3) continue;',
  '      const positions = bk.pos.trim(); transfer.push(positions.buffer);',
  '      const normals = (bk.hasN && bk.norm.len >= vc * 3) ? bk.norm.trim() : flatNormals(positions); transfer.push(normals.buffer);',
  '      let uvs = null; if (bk.hasU && bk.uv.len >= vc * 2) { uvs = bk.uv.trim(); transfer.push(uvs.buffer); }',
  '      meshes.push({ materialName: bk.name, positions, normals, uvs, vertexCount: vc, triangleCount: Math.floor(vc / 3) });',
  '      totalVerts += vc; totalTris += Math.floor(vc / 3);',
  '    }',
  '    self.postMessage({ type: "done", result: { meshes, mtllib, bytesRead, totalBytes: total, totalVertices: totalVerts, totalTriangles: totalTris, faces } }, transfer);',
  '  } catch (err) { self.postMessage({ type: "error", message: (err && err.message) ? err.message : String(err) }); }',
  '};',
].join(String.fromCharCode(10));

function extractMtllibFromBytes(bytes) {
  const limit = Math.min(bytes.length, 8192);
  const dec = new TextDecoder('utf-8');
  let p = 0;
  while (p < limit) {
    let nl = p; while (nl < limit && bytes[nl] !== 10) nl++;
    let s = p; while (s < nl && (bytes[s] === 32 || bytes[s] === 9 || bytes[s] === 13)) s++;
    if (nl - s >= 7 && (bytes[s]===109||bytes[s]===77) && (bytes[s+1]===116||bytes[s+1]===84) && (bytes[s+2]===108||bytes[s+2]===76) && (bytes[s+3]===108||bytes[s+3]===76) && (bytes[s+4]===105||bytes[s+4]===73) && (bytes[s+5]===98||bytes[s+5]===66) && (bytes[s+6]===32||bytes[s+6]===9)) {
      let e = nl; for (let k = s + 7; k < nl; k++) if (bytes[k] === 35) { e = k; break; }
      const nm = dec.decode(bytes.subarray(s + 7, e)).trim();
      if (nm) return nm;
    }
    p = nl + 1;
  }
  return null;
}

function parseObjBlobInWorker(blob, onProgress, isCancelled) {
  return new Promise((resolve, reject) => {
    if (isCancelled && isCancelled()) { reject(new DOMException('Loading cancelled', 'AbortError')); return; }
    let worker = null, workerUrl = '', settled = false, poll = null;
    const cleanup = () => {
      if (poll) { clearInterval(poll); poll = null; }
      if (worker) { worker.onmessage = null; worker.onerror = null; try { worker.terminate(); } catch (e) {} worker = null; }
      if (workerUrl) { try { URL.revokeObjectURL(workerUrl); } catch (e) {} workerUrl = ''; }
    };
    try {
      workerUrl = URL.createObjectURL(new Blob([OBJ_WORKER_CODE], { type: 'text/javascript' }));
      worker = new Worker(workerUrl);
    } catch (e) {
      cleanup();
      reject(new Error('Failed to start OBJ parser Web Worker: ' + (e && e.message ? e.message : String(e))));
      return;
    }
    poll = setInterval(() => {
      if (isCancelled && isCancelled() && !settled) {
        settled = true; cleanup(); reject(new DOMException('Loading cancelled', 'AbortError'));
      }
    }, 60);
    worker.onmessage = (ev) => {
      if (settled) return;
      const m = ev.data; if (!m) return;
      if (m.type === 'progress') { if (onProgress) onProgress(m); }
      else if (m.type === 'done') { settled = true; cleanup(); resolve(m.result); }
      else if (m.type === 'error') { settled = true; cleanup(); reject(new Error(m.message || 'OBJ Worker failed')); }
    };
    worker.onerror = (err) => {
      if (settled) return;
      settled = true; cleanup(); reject(new Error((err && err.message) || 'OBJ Worker error'));
    };
    worker.postMessage({ blob, chunkBytes: OBJ_PARSE_CHUNK_BYTES });
  });
}

function buildGroupFromParsedObj(parsed, mats, tileName) {
  const group = new THREE.Group();
  group.name = tileName;
  const matMap = new Map();
  if (mats && mats.materials) {
    for (const [k, v] of Object.entries(mats.materials)) {
      if (v) { matMap.set(k, v); matMap.set(k.toLowerCase(), v); }
    }
  }
  let defMat = null;
  const getDef = () => { if (!defMat) defMat = new THREE.MeshLambertMaterial({ color: 0x94a3b8, side: THREE.DoubleSide }); return defMat; };
  for (let i = 0; i < parsed.meshes.length; i++) {
    const md = parsed.meshes[i];
    if (!md.positions || md.positions.length < 9) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(md.positions, 3));
    if (md.normals && md.normals.length === md.positions.length) g.setAttribute('normal', new THREE.BufferAttribute(md.normals, 3));
    if (md.uvs && md.uvs.length === md.vertexCount * 2) g.setAttribute('uv', new THREE.BufferAttribute(md.uvs, 2));
    const mat = (md.materialName && (matMap.get(md.materialName) || matMap.get(md.materialName.toLowerCase()))) || getDef();
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = md.materialName || (tileName + '_' + i);
    group.add(mesh);
  }
  return group;
}

function scanObjQuickStats(raw) {
  let vertexCount = 0, normalCount = 0, uvCount = 0, faceCount = 0, mtlLib = '';
  let start = 0;
  const len = raw.length;
  while (start < len) {
    let end = raw.indexOf('\\n', start);
    if (end === -1) end = len;
    let i = start;
    while (i < end && (raw.charCodeAt(i) === 32 || raw.charCodeAt(i) === 9)) i++;
    if (i < end && raw.charCodeAt(i) !== 35) {
      const c0 = raw.charCodeAt(i);
      const c1 = i + 1 < end ? raw.charCodeAt(i + 1) : 0;
      if (c0 === 118) {
        if (c1 === 32 || c1 === 9) vertexCount++;
        else if (c1 === 110 && i + 2 < end && (raw.charCodeAt(i + 2) === 32 || raw.charCodeAt(i + 2) === 9)) normalCount++;
        else if (c1 === 116 && i + 2 < end && (raw.charCodeAt(i + 2) === 32 || raw.charCodeAt(i + 2) === 9)) uvCount++;
      } else if (c0 === 102 && (c1 === 32 || c1 === 9)) {
        faceCount++;
      } else if (!mtlLib && c0 === 109 && raw.slice(i, i + 7).toLowerCase() === 'mtllib ') {
        const line = raw.slice(i + 7, end).split('#')[0].trim();
        if (line) mtlLib = line;
      }
    }
    start = end + 1;
  }
  return { vertexCount, normalCount, uvCount, faceCount, mtlLib };
}

async function scanObjQuickStatsFromStream(stream) {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');
  let carry = '';
  let vertexCount = 0, normalCount = 0, uvCount = 0, faceCount = 0, mtlLib = '';
  const eatLine = (line) => {
    const t = line.trim();
    if (!t || t[0] === '#') return;
    if (t.startsWith('v ') || t.startsWith('v\\t')) vertexCount++;
    else if (t.startsWith('vn ') || t.startsWith('vn\\t')) normalCount++;
    else if (t.startsWith('vt ') || t.startsWith('vt\\t')) uvCount++;
    else if (t.startsWith('f ') || t.startsWith('f\\t')) faceCount++;
    else if (!mtlLib && /^mtllib\\s+/i.test(t)) mtlLib = t.replace(/^mtllib\\s+/i, '').split('#')[0].trim();
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunkText = carry + decoder.decode(value, { stream: true });
      const lines = chunkText.split(/\\r?\\n/);
      carry = lines.pop() || '';
      for (let i = 0; i < lines.length; i++) eatLine(lines[i]);
    }
    carry += decoder.decode();
    if (carry) eatLine(carry);
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  return { vertexCount, normalCount, uvCount, faceCount, mtlLib };
}

const INDEX_WORKER_CODE = [
  'const SUP_EXT = new Set(["obj","mtl","jpg","jpeg","png","webp","bmp"]);',
  'const TEX_EXT = new Set(["jpg","jpeg","png","webp","bmp"]);',
  'const normPath = r => { const out = []; for (const s of String(r||"").replace(/\\\\\\\\/g,"/").trim().split("/")) { if (!s || s === ".") continue; if (s === "..") out.pop(); else out.push(s); } return out.join("/").toLowerCase(); };',
  'const origName = p => String(p||"").replace(/\\\\\\\\/g,"/").split("/").pop() || p;',
  'const baseName = p => origName(p).toLowerCase();',
  'const extOf = p => { const b = baseName(p); const i = b.lastIndexOf("."); return i >= 0 ? b.slice(i + 1) : ""; };',
  'const stemOf = p => { const b = baseName(p); const i = b.lastIndexOf("."); return i >= 0 ? b.slice(0, i) : b; };',
  'const dirOf = p => { const n = normPath(p); const i = n.lastIndexOf("/"); return i >= 0 ? n.slice(0, i) : ""; };',
  'const natCmp = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });',
  'function isJunk(raw) {',
  '  const n = String(raw||"").replace(/\\\\\\\\/g,"/").replace(/^\\\\/+/,"");',
  '  if (!n || n.endsWith("/")) return true;',
  '  const segs = n.toLowerCase().split("/").filter(Boolean);',
  '  for (const s of segs) {',
  '    if (s==="__macosx"||s===".thumbnails"||s==="thumbnails"||s===".trashed"||s==="cache"||s===".cache") return true;',
  '    if (s.startsWith(".trashed-")||s.startsWith("._")||s.startsWith("thumbcache")) return true;',
  '    if (s===".ds_store"||s==="thumbs.db"||s==="desktop.ini") return true;',
  '  }',
  '  const b = segs[segs.length-1];',
  '  return b.endsWith(".thm")||b.endsWith(".tmp")||b.endsWith(".part");',
  '}',
  'function parseId(name) {',
  '  const stem = origName(name).replace(/\\\\.[^.]+$/, "").trim();',
  '  const nums = (stem.match(/-?\\\\d+(?:\\\\.\\\\d+)?/g) || []).map(Number).filter(Number.isFinite);',
  '  const xy = stem.match(/(?:^|[_\\\\-\\\\s])X([+-]?\\\\d+(?:\\\\.\\\\d+)?)[_\\\\-\\\\s]+Y([+-]?\\\\d+(?:\\\\.\\\\d+)?)(?:[_\\\\-\\\\s]+Z?([+-]?\\\\d+(?:\\\\.\\\\d+)?))?/i);',
  '  if (xy) { const x=+xy[1],y=+xy[2],z=xy[3]!==undefined?+xy[3]:undefined; return {kind:"coord",x,y,z,nums:z!==undefined?[x,y,z]:[x,y],label:"X"+x+" Y"+y+(z!==undefined?" #"+z:""),key:"c_"+x+"_"+y+(z!==undefined?"_"+z:"")}; }',
  '  const tc = stem.match(/(?:tile|block|chunk|grid|cell)?[_\\\\-\\\\s]*([+-]\\\\d+(?:\\\\.\\\\d+)?)[_\\\\-\\\\s]+([+-]\\\\d+(?:\\\\.\\\\d+)?)(?:[_\\\\-\\\\s]+([+-]?\\\\d+(?:\\\\.\\\\d+)?))?/i) || stem.match(/(?:^|[_\\\\-\\\\s])(?:tile|block|chunk|grid|cell)[_\\\\-\\\\s]+(\\\\d+(?:\\\\.\\\\d+)?)[_\\\\-\\\\s]+(\\\\d+(?:\\\\.\\\\d+)?)(?:[_\\\\-\\\\s]+(\\\\d+(?:\\\\.\\\\d+)?))?/i);',
  '  if (tc) { const x=+tc[1],y=+tc[2],z=tc[3]!==undefined?+tc[3]:undefined; const f=v=>(v>=0?"+":"")+v; return {kind:"coord",x,y,z,nums:z!==undefined?[x,y,z]:[x,y],label:"("+f(x)+", "+f(y)+(z!==undefined?", "+z:"")+")",key:"c_"+x+"_"+y+(z!==undefined?"_"+z:"")}; }',
  '  const sh = stem.match(/(?:^|[^A-Za-z0-9])(\\\\d{1,2})[-_]?([NS][EW])[-_]?(\\\\d{1,2})([A-D])?(?:[-_](\\\\d+))?(?:$|[^A-Za-z0-9])/i);',
  '  if (sh) { const sn=+sh[1],sq=sh[2].toUpperCase(),ssub=+sh[3],sl=(sh[4]||"").toUpperCase(),si=sh[5]!==undefined?+sh[5]:undefined; const label=sn+"-"+sq+"-"+ssub+sl+(si!==undefined?"-"+si:""); return {kind:"sheet",sn,sq,ssub,sl,si,nums:si!==undefined?[sn,ssub,si]:[sn,ssub],label,key:"s_"+label.toLowerCase()}; }',
  '  if (nums.length) return {kind:"numeric",nums,label:"#"+nums[nums.length-1],key:stem.toLowerCase()};',
  '  return {kind:"alpha",nums:[],label:stem.slice(0,14)||"Tile",key:stem.toLowerCase()};',
  '}',
  'const ORD = { coord:0, sheet:1, numeric:2, alpha:3 };',
  'function cmpIds(a, b) {',
  '  const A=a.parsedId, B=b.parsedId;',
  '  if (A.kind!==B.kind) return ORD[A.kind]-ORD[B.kind];',
  '  if (A.kind==="coord") { if (A.x!==B.x) return A.x-B.x; if (A.y!==B.y) return A.y-B.y; if ((A.z??-Infinity)!==(B.z??-Infinity)) return (A.z??-Infinity)-(B.z??-Infinity); }',
  '  else if (A.kind==="sheet") { if (A.sn!==B.sn) return A.sn-B.sn; if (A.sq!==B.sq) return A.sq.localeCompare(B.sq); if (A.ssub!==B.ssub) return A.ssub-B.ssub; if (A.sl!==B.sl) return A.sl.localeCompare(B.sl); if ((A.si??-1)!==(B.si??-1)) return (A.si??-1)-(B.si??-1); }',
  '  else if (A.kind==="numeric") { const n=Math.max(A.nums.length,B.nums.length); for (let i=0;i<n;i++){ if (A.nums[i]===undefined) return -1; if (B.nums[i]===undefined) return 1; if (A.nums[i]!==B.nums[i]) return A.nums[i]-B.nums[i]; } }',
  '  return natCmp(a.folder||"", b.folder||"") || natCmp(a.objName, b.objName);',
  '}',
  'self.onmessage = function(ev) {',
  '  const raw = ev.data.entries || [];',
  '  const valid = [], objs = [], mtls = [], texs = [];',
  '  const sizeMap = new Map();',
  '  let skipped = 0;',
  '  for (let i=0; i<raw.length; i++) {',
  '    const e = raw[i];',
  '    const ext = extOf(e.path);',
  '    if (isJunk(e.path) || !SUP_EXT.has(ext)) { skipped++; continue; }',
  '    valid.push(e); sizeMap.set(e.path, e.size||0);',
  '    if (ext==="obj") objs.push(e);',
  '    else if (ext==="mtl") mtls.push(e);',
  '    else if (TEX_EXT.has(ext)) texs.push(e);',
  '  }',
  '  const mByPath=new Map(), mByStem=new Map(), mByKey=new Map(), mByDir=new Map();',
  '  for (const m of mtls) {',
  '    const np=normPath(m.path), st=stemOf(m.path), dir=dirOf(m.path), k=parseId(m.path).key;',
  '    if (!mByPath.has(np)) mByPath.set(np, m.path);',
  '    if (!mByStem.has(st)) mByStem.set(st, m.path);',
  '    if (!mByKey.has(k)) mByKey.set(k, m.path);',
  '    if (!mByDir.has(dir)) mByDir.set(dir, []); mByDir.get(dir).push(m.path);',
  '  }',
  '  const tByStem=new Map(), tByKey=new Map(), tByDir=new Map();',
  '  for (const t of texs) {',
  '    const st=stemOf(t.path), dir=dirOf(t.path), k=parseId(t.path).key;',
  '    if (!tByStem.has(st)) tByStem.set(st, []); tByStem.get(st).push(t.path);',
  '    if (!tByKey.has(k)) tByKey.set(k, []); tByKey.get(k).push(t.path);',
  '    if (!tByDir.has(dir)) tByDir.set(dir, []); tByDir.get(dir).push(t.path);',
  '  }',
  '  const usedM=new Set(), usedT=new Set();',
  '  const tiles = objs.map(o => {',
  '    const name=origName(o.path), st=stemOf(o.path), dir=dirOf(o.path), pid=parseId(name);',
  '    const mPaths=[], tPaths=[];',
  '    const addM = p => { if (p && !mPaths.includes(p)) { mPaths.push(p); usedM.add(p); } };',
  '    const addT = p => { if (p && !tPaths.includes(p)) { tPaths.push(p); usedT.add(p); } };',
  '    addM(mByStem.get(st));',
  '    if (pid.kind!=="alpha") addM(mByKey.get(pid.key));',
  '    if (objs.length===1) { for (const p of (mByDir.get(dir)||[])) addM(p); }',
  '    else if (!mPaths.length && (mByDir.get(dir)||[]).length===1) addM(mByDir.get(dir)[0]);',
  '    for (const p of (tByStem.get(st)||[])) addT(p);',
  '    if (pid.kind!=="alpha") { for (const p of (tByKey.get(pid.key)||[])) addT(p); }',
  '    if (objs.length===1) { for (const p of (tByDir.get(dir)||[])) addT(p); }',
  '    else if (!tPaths.length && dir) { for (const p of (tByDir.get(dir)||[])) addT(p); }',
  '    const totalSize = (o.size||0) + mPaths.reduce((s,p)=>s+(sizeMap.get(p)||0),0) + tPaths.reduce((s,p)=>s+(sizeMap.get(p)||0),0);',
  '    return { id: normPath(o.path), objPath: o.path, objName: name, folder: dir, objSize: o.size||0, parsedId: pid, mtlPaths: mPaths, texPaths: tPaths, totalSize, declaredMtl: "", missingTexRefs: [] };',
  '  }).sort(cmpIds);',
  '  const unassignedMtls = mtls.map(m=>m.path).filter(p=>!usedM.has(p));',
  '  const unassignedTexs = texs.map(t=>t.path).filter(p=>!usedT.has(p));',
  '  self.postMessage({ valid, skipped, tiles, unassignedMtls, unassignedTexs });',
  '};'
].join('\\n');

function groupEntriesSyncFlat(rawEntries) {
  const valid = [], objs = [], mtls = [], texs = [];
  const sizeMap = new Map();
  let skipped = 0;
  for (let i = 0; i < rawEntries.length; i++) {
    const e = rawEntries[i];
    if (!isSupportedAssetPath(e.path)) { skipped++; continue; }
    valid.push(e); sizeMap.set(e.path, e.size || 0);
    const ext = extOf(e.path);
    if (ext === 'obj') objs.push(e);
    else if (ext === 'mtl') mtls.push(e);
    else if (TEXTURE_EXT.has(ext)) texs.push(e);
  }
  const mByStem = new Map(), mByKey = new Map(), mByDir = new Map();
  for (const m of mtls) {
    const st = stemOf(m.path), dir = dirOf(m.path), k = parseTileId(m.path).key;
    if (!mByStem.has(st)) mByStem.set(st, m.path);
    if (!mByKey.has(k)) mByKey.set(k, m.path);
    if (!mByDir.has(dir)) mByDir.set(dir, []);
    mByDir.get(dir).push(m.path);
  }
  const tByStem = new Map(), tByKey = new Map(), tByDir = new Map();
  for (const t of texs) {
    const st = stemOf(t.path), dir = dirOf(t.path), k = parseTileId(t.path).key;
    if (!tByStem.has(st)) tByStem.set(st, []);
    tByStem.get(st).push(t.path);
    if (!tByKey.has(k)) tByKey.set(k, []);
    tByKey.get(k).push(t.path);
    if (!tByDir.has(dir)) tByDir.set(dir, []);
    tByDir.get(dir).push(t.path);
  }
  const usedM = new Set(), usedT = new Set();
  const tiles = objs.map(o => {
    const name = origName(o.path), st = stemOf(o.path), dir = dirOf(o.path), pid = parseTileId(name);
    const mPaths = [], tPaths = [];
    const addM = p => { if (p && !mPaths.includes(p)) { mPaths.push(p); usedM.add(p); } };
    const addT = p => { if (p && !tPaths.includes(p)) { tPaths.push(p); usedT.add(p); } };
    addM(mByStem.get(st));
    if (pid.kind !== 'alpha') addM(mByKey.get(pid.key));
    if (objs.length === 1) { for (const p of (mByDir.get(dir) || [])) addM(p); }
    else if (!mPaths.length && (mByDir.get(dir) || []).length === 1) addM(mByDir.get(dir)[0]);
    for (const p of (tByStem.get(st) || [])) addT(p);
    if (pid.kind !== 'alpha') { for (const p of (tByKey.get(pid.key) || [])) addT(p); }
    if (objs.length === 1) { for (const p of (tByDir.get(dir) || [])) addT(p); }
    else if (!tPaths.length && dir) { for (const p of (tByDir.get(dir) || [])) addT(p); }
    const totalSize = (o.size || 0) + mPaths.reduce((s, p) => s + (sizeMap.get(p) || 0), 0) + tPaths.reduce((s, p) => s + (sizeMap.get(p) || 0), 0);
    return { id: normPath(o.path), objPath: o.path, objName: name, folder: dir, objSize: o.size || 0, parsedId: pid, mtlPaths: mPaths, texPaths: tPaths, sizeMap, totalSize, declaredMtl: '', missingTexRefs: [] };
  }).sort(cmpTileIds);
  return {
    valid,
    skipped,
    tiles,
    unassignedMtls: mtls.map(m => m.path).filter(p => !usedM.has(p)),
    unassignedTexs: texs.map(t => t.path).filter(p => !usedT.has(p)),
    usedWorker: false,
  };
}

function indexEntriesInWorker(rawEntries) {
  if (typeof Worker !== 'function' || typeof Blob !== 'function' || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve(groupEntriesSyncFlat(rawEntries));
  }
  return new Promise((resolve) => {
    let worker = null, blobUrl = null, settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      try { if (worker) worker.terminate(); } catch {}
      try { if (blobUrl) URL.revokeObjectURL(blobUrl); } catch {}
      resolve(res);
    };
    try {
      blobUrl = URL.createObjectURL(new Blob([INDEX_WORKER_CODE], { type: 'application/javascript' }));
      worker = new Worker(blobUrl);
      worker.onmessage = (ev) => {
        const data = ev.data || {};
        const sizeMap = new Map();
        for (const e of (data.valid || [])) sizeMap.set(e.path, e.size || 0);
        const tiles = (data.tiles || []).map(t => ({ ...t, sizeMap }));
        finish({ valid: data.valid || [], skipped: data.skipped || 0, tiles, unassignedMtls: data.unassignedMtls || [], unassignedTexs: data.unassignedTexs || [], usedWorker: true });
      };
      worker.onerror = () => finish(groupEntriesSyncFlat(rawEntries));
      worker.postMessage({ entries: rawEntries });
    } catch {
      finish(groupEntriesSyncFlat(rawEntries));
    }
  });
}

async function readLocalFileWithFallback(file, onChunkProgress) {
  const attempts = [];
  let permErr = null;
  let lastErr = null;
  const noteErr = (label, err) => {
    attempts.push(label + ' 失敗');
    lastErr = err;
    if (!permErr && isPermissionErr(err)) permErr = err;
  };
  if (!file || file.size === 0) {
    throw makeStageErr('file-read', new Error('Selected file is empty (0 bytes).'), ['size=0']);
  }
  // 1. Streaming file.stream() (lowest peak spike, zero extra whole-string copies)
  if (typeof file.stream === 'function') {
    try { return await readViaStream(file, onChunkProgress); } catch (err) { noteErr('file.stream()', err); }
  }
  // 2. Chunked file.slice().arrayBuffer() (4 MB chunks)
  if (typeof file.slice === 'function') {
    try {
      const CHUNK = 4 * 1024 * 1024;
      const merged = new Uint8Array(file.size);
      let off = 0;
      while (off < file.size) {
        const end = Math.min(file.size, off + CHUNK);
        const buf = await file.slice(off, end).arrayBuffer();
        merged.set(new Uint8Array(buf), off);
        off = end;
        if (onChunkProgress) onChunkProgress(Math.round((off / file.size) * 100));
      }
      return merged.buffer;
    } catch (err) { noteErr('file.slice()', err); }
  }
  // 3. Native arrayBuffer()
  if (typeof file.arrayBuffer === 'function') {
    try { return await file.arrayBuffer(); } catch (err) { noteErr('arrayBuffer()', err); }
  }
  // 4. FileReader fallback
  if (typeof FileReader !== 'undefined') {
    try { return await readViaFileReader(file); } catch (err) { noteErr('FileReader', err); }
  }
  throw makeStageErr('file-read', permErr || lastErr || new Error('Unable to read local file.'), attempts);
}

function formatLogText(tab) {
  const items = (tab && tab.issues && tab.issues.length) ? tab.issues : (tab && tab.fatalIssue ? [tab.fatalIssue] : []);
  const lines = ['HK CSDI 3D Map Viewer — 錯誤記錄' + (tab && tab.fileName ? ' (' + tab.fileName + ')' : '')];
  if (!items.length) { lines.push('暫無錯誤或警告記錄。'); return lines.join('\\n'); }
  items.forEach(it => {
    lines.push('[' + new Date(it.ts).toLocaleTimeString() + '] [' + it.severity.toUpperCase() + '] ' + it.tileName + ' — ' + it.title);
    lines.push('  原因：' + it.reason);
    lines.push('  建議：' + it.suggestion);
    if (it.detail) lines.push('  詳情：' + it.detail);
  });
  return lines.join('\\n');
}

async function copyTextSafe(txt, btn) {
  try { await navigator.clipboard.writeText(txt); } catch {
    const ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } finally { document.body.removeChild(ta); }
  }
  if (btn) { const old = btn.textContent; btn.textContent = '已複製'; setTimeout(() => { btn.textContent = old; }, 1600); }
}
function getActiveTab() { return tabs.find(t => t.id === activeTabId) || null; }

function disposeObject(obj) {
  const geos = new Set(), mats = new Set(), texs = new Set();
  obj.traverse(c => {
    if (c.geometry && !geos.has(c.geometry)) { geos.add(c.geometry); c.geometry.dispose(); }
    if (c.material) {
      const ms = Array.isArray(c.material) ? c.material : [c.material];
      for (const m of ms) {
        if (!m || mats.has(m)) continue;
        mats.add(m);
        for (const k of ['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','bumpMap','alphaMap']) {
          if (m[k] && !texs.has(m[k])) { texs.add(m[k]); m[k].dispose(); }
        }
        m.dispose();
      }
    }
  });
}

function unloadTileAsset(tab, tileId) {
  const asset = tab.loadedAssets.get(tileId);
  if (!asset) return;
  if (tab.modelObject) tab.modelObject.remove(asset.holder);
  disposeObject(asset.holder);
  for (const u of asset.blobUrls) { try { URL.revokeObjectURL(u); } catch {} }
  tab.loadedAssets.delete(tileId);
  recalcTabStats(tab);
}

function disposeTabResources(tab) {
  for (const tid of Array.from(tab.loadedAssets.keys())) unloadTileAsset(tab, tid);
  if (tab.zipReader && typeof tab.zipReader.close === 'function') {
    try { tab.zipReader.close(); } catch {}
  }
  if (tab.rootGroup) tab.rootGroup.clear();
  tab.rootGroup = null; tab.modelObject = null; tab.source = null; tab.zip = null; tab.zipReader = null;
  tab.zipEngine = 'zip.js'; tab.archiveBytes = 0; tab.isZip64 = false; tab.tiles = [];
}

function recalcTabStats(tab) {
  let v = 0, mem = 0, tex = 0;
  for (const a of tab.loadedAssets.values()) { v += a.verts; mem += a.memBytes; tex += a.texCount; }
  tab.vertices = v; tab.memBytes = mem; tab.textures = tex;
}

function alignTabModel(tab) {
  if (!tab.modelObject || !tab.rootGroup) return;
  tab.modelObject.position.set(0, 0, 0);
  tab.modelObject.rotation.set(0, 0, 0);
  if (tab.axisMode === 'z-up') tab.modelObject.rotation.x = -Math.PI / 2;
  tab.modelObject.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(tab.modelObject);
  if (!box.isEmpty()) {
    const center = box.getCenter(new THREE.Vector3());
    tab.modelObject.position.set(-center.x, -box.min.y, -center.z);
    tab.rootGroup.updateMatrixWorld(true);
    const cBox = new THREE.Box3().setFromObject(tab.rootGroup);
    const sz = cBox.getSize(new THREE.Vector3());
    const maxDim = Math.max(sz.x, sz.y, sz.z, 1);
    const dist = Math.max(10, (maxDim * 0.5 / Math.tan(Math.PI / 8)) * 1.45);
    tab.defaultDist = dist;
    tab.near = Math.max(0.1, Math.min(2, maxDim * 0.0005));
    tab.far = Math.max(100000, maxDim * 50);
    tab.camPos = [dist * 0.72, dist * 0.58, dist * 0.72];
    tab.camTarget = [0, Math.min(20, dist * 0.08), 0];
  }
}

function focusOnTile(tab, tile) {
  const asset = tab.loadedAssets.get(tile.id);
  if (!asset || !tab.rootGroup) return;
  tab.rootGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(asset.holder);
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 10);
  const dist = Math.max(20, (maxDim * 0.5 / Math.tan(Math.PI / 8)) * 1.9);
  camera.position.set(center.x + dist * 0.68, center.y + dist * 0.55, center.z + dist * 0.68);
  controls.target.copy(center);
  controls.update();
  requestRender();
}

function switchTab(id) {
  activeTabId = id;
  const tab = getActiveTab();
  while (stageGroup.children.length) stageGroup.remove(stageGroup.children[0]);
  if (tab && tab.rootGroup) {
    applyWireframe(tab.rootGroup, tab.wireframe);
    stageGroup.add(tab.rootGroup);
    camera.near = tab.near; camera.far = tab.far;
    camera.position.set(...tab.camPos);
    camera.updateProjectionMatrix();
    controls.target.set(...tab.camTarget);
    controls.maxDistance = Math.max(5000, tab.far * 0.6);
    controls.update();
  }
  requestRender();
  renderUI();
  scheduleSaveSession();
}

function applyWireframe(root, enabled) {
  if (!root) return;
  root.traverse(c => {
    if (!c.isMesh || !c.material) return;
    const ms = Array.isArray(c.material) ? c.material : [c.material];
    ms.forEach(m => { if ('wireframe' in m) m.wireframe = enabled; });
  });
}

const MTL_TEXTURE_TIMEOUT_MS = 8000;
const MATERIAL_ASSIGN_TIMEOUT_MS = 3000;
const POST_MTL_STAGE_TIMEOUT_MS = 15000;
const SAFE_MAX_TEXTURE_PX = 2048;
const HEAVY_TILE_TEXTURE_THRESHOLD = 100;
const MTL_MAP_PROPS = new Set(['map_ka', 'map_kd', 'map_ks', 'map_ke', 'map_ns', 'map_d', 'map_bump', 'bump', 'disp', 'decal', 'refl', 'norm']);

function runMaterialCreateWithTimeout(fn, timeoutMs, matName, isCancelled) {
  if (isCancelled && isCancelled()) return Promise.reject(new DOMException('Loading cancelled', 'AbortError'));
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      if (cancelPoll) clearInterval(cancelPoll);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Material create timeout after ' + timeoutMs + 'ms in createMaterial(' + matName + ')'));
    }, timeoutMs);
    const cancelPoll = isCancelled ? setInterval(() => {
      if (isCancelled() && !settled) {
        settled = true;
        cleanup();
        reject(new DOMException('Loading cancelled', 'AbortError'));
      }
    }, 150) : null;
    try {
      const res = fn();
      if (res && typeof res.then === 'function') {
        Promise.resolve(res).then(
          (val) => { if (settled) return; settled = true; cleanup(); resolve(val); },
          (err) => { if (settled) return; settled = true; cleanup(); reject(err); }
        );
      } else {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(res);
      }
    } catch (err) {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    }
  });
}

function waitPaintSafe(fb) {
  return new Promise((res) => {
    if (typeof requestAnimationFrame !== 'function') { setTimeout(res, 0); return; }
    let done = false, rafId = 0;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(t);
      if (typeof cancelAnimationFrame === 'function' && rafId) cancelAnimationFrame(rafId);
      setTimeout(res, 0);
    };
    const t = setTimeout(finish, fb || 60);
    rafId = requestAnimationFrame(finish);
  });
}

function resolveMaterialAssignBatchSize(cfg) {
  return cfg && cfg.mode === 'power-save' ? 8 : 12;
}

function resolveLightweightTexturePolicy(texCount, mode, maxAniso) {
  const safeAniso = Math.max(1, Math.floor(maxAniso || 1));
  if (mode === 'power-save' || texCount >= HEAVY_TILE_TEXTURE_THRESHOLD) {
    return { lightweight: true, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, anisotropy: 1 };
  }
  if (mode === 'balanced') {
    return { lightweight: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: Math.min(2, safeAniso) };
  }
  return { lightweight: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: Math.min(4, safeAniso) };
}

function computeMaterialSignature(props, resolvedMapUrls) {
  const parts = [];
  if (props) {
    const keys = Object.keys(props).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    for (const k of keys) {
      const lk = k.toLowerCase();
      if (lk === 'name' || MTL_MAP_PROPS.has(lk)) continue;
      const v = props[k];
      if (Array.isArray(v)) parts.push(lk + '=[' + v.map(n => typeof n === 'number' ? n.toFixed(4) : String(n)).join(',') + ']');
      else if (typeof v === 'number') parts.push(lk + '=' + v.toFixed(4));
      else if (v !== undefined && v !== null && v !== '') parts.push(lk + '=' + String(v).trim());
    }
  }
  const mapKeys = Object.keys(resolvedMapUrls).sort();
  for (const mk of mapKeys) parts.push('@' + mk + '=' + resolvedMapUrls[mk]);
  return parts.join('|');
}

function createStageWatchdog(initialStage, timeoutMs, onStall) {
  let currentStage = initialStage, startMs = Date.now(), cleared = false, timer = null;
  const arm = () => {
    if (timer) clearTimeout(timer);
    if (cleared) return;
    timer = setTimeout(() => {
      timer = null;
      if (cleared) return;
      const elapsed = Date.now() - startMs;
      try { console.warn('[CSDI-3D] Stage watchdog (> ' + timeoutMs + 'ms): ' + currentStage + ' (' + Math.round(elapsed / 1000) + 's)'); } catch (e) {}
      onStall(currentStage, elapsed);
    }, timeoutMs);
  };
  arm();
  return {
    stage(next) { if (cleared) return; currentStage = next; startMs = Date.now(); arm(); },
    clear() { cleared = true; if (timer) { clearTimeout(timer); timer = null; } }
  };
}

function resolveSafeMaxTex(maxTex) {
  if (!Number.isFinite(maxTex) || maxTex <= 0) return SAFE_MAX_TEXTURE_PX;
  return Math.max(64, Math.min(SAFE_MAX_TEXTURE_PX, Math.round(maxTex)));
}

function resolveMtlConcurrency(cfg) {
  if (!cfg || cfg.mode === 'power-save') return 1;
  return Math.max(1, Math.min(2, Math.floor(cfg.texBatch || 1)));
}

const PROGRESS_THROTTLE_MS = 150;
const MAX_CACHEABLE_BYTES = 6 * 1024 * 1024;
const SESSION_TEX_CACHE = new Map();
let sessionTexCacheBytes = 0;
function getSessionTex(k) {
  const hit = SESSION_TEX_CACHE.get(k);
  if (!hit) return null;
  SESSION_TEX_CACHE.delete(k);
  SESSION_TEX_CACHE.set(k, hit);
  return hit;
}
function setSessionTex(k, val, sz) {
  if (sz > MAX_CACHEABLE_BYTES || sz > 96 * 1024 * 1024) return;
  while (SESSION_TEX_CACHE.size > 0 && (SESSION_TEX_CACHE.size >= 180 || sessionTexCacheBytes + sz > 96 * 1024 * 1024)) {
    const oldestKey = SESSION_TEX_CACHE.keys().next().value;
    const oldVal = SESSION_TEX_CACHE.get(oldestKey);
    if (oldVal) sessionTexCacheBytes = Math.max(0, sessionTexCacheBytes - (oldVal.sizeBytes || 0));
    SESSION_TEX_CACHE.delete(oldestKey);
  }
  SESSION_TEX_CACHE.set(k, { ...val, sizeBytes: sz });
  sessionTexCacheBytes += sz;
}
function clearSessionTexCache() {
  SESSION_TEX_CACHE.clear();
  sessionTexCacheBytes = 0;
}
function resolveDecodeConcurrency(cfg) {
  if (!cfg || cfg.mode === 'power-save') return 1;
  const mem = typeof navigator !== 'undefined' && navigator.deviceMemory ? Number(navigator.deviceMemory) : 4;
  if (cfg.mode === 'balanced') return mem <= 3 ? 1 : 2;
  if (mem <= 3) return 1;
  return mem >= 6 ? 3 : 2;
}
function createThrottledReport(fn, minMs) {
  let lastAt = 0, lastTag = '', pending = null, timer = null;
  const tagOf = (s) => { const m = (s || '').match(/\\[(read|decode|parse|upload|mesh|merge|ready|warn)\\]/i); return m ? m[1].toLowerCase() : ''; };
  const emit = (pct, step) => {
    if (timer) { clearTimeout(timer); timer = null; }
    pending = null; lastAt = Date.now(); lastTag = tagOf(step); fn(pct, step);
  };
  return {
    report(pct, step) {
      const tag = tagOf(step), now = Date.now();
      const milestone = pct <= 0 || pct >= 100 || pct === 78 || pct === 96 || pct === 99 || tag === 'warn' || (tag && tag !== lastTag) || lastAt === 0;
      if (milestone || now - lastAt >= minMs) { emit(pct, step); return; }
      pending = { pct, step };
      if (!timer) timer = setTimeout(() => { timer = null; if (pending) emit(pending.pct, pending.step); }, Math.max(16, minMs - (now - lastAt)));
    },
    flush() { if (pending) emit(pending.pct, pending.step); else if (timer) { clearTimeout(timer); timer = null; } },
    reset() { if (timer) { clearTimeout(timer); timer = null; } pending = null; lastAt = 0; lastTag = ''; }
  };
}
async function readImgHeaderDims(blob) {
  try {
    const buf = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
    const len = buf.length;
    if (len < 10) return null;
    if (len >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      const w = ((buf[16] << 24) | (buf[17] << 16) | (buf[18] << 8) | buf[19]) >>> 0;
      const h = ((buf[20] << 24) | (buf[21] << 16) | (buf[22] << 8) | buf[23]) >>> 0;
      return w > 0 && h > 0 ? { w, h } : null;
    }
    if (len >= 10 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
      const w = buf[6] | (buf[7] << 8), h = buf[8] | (buf[9] << 8);
      return w > 0 && h > 0 ? { w, h } : null;
    }
    if (len >= 30 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x45) {
      const tag = String.fromCharCode(buf[12], buf[13], buf[14], buf[15]);
      if (tag === 'VP8X') {
        const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return w > 0 && h > 0 ? { w, h } : null;
      }
      if (tag === 'VP8 ' && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
        return { w: (buf[26] | (buf[27] << 8)) & 0x3fff, h: (buf[28] | (buf[29] << 8)) & 0x3fff };
      }
      if (tag === 'VP8L' && len >= 25 && buf[20] === 0x2f) {
        const b1 = buf[21], b2 = buf[22], b3 = buf[23], b4 = buf[24];
        return { w: 1 + (((b2 & 0x3f) << 8) | b1), h: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6)) };
      }
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < len) {
        if (buf[i] !== 0xff) { i += 1; continue; }
        while (i < len && buf[i] === 0xff) i += 1;
        if (i >= len) return null;
        const m = buf[i++];
        if (m === 0xd9 || m === 0xda) return null;
        if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue;
        if (i + 2 > len) return null;
        const seg = (buf[i] << 8) | buf[i + 1];
        if (seg < 2 || i + seg > len) return null;
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
          const h = (buf[i + 3] << 8) | buf[i + 4], w = (buf[i + 5] << 8) | buf[i + 6];
          return w > 0 && h > 0 ? { w, h } : null;
        }
        i += seg;
      }
    }
  } catch (e) {}
  return null;
}
function hasAlphaFast(cv) {
  try {
    const p = document.createElement('canvas'); p.width = 32; p.height = 32;
    const ctx = p.getContext('2d', { willReadFrequently: true });
    if (!ctx) return true;
    ctx.drawImage(cv, 0, 0, 32, 32);
    const d = ctx.getImageData(0, 0, 32, 32).data;
    p.width = 0; p.height = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
    return false;
  } catch (e) { return true; }
}
async function downscaleIfNeeded(blob, maxTex, mime) {
  const safeMax = resolveSafeMaxTex(maxTex);
  const hdr = await readImgHeaderDims(blob);
  if (hdr) {
    if (hdr.w <= safeMax && hdr.h <= safeMax) return { blob, w: hdr.w, h: hdr.h };
    if (typeof createImageBitmap !== 'function') return { blob, w: hdr.w, h: hdr.h };
    const s = safeMax / Math.max(hdr.w, hdr.h);
    const nw = Math.max(1, Math.round(hdr.w * s)), nh = Math.max(1, Math.round(hdr.h * s));
    let src = null;
    try { src = await createImageBitmap(blob, { resizeWidth: nw, resizeHeight: nh, resizeQuality: 'medium', colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); } catch (e) { try { src = await createImageBitmap(blob); } catch (e2) { src = null; } }
    if (!src) return { blob, w: hdr.w, h: hdr.h };
    const cv = document.createElement('canvas'); cv.width = nw; cv.height = nh;
    const ctx = cv.getContext('2d');
    if (ctx) { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'medium'; ctx.drawImage(src, 0, 0, nw, nh); }
    src.close();
    const enc = (mime === 'image/png' && hasAlphaFast(cv)) ? 'image/png' : 'image/jpeg';
    const out = await new Promise(r => cv.toBlob(b => r(b || blob), enc, 0.86));
    cv.width = 0; cv.height = 0;
    return { blob: out, w: nw, h: nh };
  }
  if (typeof createImageBitmap !== 'function') return { blob, w: 512, h: 512 };
  let bmp;
  try { bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); } catch (e) { bmp = await createImageBitmap(blob); }
  const w = bmp.width, h = bmp.height;
  if (w <= safeMax && h <= safeMax) { bmp.close(); return { blob, w, h }; }
  const s = safeMax / Math.max(w, h);
  const nw = Math.max(1, Math.round(w * s)), nh = Math.max(1, Math.round(h * s));
  const cv = document.createElement('canvas'); cv.width = nw; cv.height = nh;
  const ctx = cv.getContext('2d');
  if (ctx) { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'medium'; ctx.drawImage(bmp, 0, 0, nw, nh); }
  bmp.close();
  const enc = (mime === 'image/png' && hasAlphaFast(cv)) ? 'image/png' : 'image/jpeg';
  const out = await new Promise(r => cv.toBlob(b => r(b || blob), enc, 0.86));
  cv.width = 0; cv.height = 0;
  return { blob: out, w: nw, h: nh };
}

function loadMtlTextureWithCapAndTimeout(url, maxTex, timeoutMs, displayName, isCancelled) {
  const safeMax = resolveSafeMaxTex(maxTex);
  if (isCancelled && isCancelled()) return Promise.reject(new DOMException('Loading cancelled', 'AbortError'));
  return new Promise((resolve, reject) => {
    let settled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const cleanup = () => {
      clearTimeout(timer);
      if (cancelPoll) clearInterval(cancelPoll);
      img.onload = null;
      img.onerror = null;
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      try { img.src = ''; } catch (e) {}
      reject(err);
    };
    const timer = setTimeout(() => fail(new Error('MTL texture timeout after ' + timeoutMs + 'ms: ' + displayName)), timeoutMs);
    const cancelPoll = isCancelled ? setInterval(() => {
      if (isCancelled()) fail(new DOMException('Loading cancelled', 'AbortError'));
    }, 150) : null;
    img.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const origW = img.naturalWidth || img.width || 0;
      const origH = img.naturalHeight || img.height || 0;
      if ((origW > safeMax || origH > safeMax) && origW > 0 && origH > 0) {
        const sc = safeMax / Math.max(origW, origH);
        const tw = Math.max(1, Math.round(origW * sc));
        const th = Math.max(1, Math.round(origH * sc));
        const cv = document.createElement('canvas'); cv.width = tw; cv.height = th;
        const ctx = cv.getContext('2d');
        if (ctx) ctx.drawImage(img, 0, 0, tw, th);
        try { img.src = ''; } catch (e) {}
        const tex = new THREE.Texture(cv);
        tex.flipY = true;
        tex.needsUpdate = true;
        resolve(tex);
      } else {
        const tex = new THREE.Texture(img);
        tex.flipY = true;
        tex.needsUpdate = true;
        resolve(tex);
      }
    };
    img.onerror = () => fail(new Error('Failed to decode MTL texture image: ' + displayName));
    img.src = url;
  });
}

async function preloadMtlMaterialsBatched(opts) {
  const { mats, resolveTexUrl, urlLabelMap, tab, tile, report, isCancelled } = opts;
  const matInfo = (mats && mats.materialsInfo) || {};
  const matNames = Object.keys(matInfo);
  const refs = [];
  const uniqueMap = new Map();
  for (const matName of matNames) {
    const props = matInfo[matName];
    if (!props) continue;
    for (const prop of Object.keys(props)) {
      if (!MTL_MAP_PROPS.has(prop.toLowerCase())) continue;
      const rawVal = props[prop];
      if (!rawVal || typeof rawVal !== 'string') continue;
      const tp = mats.getTextureParams(rawVal, {});
      const rawUrl = tp.url ? tp.url.trim() : '';
      if (!rawUrl) continue;
      const resolvedUrl = resolveTexUrl(rawUrl) || rawUrl;
      refs.push({ matName, prop, resolvedUrl });
      if (!uniqueMap.has(resolvedUrl)) {
        uniqueMap.set(resolvedUrl, urlLabelMap.get(resolvedUrl) || baseName(rawUrl) || rawUrl);
      }
    }
  }
  const queue = Array.from(uniqueMap.entries()).map(([resolvedUrl, displayName]) => ({ resolvedUrl, displayName }));
  const totalUnique = queue.length;
  const loadedTextures = new Map();
  const failedUrls = new Set();
  let settledCount = 0;
  let nextIdx = 0;
  let dummyTex = null;
  let sharedFallbackMat = null;
  let texturesDisposed = false;
  const disposeTextures = () => {
    if (texturesDisposed) return;
    texturesDisposed = true;
    loadedTextures.forEach((tex) => { try { tex.dispose(); } catch (e) {} });
    loadedTextures.clear();
    if (dummyTex) { try { dummyTex.dispose(); } catch (e) {} dummyTex = null; }
    if (sharedFallbackMat) { try { sharedFallbackMat.dispose(); } catch (e) {} sharedFallbackMat = null; }
  };
  const checkCancel = () => {
    if (isCancelled && isCancelled()) throw new DOMException('Loading cancelled', 'AbortError');
  };
  if (totalUnique > 0) {
    const concurrency = resolveMtlConcurrency(getThrottleConfig());
    const runWorker = async () => {
      while (true) {
        checkCancel();
        const myIdx = nextIdx;
        if (myIdx >= totalUnique) break;
        nextIdx += 1;
        const item = queue[myIdx];
        const cfgNow = getThrottleConfig();
        const safeMax = resolveSafeMaxTex(cfgNow.maxTex);
        report(72 + Math.round((settledCount / totalUnique) * 5), '[' + tile.objName + '] [upload] Preloading MTL texture (' + Math.min(settledCount + 1, totalUnique) + '/' + totalUnique + ') · ' + item.displayName);
        try {
          const tex = await loadMtlTextureWithCapAndTimeout(item.resolvedUrl, safeMax, MTL_TEXTURE_TIMEOUT_MS, item.displayName, isCancelled);
          checkCancel();
          loadedTextures.set(item.resolvedUrl, tex);
        } catch (texErr) {
          if (texErr && texErr.name === 'AbortError') throw texErr;
          failedUrls.add(item.resolvedUrl);
          const timedOut = texErr && /timeout/i.test(texErr.message || '');
          tab.issues.push(makeIssue(
            'warning',
            'MISSING_TEXTURE',
            tile.objName,
            timedOut ? 'MTL 貼圖上傳逾時（已跳過）' : 'MTL 貼圖載入失敗（已跳過）',
            timedOut
              ? '貼圖「' + item.displayName + '」超過 ' + Math.round(MTL_TEXTURE_TIMEOUT_MS / 1000) + 's 仍未完成載入／解碼，已跳過並改用純色以免卡死。'
              : '貼圖「' + item.displayName + '」在建立 WebGL Texture 時發生錯誤，已跳過並改用純色。',
            '建議切換至「Power Save」降低貼圖尺寸上限，或檢查該貼圖檔是否過大／損毀。',
            texErr && texErr.message ? texErr.message : String(texErr),
            tile.id
          ));
        }
        settledCount += 1;
        report(72 + Math.round((settledCount / totalUnique) * 5), '[' + tile.objName + '] [upload] Preloaded MTL texture (' + settledCount + '/' + totalUnique + ') · ' + item.displayName);
        await yieldForPaint();
      }
    };
    try {
      const workers = [];
      for (let w = 0; w < Math.min(concurrency, totalUnique); w++) workers.push(runWorker());
      await Promise.all(workers);
    } catch (err) {
      disposeTextures();
      throw err;
    }
  }
  const cfgNowMat = getThrottleConfig();
  const maxAnisoHint = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const texPolicy = resolveLightweightTexturePolicy(Math.max(totalUnique, opts.totalTexHint || 0), cfgNowMat.mode, maxAnisoHint);
  let reusedCount = 0;
  try {
    checkCancel();
    loadedTextures.forEach((tex) => {
      tex.generateMipmaps = texPolicy.generateMipmaps;
      tex.minFilter = texPolicy.minFilter;
      tex.magFilter = texPolicy.magFilter;
      tex.anisotropy = texPolicy.anisotropy;
    });
    for (const ref of refs) {
      if (failedUrls.has(ref.resolvedUrl) || !loadedTextures.has(ref.resolvedUrl)) {
        const props = matInfo[ref.matName];
        if (props && ref.prop in props) delete props[ref.prop];
      }
    }
    mats.loadTexture = (url, mapping) => {
      const resolved = loadedTextures.has(url) ? url : resolveTexUrl(url);
      const cached = loadedTextures.get(resolved);
      if (cached) {
        if (mapping !== undefined) cached.mapping = mapping;
        return cached;
      }
      if (!dummyTex) dummyTex = new THREE.Texture();
      return dummyTex;
    };
    const resolvedMapsByMat = new Map();
    for (const ref of refs) {
      if (failedUrls.has(ref.resolvedUrl) || !loadedTextures.has(ref.resolvedUrl)) continue;
      let bucket = resolvedMapsByMat.get(ref.matName);
      if (!bucket) { bucket = {}; resolvedMapsByMat.set(ref.matName, bucket); }
      bucket[ref.prop.toLowerCase()] = ref.resolvedUrl;
    }
    const sharedBySig = new Map();
    if (!mats.materials) mats.materials = {};
    const getFallbackLambert = () => {
      if (!sharedFallbackMat) {
        sharedFallbackMat = new THREE.MeshLambertMaterial({ name: 'csdi_fallback_lambert', color: 0xd1d5db, side: THREE.DoubleSide });
      }
      return sharedFallbackMat;
    };
    const onStage = opts.onStage;
    let fallbackCount = 0;
    const totalMats = matNames.length;
    if (totalMats > 0) {
      if (onStage) onStage('preloadMtlMaterialsBatched:assignMaterials(0/' + totalMats + ')', 77);
      report(77, '[' + tile.objName + '] [upload] Assigning materials (0/' + totalMats + ')' + (texPolicy.lightweight ? ' · light-tex' : ''));
      await waitPaintSafe(40);
    }
    for (let i = 0; i < totalMats; i++) {
      checkCancel();
      const mn = matNames[i];
      const sig = computeMaterialSignature(matInfo[mn], resolvedMapsByMat.get(mn) || {});
      const existing = sharedBySig.get(sig);
      if (existing) {
        mats.materials[mn] = existing;
        reusedCount += 1;
      } else {
        if (onStage) onStage('preloadMtlMaterialsBatched:createMaterial(' + mn + ')', 77);
        try {
          const created = await runMaterialCreateWithTimeout(() => mats.create(mn), MATERIAL_ASSIGN_TIMEOUT_MS, mn, isCancelled);
          checkCancel();
          if (created) {
            mats.materials[mn] = created;
            sharedBySig.set(sig, created);
          } else {
            throw new Error('createMaterial(' + mn + ') returned empty material');
          }
        } catch (matErr) {
          if (matErr && matErr.name === 'AbortError') throw matErr;
          fallbackCount += 1;
          mats.materials[mn] = getFallbackLambert();
          const detail = matErr && matErr.message ? matErr.message : String(matErr);
          const timedOut = /timeout/i.test(detail);
          try { console.warn('[CSDI-3D] Material fallback in preloadMtlMaterialsBatched:createMaterial(' + mn + '): ' + detail); } catch (e) {}
          tab.issues.push(makeIssue(
            'warning',
            'TILE_LOAD_ERROR',
            tile.objName,
            timedOut ? '材質建構逾時（已改用備援材質）' : '材質掛載失敗（已改用備援材質）',
            timedOut
              ? '材質「' + mn + '」於 preloadMtlMaterialsBatched:createMaterial 超過 3s 未回應，已切換至共用 Lambert 備援材質以免卡死。'
              : '材質「' + mn + '」於 preloadMtlMaterialsBatched:createMaterial 發生例外，已切換至共用 Lambert 備援材質繼續載入。',
            '建議切換至「Power Save」或檢查對應 .mtl 項目格式。',
            detail,
            tile.id
          ));
        }
      }
      const batchSize = resolveMaterialAssignBatchSize(getThrottleConfig());
      if ((i + 1) % batchSize === 0 || i + 1 === totalMats) {
        const reusedTag = reusedCount > 0 ? ' · ' + reusedCount + ' shared' : '';
        const fbTag = fallbackCount > 0 ? ' · ' + fallbackCount + ' fallback' : '';
        report(77, '[' + tile.objName + '] [upload] Assigning materials (' + (i + 1) + '/' + totalMats + ') · ' + mn + reusedTag + fbTag);
        await yieldForPaint();
      }
    }
    checkCancel();
    if (onStage) onStage('preloadMtlMaterialsBatched:handoff', 78);
    const finalReused = reusedCount > 0 ? ' · ' + reusedCount + ' shared' : '';
    const finalFb = fallbackCount > 0 ? ' · ' + fallbackCount + ' fallback' : '';
    report(78, '[' + tile.objName + '] [upload] Materials ready (' + totalMats + '/' + totalMats + finalReused + finalFb + ') · handoff -> parseObjWorker');
    await waitPaintSafe(40);
  } catch (err) {
    disposeTextures();
    throw err;
  }
  return { disposeTextures };
}

async function quickPreviewTileForTab(tab, tile) {
  if (!tab.source) return null;
  const stream = typeof tab.source.getStream === 'function' ? tab.source.getStream(tile.objPath) : null;
  let stats;
  if (stream) {
    stats = await scanObjQuickStatsFromStream(stream);
  } else {
    const raw = await tab.source.readText(tile.objPath);
    stats = scanObjQuickStats(raw);
  }
  tab.quickStats[tile.id] = stats;
  if (stats.mtlLib && !tile.declaredMtl) tile.declaredMtl = stats.mtlLib;
  return stats;
}

async function loadSingleTileForTab(tab, tile, onSubProgress, isCancelled) {
  if (!tab.source || tab.loadedAssets.has(tile.id)) return;
  const pathMap = new Map(), baseMap = new Map(), urlLabelMap = new Map(), blobUrls = [];
  const maps = tab.assetMaps;
  const yielder = createTimeSliceYielder();
  const report = (pct, step) => {
    if (typeof onSubProgress === 'function') onSubProgress(pct, step);
    else setTabProgress(tab, pct, step);
  };

  // Acquire OBJ as Blob/File (never convert giant OBJ into a UTF-16 string on main thread)
  const rawObjFile = tab.source.getRawFile ? tab.source.getRawFile(tile.objPath) : null;
  const objHintMb = ((rawObjFile ? rawObjFile.size : (tile.sizeBytes || 0)) / (1024 * 1024)).toFixed(1);
  report(30, '[' + tile.objName + '] [read] Preparing OBJ stream (' + objHintMb + ' MB)');
  const objBlob = rawObjFile || await tab.source.readBlob(tile.objPath, 'application/octet-stream');
  const mtlPaths = [...tile.mtlPaths];
  if (!mtlPaths.length && maps) {
    const headBytes = new Uint8Array(await objBlob.slice(0, 8192).arrayBuffer());
    const hint = extractMtllibFromBytes(headBytes);
    if (hint) {
      const matchedMtl = maps.pathMap.get(normPath(hint)) || maps.baseMap.get(baseName(hint)) || maps.stemMap.get(stemOf(hint));
      if (matchedMtl && !mtlPaths.includes(matchedMtl)) mtlPaths.unshift(matchedMtl);
    }
  }
  if (!mtlPaths.length && tab.unassignedMtls.length) mtlPaths.push(...tab.unassignedMtls);

  // Resolve companion textures in O(1) via flat lowercase basename Map
  const texSet = new Set(tile.texPaths.length ? tile.texPaths : tab.unassignedTexs);
  let rawMtlText = '';
  if (mtlPaths.length && tab.source.hasFile(mtlPaths[0])) {
    report(38, '[' + tile.objName + '] [read] Reading MTL definitions');
    rawMtlText = await tab.source.readText(mtlPaths[0]);
    if (maps) {
      for (const ref of extractMtlTexRefs(rawMtlText)) {
        const hit = maps.pathMap.get(normPath(ref)) || maps.baseMap.get(baseName(ref));
        if (hit) texSet.add(hit);
      }
    }
  }
  const texPaths = Array.from(texSet);
  const totalTex = texPaths.length;

  let texBytes = 0;
  if (totalTex > 0) {
    const tReport = createThrottledReport(report, PROGRESS_THROTTLE_MS);
    let processed = 0, cacheHits = 0;
    const archKey = (tab.fileName || tab.title || 'zip') + '|' + (tab.archiveBytes || 0);
    while (processed < totalTex) {
      checkCancel();
      const cfg = getThrottleConfig();
      const conc = resolveDecodeConcurrency(cfg);
      const end = Math.min(totalTex, processed + conc);
      const idxs = [];
      for (let i = processed; i < end; i++) idxs.push(i);
      await Promise.all(idxs.map(async (i) => {
        const p = texPaths[i];
        if (!tab.source.hasFile(p)) return;
        const mime = p.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
        const safeMax = resolveSafeMaxTex(cfg.maxTex);
        const ck = archKey + '|' + p + '|' + safeMax;
        let hit = getSessionTex(ck);
        if (hit) {
          cacheHits += 1;
        } else {
          const raw = await tab.source.readBlob(p, mime);
          const dec = await downscaleIfNeeded(raw, safeMax, mime);
          hit = dec;
          setSessionTex(ck, dec, dec.blob.size || 0);
        }
        texBytes += Math.round(hit.w * hit.h * 4 * 1.33);
        const url = URL.createObjectURL(hit.blob);
        blobUrls.push(url);
        urlLabelMap.set(url, baseName(p));
        pathMap.set(normPath(p), url);
        if (!baseMap.has(baseName(p))) baseMap.set(baseName(p), url);
      }));
      processed = end;
      const cacheTag = cacheHits > 0 ? ' · ' + cacheHits + ' cached' : '';
      tReport.report(42 + Math.round((processed / totalTex) * 26), '[' + tile.objName + '] [decode] Texture (' + processed + '/' + totalTex + ') · ' + baseName(texPaths[end - 1]) + cacheTag);
      await yielder.maybeYield(cfg.yieldBudgetMs, cfg.texPause);
    }
    tReport.flush();
  }

  const manager = new THREE.LoadingManager();
  manager.setURLModifier(url => {
    if (!url || url.startsWith('blob:') || url.startsWith('data:')) return url;
    const clean = url.split('?')[0].split('#')[0];
    const np = normPath(clean);
    if (pathMap.has(np)) return pathMap.get(np);
    return baseMap.get(baseName(clean)) || url;
  });

  let mats = null;
  let disposeMtlTextures = null;
  let partialModel = null;
  let watchdog = null;
  const checkCancel = () => {
    if (isCancelled && isCancelled()) throw new DOMException('Loading cancelled', 'AbortError');
  };
  const armWatchdog = (label, pctHint) => {
    if (!watchdog) {
      watchdog = createStageWatchdog(label, POST_MTL_STAGE_TIMEOUT_MS, (stalledStage, elapsedMs) => {
        const secs = Math.round(elapsedMs / 1000);
        tab.issues.push(makeIssue('warning', 'TILE_LOAD_ERROR', tile.objName, '子階段逾時警告 (>15s)', '階段「' + stalledStage + '」已執行超過 ' + secs + 's，可能仍在建立大型 Mesh 或被瀏覽器節流。', '可按「Cancel」立即中止並釋放貼圖記憶體。', '', tile.id));
        report(pctHint, '[' + tile.objName + '] [warn] Slow (>15s) in ' + stalledStage + ' · 可按 Cancel 中止');
      });
    } else {
      watchdog.stage(label);
    }
  };
  try {
    if (rawMtlText) {
      armWatchdog('loadSingleTileForTab:parseMtl', 72);
      report(72, '[' + tile.objName + '] [parse] Parsing MTL materials');
      const resolveTexUrl = (url) => {
        if (!url || url.startsWith('blob:') || url.startsWith('data:')) return url;
        const clean = url.split('?')[0].split('#')[0];
        const np = normPath(clean);
        if (pathMap.has(np)) return pathMap.get(np);
        return baseMap.get(baseName(clean)) || '';
      };
      const cleanedMtl = normalizeMtl(rawMtlText)
        .split(/\\r?\\n/)
        .filter((line) => {
          const m = line.trim().match(/^(?:map_ka|map_kd|map_ks|map_ke|map_ns|map_d|map_bump|bump|disp|decal|refl|norm)\\s+(.+)$/i);
          if (!m || !m[1]) return true;
          const toks = m[1].trim().split(/\\s+/);
          let i = 0;
          while (i < toks.length - 1) {
            if (toks[i] === '-s' || toks[i] === '-o' || toks[i] === '-t') i += 4;
            else if (toks[i] === '-mm') i += 3;
            else if (toks[i].startsWith('-')) i += 2;
            else break;
          }
          const resolved = resolveTexUrl(toks.slice(Math.min(i, toks.length - 1)).join(' '));
          return resolved.startsWith('blob:') || resolved.startsWith('data:');
        })
        .join('\\n');
      try {
        mats = new MTLLoader(manager).parse(cleanedMtl, '');
        armWatchdog('preloadMtlMaterialsBatched:init', 72);
        report(72, '[' + tile.objName + '] [upload] Preloading MTL textures for WebGL');
        await yieldForPaint();
        const preloadRes = await preloadMtlMaterialsBatched({
          mats,
          resolveTexUrl,
          urlLabelMap,
          tab,
          tile,
          report,
          isCancelled,
          totalTexHint: totalTex,
          onStage: armWatchdog,
        });
        disposeMtlTextures = preloadRes && preloadRes.disposeTextures;
      } catch (mtlErr) {
        if (mtlErr && mtlErr.name === 'AbortError') throw mtlErr;
        try { console.error('[CSDI-3D] MTL preload/assign failed for ' + tile.objName, mtlErr); } catch (e) {}
        tab.issues.push(makeIssue('warning', 'MISSING_MTL', tile.objName, '.mtl 材質解析失敗', '讀取「' + mtlPaths[0] + '」失敗，模型將以預設灰白色顯示。', '請確認 .mtl 檔案格式正確。', mtlErr.message || String(mtlErr), tile.id));
      }
      checkCancel();
      await yieldForPaint();
    }

    checkCancel();
    const objSizeMb = (objBlob.size / (1024 * 1024)).toFixed(1);
    armWatchdog('loadSingleTileForTab:parseObjBlobInWorker (' + objSizeMb + ' MB)', 78);
    report(78, '[' + tile.objName + '] [parse] Streaming OBJ in Worker (0.0 / ' + objSizeMb + ' MB)');
    await waitPaintSafe(40);
    const parsedObj = await parseObjBlobInWorker(objBlob, (p) => {
      const rm = (p.bytesRead / (1024 * 1024)).toFixed(1);
      const tm = (p.totalBytes / (1024 * 1024)).toFixed(1);
      const frac = p.totalBytes > 0 ? Math.min(1, p.bytesRead / p.totalBytes) : 0;
      if (p.phase === 'finalizing') {
        armWatchdog('parseObjBlobInWorker:finalizing', 80);
        report(80, '[' + tile.objName + '] [parse] Transferring geometry (' + p.vertices.toLocaleString() + ' v · ' + p.faces.toLocaleString() + ' f)');
      } else {
        armWatchdog('parseObjBlobInWorker:chunk (' + rm + '/' + tm + ' MB)', 78);
        report(78 + Math.round(frac * 2), '[' + tile.objName + '] [parse] Streaming OBJ (' + rm + ' / ' + tm + ' MB · ' + p.faces.toLocaleString() + ' f)');
      }
    }, isCancelled);
    checkCancel();
    armWatchdog('loadSingleTileForTab:buildGroupFromParsedObj (' + parsedObj.meshes.length + ' groups)', 80);
    report(80, '[' + tile.objName + '] [mesh] Building BufferGeometries (' + parsedObj.meshes.length + ' groups · ' + parsedObj.totalVertices.toLocaleString() + ' v)');
    await waitPaintSafe(20);
    const model = buildGroupFromParsedObj(parsedObj, mats, tile.objName);
    partialModel = model;
    checkCancel();

    let verts = 0, tris = 0;
    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const texPolicy = resolveLightweightTexturePolicy(totalTex, getThrottleConfig().mode, maxAniso);
    const configuredTextures = new Set();
    const configuredMaterials = new Set();
    const meshList = [];
    model.traverse(m => { if (m.isMesh) meshList.push(m); });
    armWatchdog('loadSingleTileForTab:configureMeshes (0/' + meshList.length + ')', 80);
    report(80, '[' + tile.objName + '] [mesh] Assigning materials & bounds (0/' + meshList.length + ')' + (texPolicy.lightweight ? ' · light-tex' : ''));
    await yieldForPaint();
    for (let mi = 0; mi < meshList.length; mi++) {
      checkCancel();
      const m = meshList[mi];
      const pos = m.geometry.getAttribute('position');
      if (pos) { verts += pos.count; tris += m.geometry.index ? Math.floor(m.geometry.index.count / 3) : Math.floor(pos.count / 3); }
      if (!m.geometry.getAttribute('normal')) m.geometry.computeVertexNormals();
      const ms = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of ms) {
        if (!mat || configuredMaterials.has(mat)) continue;
        configuredMaterials.add(mat);
        mat.side = THREE.DoubleSide;
        if (mat.map && !configuredTextures.has(mat.map)) {
          configuredTextures.add(mat.map);
          mat.map.colorSpace = THREE.SRGBColorSpace;
          mat.map.generateMipmaps = texPolicy.generateMipmaps;
          mat.map.minFilter = texPolicy.minFilter;
          mat.map.magFilter = texPolicy.magFilter;
          mat.map.anisotropy = texPolicy.anisotropy;
          mat.map.needsUpdate = true;
          if (mat.color) mat.color.setHex(0xffffff);
        } else if (mat.map && mat.color) {
          mat.color.setHex(0xffffff);
        }
        if ('wireframe' in mat) mat.wireframe = tab.wireframe;
        if (!texPolicy.lightweight) mat.needsUpdate = true;
      }
      if ((mi + 1) % 32 === 0 && mi + 1 < meshList.length) {
        const pctNow = 80 + Math.round(((mi + 1) / meshList.length) * 15);
        armWatchdog('loadSingleTileForTab:configureMeshes (' + (mi + 1) + '/' + meshList.length + ')', pctNow);
        report(pctNow, '[' + tile.objName + '] [mesh] Assigning materials & bounds (' + (mi + 1) + '/' + meshList.length + ')');
        await yielder.maybeYield(16, 0);
      }
    }

    checkCancel();
    armWatchdog('loadSingleTileForTab:firstFrameRender (' + meshList.length + ' meshes)', 96);
    report(96, '[' + tile.objName + '] [upload] Finalizing / First frame render (' + meshList.length + ' meshes · ' + configuredTextures.size + ' tex)');
    await waitPaintSafe(60);
    checkCancel();
    armWatchdog('loadSingleTileForTab:finalizeAndAlign', 98);
    report(98, '[' + tile.objName + '] [merge] Finalizing tile hierarchy & HK1980 bounds');
    await yieldForPaint();

    const rawBox = new THREE.Box3().setFromObject(model);
    if (!tab.sharedOrigin && !rawBox.isEmpty()) tab.sharedOrigin = rawBox.getCenter(new THREE.Vector3());
    const holder = new THREE.Group();
    if (tab.sharedOrigin) model.position.set(-tab.sharedOrigin.x, -tab.sharedOrigin.y, -tab.sharedOrigin.z);
    holder.add(model);
    tab.modelObject.add(holder);
    partialModel = null;
    alignTabModel(tab);

    tab.loadedAssets.set(tile.id, { holder, blobUrls, verts, memBytes: verts * 32 + tris * 12 + texBytes, texCount: totalTex });
    disposeMtlTextures = null;
    recalcTabStats(tab);
  } catch (err) {
    if (partialModel) { disposeObject(partialModel); partialModel = null; }
    if (disposeMtlTextures) { disposeMtlTextures(); disposeMtlTextures = null; }
    blobUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch (e) {} });
    throw err;
  } finally {
    if (watchdog) watchdog.clear();
  }
}

function makeZipSource(zip, entries) {
  return {
    kind: 'zip',
    entries,
    hasFile: p => Boolean(zip.files[p] && !zip.files[p].dir),
    readText: p => zip.files[p].async('string'),
    readBlob: async (p, mime) => {
      const raw = await zip.files[p].async('blob');
      return raw.type ? raw : new Blob([raw], { type: mime });
    },
    getStream: null,
  };
}

function makeZipJsSource(entriesMap, entries, ctx) {
  const wrapErr = (err, label) => {
    if (err && err.name === 'AbortError') return err;
    if (isPermissionErr(err)) return makeStageErr('file-read', err, [label], ctx);
    return makeStageErr('unzip', err, [label], ctx);
  };
  let chain = Promise.resolve();
  const enqueue = (fn) => {
    const run = chain.then(fn, fn);
    chain = run.then(() => {}, () => {});
    return run;
  };
  const blobCache = new Map();
  let blobBytes = 0;
  return {
    kind: 'zip',
    entries,
    hasFile: p => entriesMap.has(p),
    clearCache: () => { blobCache.clear(); blobBytes = 0; },
    readText: async p => {
      const entry = entriesMap.get(p);
      if (!entry) throw new Error('Entry not found in ZIP: ' + p);
      return enqueue(async () => {
        try {
          return await entry.getData(new TextWriter('utf-8'), { useWebWorkers: false });
        } catch (err) {
          throw wrapErr(err, 'zip.js getData(Text)');
        }
      });
    },
    readBlob: async (p, mime) => {
      const cached = blobCache.get(p);
      if (cached) return cached;
      const entry = entriesMap.get(p);
      if (!entry) throw new Error('Entry not found in ZIP: ' + p);
      return enqueue(async () => {
        const hitAgain = blobCache.get(p);
        if (hitAgain) return hitAgain;
        try {
          const raw = await entry.getData(new BlobWriter(mime), { useWebWorkers: false });
          const typed = raw.type ? raw : new Blob([raw], { type: mime });
          if (typed.size <= MAX_CACHEABLE_BYTES) {
            while (blobCache.size > 0 && (blobCache.size >= 24 || blobBytes + typed.size > 24 * 1024 * 1024)) {
              const ok = blobCache.keys().next().value;
              const ov = blobCache.get(ok);
              if (ov) blobBytes = Math.max(0, blobBytes - (ov.size || 0));
              blobCache.delete(ok);
            }
            blobCache.set(p, typed);
            blobBytes += typed.size;
          }
          return typed;
        } catch (err) {
          throw wrapErr(err, 'zip.js getData(Blob)');
        }
      });
    },
    getStream: null,
  };
}

function makeFolderSource(validFiles) {
  const fileMap = new Map();
  const entries = [];
  for (const item of validFiles) {
    fileMap.set(item.path, item.file);
    entries.push({ path: item.path, size: item.file.size || 0 });
  }
  const decoder = new TextDecoder('utf-8');
  return {
    kind: 'folder',
    entries,
    hasFile: p => fileMap.has(p),
    readText: async p => {
      const buf = await readLocalFileWithFallback(fileMap.get(p));
      return decoder.decode(buf);
    },
    readBlob: async (p, mime) => {
      const f = fileMap.get(p);
      const buf = await readLocalFileWithFallback(f);
      return new Blob([buf], { type: f.type || mime });
    },
    getStream: p => {
      const f = fileMap.get(p);
      return (f && typeof f.stream === 'function') ? f.stream() : null;
    },
    getRawFile: p => fileMap.get(p) || null,
  };
}

async function indexAndLoadSource(tab, source, skippedCount, initialLoadLimit) {
  tab.source = source;
  tab.step = 'Worker 掃描、過濾與排序目錄中...'; tab.progress = 16; renderUI();
  const indexed = await indexEntriesInWorker(source.entries);
  if (!indexed.tiles.length) throw new Error('No .obj file found inside this archive or folder.');

  tab.assetMaps = buildFlatAssetMaps(indexed.valid);
  tab.tiles = indexed.tiles;
  tab.unassignedMtls = indexed.unassignedMtls;
  tab.unassignedTexs = indexed.unassignedTexs;
  tab.usedWorker = indexed.usedWorker;
  tab.failedIds = new Set();
  tab.quickStats = {};
  tab.previewingIds = {};
  tab.issues = [];

  const totalSkipped = skippedCount + (indexed.skipped || 0);
  const totalArchiveBytes = indexed.valid.reduce((s, e) => s + (e.size || 0), 0);
  const isStreamingZip = tab.zipEngine === 'zip.js' || tab.zipEngine === 'url';
  const memLimit = ((mem || 8) <= 4 ? 120 : 250) * 1024 * 1024;
  if (!isStreamingZip && totalArchiveBytes > memLimit) {
    tab.issues.push(makeIssue('warning', 'OUT_OF_MEMORY', tab.fileName, '檔案體積較大（記憶體風險）', '總大小約 ' + Math.round(totalArchiveBytes / 1048576) + ' MB。', '建議切換至 Power Save 模式，並先用「快速預覽」檢查頂點面數再逐個載入 Tile。'));
  } else if (isStreamingZip && tab.archiveBytes > 0) {
    tab.issues.push(makeIssue(
      'info',
      'UNMATCHED_ASSET',
      tab.fileName,
      tab.isZip64 ? '已啟用 ZIP64 串流按需索引（>2GB 安全模式）' : '已啟用串流按需索引（僅載入點擊之 Tile）',
      '檔案大小：' + fmtBytes(tab.archiveBytes) + '｜ZIP64：' + (tab.isZip64 ? '已啟用（64-bit 偏移量）' : '標準 32-bit') + '｜引擎：' + tab.zipEngine + '。匯入時僅讀取 Central Directory 目錄，唔會一次過解壓全部檔案入 RAM。',
      '可於右側 Tiles 清單按需載入或卸載個別 Tile，節省裝置記憶體。'
    ));
  }
  if (totalSkipped > 0) {
    tab.issues.push(makeIssue('info', 'UNMATCHED_ASSET', tab.fileName, '已自動略過 ' + totalSkipped + ' 個系統／快取檔', '背景索引已自動忽略 .trashed-*、__MACOSX/、._*、.DS_Store 同縮圖快取。', '只保留有效嘅 .obj、.mtl 及貼圖檔參與排序與按需載入。'));
  }
  for (const tile of tab.tiles) {
    if (tile.parsedId.kind === 'alpha') {
      tab.issues.push(makeIssue('warning', 'ID_PARSE_FALLBACK', tile.objName, '編號／座標解析失敗', '未能從「' + tile.objName + '」識別座標或圖幅編號，已改用自然排序。', '建議命名為 Tile_+X_+Y.obj 或包含圖幅編號。', '', tile.id));
    }
    if (!tile.mtlPaths.length && !tab.unassignedMtls.length) {
      tab.issues.push(makeIssue('warning', 'MISSING_MTL', tile.objName, '缺少 .mtl 材質檔', '未能為「' + tile.objName + '」配對 .mtl 檔，模型將以預設灰白色顯示（載入時仍會檢查自訂 mtllib）。', '請檢查是否有對應的 .mtl 檔。', '', tile.id));
    }
  }

  tab.rootGroup = new THREE.Group();
  tab.modelObject = new THREE.Group();
  tab.rootGroup.add(tab.modelObject);

  // When a ZIP/folder contains multiple subfolders or >=512MB / ZIP64 archive, only decompress the first tile payload upfront!
  const multiSubfolder = countUniqueObjFolders(tab.tiles) > 1 || tab.isZip64 || tab.archiveBytes >= JSZIP_LEGACY_MAX_BYTES;
  const effectiveLimit = (initialLoadLimit !== undefined) ? initialLoadLimit : (multiSubfolder ? 1 : 8);
  const targetCount = Math.min(tab.tiles.length, Math.max(1, effectiveLimit));

  let loadedCount = 0;
  const runGen = tab.loadGen = (tab.loadGen || 0) + 1;
  for (let i = 0; i < tab.tiles.length && loadedCount < targetCount; i++) {
    if (tab.loadGen !== runGen || tab.status !== 'loading') return;
    const curTile = tab.tiles[i];
    const tileTag = '[' + (loadedCount + 1) + '/' + targetCount + ']';
    setTabProgress(tab, 20 + Math.round((loadedCount / targetCount) * 75), tileTag + ' [' + curTile.objName + '] [read] Preparing tile');
    renderUI();
    try {
      await loadSingleTileForTab(tab, curTile, (subPct, subStep) => {
        if (tab.loadGen !== runGen) return;
        const base = 20 + (loadedCount / targetCount) * 75;
        const span = 75 / targetCount;
        const pct = Math.min(98, Math.round(base + ((subPct - 30) / 70) * span));
        setTabProgress(tab, pct, tileTag + ' ' + subStep);
      }, () => tab.loadGen !== runGen || tab.status !== 'loading');
      tab.failedIds.delete(curTile.id);
      loadedCount++;
    } catch (tileErr) {
      if (tileErr && tileErr.name === 'AbortError') return;
      if (isPermissionErr(tileErr) && loadedCount === 0) throw tileErr;
      tab.failedIds.add(curTile.id);
      const ci = classifyErr(tileErr, curTile.objName, 'tile-load', { fileSizeBytes: tab.archiveBytes, isZip64: tab.isZip64, engine: tab.zipEngine });
      ci.tileId = curTile.id;
      tab.issues.push(ci);
      if (targetCount > 1) loadedCount++;
    }
  }

  if (tab.loadGen !== runGen || tab.status !== 'loading') return;
  setTabProgress(tab, 99, '[' + targetCount + '/' + targetCount + '] [merge] Finalizing / First frame render...');
  await yieldForPaint();

  if (tab.pendingRestoreCamera && Array.isArray(tab.pendingRestoreCamera.position) && Array.isArray(tab.pendingRestoreCamera.target)) {
    tab.camPos = [...tab.pendingRestoreCamera.position];
    tab.camTarget = [...tab.pendingRestoreCamera.target];
    tab.near = tab.pendingRestoreCamera.near || tab.near;
    tab.far = tab.pendingRestoreCamera.far || tab.far;
    tab.pendingRestoreCamera = null;
  }
  tab.tileBookmarks = [];
  tab.loadedTileIds = Array.from(tab.loadedAssets.keys());
  tab.loadedTileNames = tab.tiles.filter(x => tab.loadedAssets.has(x.id)).map(x => x.objName);
  tab.drawerOpen = tab.tiles.length > 1 && window.innerWidth >= 640;
  tab.drawerView = 'tiles';
  tab.status = 'ready';
  setTabProgress(tab, 100, '[' + targetCount + '/' + targetCount + '] [ready] Ready');
  tab.fatalIssue = null;
  if (activeTabId === tab.id) switchTab(tab.id); else renderUI();
  saveSessionState();
}

async function handleZipBufferForTab(tab, buffer, archiveName, initialLoadLimit) {
  const ctx = { fileSizeBytes: buffer.byteLength, isZip64: buffer.byteLength >= ZIP64_BOUNDARY_BYTES, engine: 'jszip' };
  tab.zipEngine = 'jszip';
  tab.archiveBytes = buffer.byteLength;
  tab.isZip64 = ctx.isZip64;
  tab.step = 'Indexing ZIP entries (JSZip fallback)...'; tab.progress = 15; renderUI();
  let zip;
  try { zip = await JSZip.loadAsync(buffer); }
  catch (unzipErr) { throw makeStageErr('unzip', unzipErr, ['JSZip.loadAsync'], ctx); }
  tab.zip = zip;
  const entries = [];
  let skipped = 0;
  for (const [p, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    if (isJunkAssetPath(p) || !isSupportedAssetPath(p)) { skipped++; continue; }
    const sz = (entry._data && entry._data.uncompressedSize) || 0;
    entries.push({ path: p, size: sz });
  }
  await indexAndLoadSource(tab, makeZipSource(zip, entries), skipped, initialLoadLimit);
}

async function indexZipWithBlobReader(tab, blob, archiveName, initialLoadLimit, engineHint) {
  const fileSizeBytes = Number.isFinite(blob.size) ? blob.size : 0;
  const likelyZip64 = fileSizeBytes >= ZIP64_BOUNDARY_BYTES;
  const ctx = { fileSizeBytes, isZip64: likelyZip64, engine: engineHint || 'zip.js' };
  if (fileSizeBytes === 0) {
    throw makeStageErr('file-read', new Error('Selected file is empty (0 bytes).'), ['size=0'], ctx);
  }
  tab.archiveBytes = fileSizeBytes;
  tab.isZip64 = likelyZip64;
  tab.zipEngine = engineHint || 'zip.js';
  tab.step = 'Scanning Central Directory (' + fmtBytes(fileSizeBytes) + (likelyZip64 ? ' · ZIP64' : '') + ')...';
  tab.progress = 8;
  renderUI();

  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
  let rawEntries;
  try {
    rawEntries = await reader.getEntries();
  } catch (err) {
    try { await reader.close(); } catch {}
    if (isPermissionErr(err)) {
      throw makeStageErr('file-read', err, ['zip.js BlobReader.getEntries (權限檢查)'], ctx);
    }
    const msg = getErrMsg(err);
    if (fileSizeBytes <= JSZIP_LEGACY_MAX_BYTES && !isZipTruncErr(msg) && !isZip64LimitErr(msg) && typeof window.JSZip === 'function') {
      const buf = await blob.arrayBuffer();
      await handleZipBufferForTab(tab, buf, archiveName, initialLoadLimit);
      return;
    }
    throw makeStageErr('unzip', err, ['zip.js BlobReader.getEntries (ZIP64)'], ctx);
  }

  let detectedZip64 = likelyZip64;
  const entriesMap = new Map();
  const entries = [];
  let skipped = 0;
  for (let i = 0; i < rawEntries.length; i++) {
    const entry = rawEntries[i];
    if (!detectedZip64 && (entry.zip64 || entry.offset >= 0xffffffff || (entry.uncompressedSize || 0) >= 0xffffffff || (entry.compressedSize || 0) >= 0xffffffff)) {
      detectedZip64 = true;
    }
    if (entry.directory) continue;
    const p = entry.filename;
    if (isJunkAssetPath(p) || !isSupportedAssetPath(p)) { skipped++; continue; }
    entriesMap.set(p, entry);
    const sz = (typeof entry.uncompressedSize === 'number' && entry.uncompressedSize >= 0) ? entry.uncompressedSize : ((typeof entry.compressedSize === 'number' && entry.compressedSize >= 0) ? entry.compressedSize : 0);
    entries.push({ path: p, size: sz });
  }

  tab.zipReader = reader;
  tab.isZip64 = detectedZip64;
  tab.archiveBytes = fileSizeBytes;
  const finalCtx = { fileSizeBytes, isZip64: detectedZip64, engine: tab.zipEngine };
  try {
    await indexAndLoadSource(tab, makeZipJsSource(entriesMap, entries, finalCtx), skipped, initialLoadLimit);
  } catch (err) {
    try { await reader.close(); } catch {}
    tab.zipReader = null;
    throw err;
  }
}

async function handleZipFileForTab(tab, file, initialLoadLimit) {
  disposeTabResources(tab);
  tab.sourceKind = 'zip';
  tab.sourceMeta = buildSourceMetaFromFile(file);
  tab.fileName = file.name;
  tab.archiveBytes = file.size || 0;
  tab.isZip64 = (file.size || 0) >= ZIP64_BOUNDARY_BYTES;
  tab.zipEngine = 'zip.js';
  tab.archiveId = parseTileId(file.name);
  tab.title = (tab.archiveId.kind === 'sheet' || tab.archiveId.kind === 'coord') ? tab.archiveId.label : (file.name.replace(/\\.zip$/i, '').slice(0, 20) || 'Tile');
  tab.status = 'loading'; tab.progress = 4; tab.step = 'Scanning Central Directory (' + fmtBytes(file.size || 0) + (tab.isZip64 ? ' · ZIP64' : '') + ')...'; tab.error = '';
  renderUI();
  scheduleSaveSession();

  await enqueueZipTask(async () => {
    if (!tabs.includes(tab)) return;
    isCurrentlyLoading = true;
    renderer.setPixelRatio(getThrottleConfig().loadDpr);
    try {
      const ctx = { fileSizeBytes: file.size || 0, isZip64: (file.size || 0) >= ZIP64_BOUNDARY_BYTES, engine: 'zip.js' };
      if (!file || file.size === 0) {
        throw makeStageErr('file-read', new Error('Selected file is empty (0 bytes).'), ['size=0'], ctx);
      }
      if (typeof file.slice === 'function') {
        try {
          await file.slice(0, Math.min(4, file.size)).arrayBuffer();
        } catch (probeErr) {
          if (isPermissionErr(probeErr)) {
            throw makeStageErr('file-read', probeErr, ['file.slice() 權限檢查'], ctx);
          }
          if (file.size <= 64 * 1024 * 1024) {
            const buffer = await readLocalFileWithFallback(file, (pct) => {
              tab.step = 'Reading file chunks (' + pct + '%)';
              setTabProgress(tab, 5 + Math.round(pct * 0.08), 'Scanning Central Directory (' + fmtBytes(file.size || 0) + ') · ' + pct + '%');
              renderUI();
            });
            await handleZipBufferForTab(tab, buffer, file.name, initialLoadLimit);
            return;
          }
          throw makeStageErr('file-read', probeErr, ['file.slice() 大檔分段讀取檢查'], ctx);
        }
      }
      await indexZipWithBlobReader(tab, file, file.name, initialLoadLimit, 'zip.js');
    } catch (err) {
      disposeTabResources(tab);
      const ci = classifyErr(err, file.name, 'file-read', { fileSizeBytes: file.size || 0, isZip64: (file.size || 0) >= ZIP64_BOUNDARY_BYTES, engine: 'zip.js' });
      tab.fatalIssue = ci;
      tab.issues = [...(tab.issues || []), ci];
      tab.status = 'error'; tab.error = ci.reason;
      renderUI();
    } finally {
      isCurrentlyLoading = false;
      renderer.setPixelRatio(getThrottleConfig().idleDpr);
    }
  });
}

async function handleFolderFilesForTab(tab, fileList, folderLabel) {
  if (!fileList || !fileList.length) return;
  disposeTabResources(tab);
  const { valid, skipped, rootName } = filterFolderFiles(fileList);
  const label = folderLabel || rootName || 'Local Folder';
  tab.sourceKind = 'folder';
  tab.zipEngine = 'folder';
  tab.sourceMeta = buildSourceMetaFromFolder(valid.map(v => v.file), label);
  tab.archiveBytes = tab.sourceMeta.sizeBytes || 0;
  tab.isZip64 = false;
  tab.fileName = label;
  tab.archiveId = parseTileId(label);
  tab.title = (tab.archiveId.kind === 'sheet' || tab.archiveId.kind === 'coord') ? tab.archiveId.label : label.slice(0, 20);
  tab.status = 'loading'; tab.progress = 6; tab.step = 'Scanning folder & skipping junk files...'; tab.error = '';
  renderUI();
  scheduleSaveSession();

  await enqueueZipTask(async () => {
    if (!tabs.includes(tab)) return;
    isCurrentlyLoading = true;
    renderer.setPixelRatio(getThrottleConfig().loadDpr);
    try {
      if (!valid.length) throw new Error('No .obj file found inside this folder.');
      await indexAndLoadSource(tab, makeFolderSource(valid), skipped, 1);
    } catch (err) {
      disposeTabResources(tab);
      const ci = classifyErr(err, label, 'file-read');
      tab.fatalIssue = ci;
      tab.issues = [...(tab.issues || []), ci];
      tab.status = 'error'; tab.error = ci.reason;
      renderUI();
    } finally {
      isCurrentlyLoading = false;
      renderer.setPixelRatio(getThrottleConfig().idleDpr);
    }
  });
}

async function handleZipUrlForTab(tab, url, titleHint) {
  disposeTabResources(tab);
  const name = titleHint || decodeURIComponent((url.split('?')[0].split('/').pop() || 'shared-map.zip').trim()) || 'shared-map.zip';
  tab.sourceKind = 'url';
  tab.zipEngine = 'url';
  tab.fileName = name;
  tab.archiveId = parseTileId(name);
  tab.title = (tab.archiveId.kind === 'sheet' || tab.archiveId.kind === 'coord') ? tab.archiveId.label : name.replace(/\\.zip$/i, '').slice(0, 20);
  tab.status = 'loading'; tab.progress = 4; tab.step = 'Downloading shared archive...'; tab.error = '';
  renderUI();

  await enqueueZipTask(async () => {
    if (!tabs.includes(tab)) return;
    isCurrentlyLoading = true;
    renderer.setPixelRatio(getThrottleConfig().loadDpr);
    try {
      const res = await fetch(url);
      if (!res.ok) throw makeStageErr('file-read', new Error('HTTP ' + res.status + ' ' + res.statusText + ' (' + url + ')'), ['fetch()']);
      const blob = await res.blob();
      await indexZipWithBlobReader(tab, blob, name, 1, 'url');
    } catch (err) {
      disposeTabResources(tab);
      const ci = classifyErr(err, name, 'file-read');
      tab.fatalIssue = ci;
      tab.issues = [...(tab.issues || []), ci];
      tab.status = 'error'; tab.error = ci.reason;
      renderUI();
    } finally {
      isCurrentlyLoading = false;
      renderer.setPixelRatio(getThrottleConfig().idleDpr);
    }
  });
}

async function collectDroppedFiles(dt) {
  const items = dt.items;
  if (items && items.length && typeof items[0].webkitGetAsEntry === 'function') {
    const entries = [];
    let hasDir = false, firstDir = '';
    for (let i = 0; i < items.length; i++) {
      const en = items[i].webkitGetAsEntry();
      if (en) { entries.push(en); if (en.isDirectory) { hasDir = true; if (!firstDir) firstDir = en.name; } }
    }
    if (hasDir || entries.length > 1) {
      const out = [];
      const walk = async (entry, prefix) => {
        if (entry.isFile) {
          const f = await new Promise((res, rej) => entry.file(res, rej));
          const rel = prefix ? (prefix + '/' + entry.name) : entry.name;
          try { Object.defineProperty(f, 'webkitRelativePath', { value: rel, configurable: true }); } catch {}
          out.push(f);
        } else if (entry.isDirectory) {
          const reader = entry.createReader();
          const next = prefix ? (prefix + '/' + entry.name) : entry.name;
          while (true) {
            const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
            if (!batch || !batch.length) break;
            for (const c of batch) await walk(c, next);
          }
        }
      };
      for (const e of entries) await walk(e, '');
      return { files: out, isFolder: true, folderLabel: firstDir };
    }
  }
  const arr = Array.from(dt.files || []);
  const isFolder = arr.length > 1 || arr.some(f => Boolean(f.webkitRelativePath) || !/\\.zip$/i.test(f.name));
  return { files: arr, isFolder, folderLabel: (arr[0] && arr[0].webkitRelativePath) ? arr[0].webkitRelativePath.split('/')[0] : '' };
}

function updateTelemetryUI() {
  const cfg = getThrottleConfig();
  document.getElementById('device-tier-lbl').textContent = 'Device Tier: ' + deviceTier;
  document.getElementById('fps-lbl').textContent = 'FPS: ' + liveFps;
  document.getElementById('mode-active-lbl').textContent = (modeSetting === 'auto' ? 'Auto (' + cfg.label + ')' : cfg.label);
  const t = getActiveTab();
  const stats = document.getElementById('model-stats-lbl');
  if (t && t.status === 'ready') {
    const sizePart = t.archiveBytes > 0 ? (fmtBytes(t.archiveBytes) + (t.isZip64 ? ' · ZIP64' : '') + ' · ') : '';
    stats.textContent = sizePart + 'Vertices: ' + t.vertices.toLocaleString() + ' · Est. Mem: ' + fmtBytes(t.memBytes) + ' · Tiles: ' + t.loadedAssets.size + '/' + t.tiles.length;
  } else if (t && t.status === 'restored') {
    stats.textContent = '已還原紀錄：' + ((t.sourceMeta && t.sourceMeta.name) || t.fileName || t.title) + '（請重新授權掛載）';
  } else {
    stats.textContent = 'No model loaded';
  }
}

function renderDrawer(tab) {
  const drawer = document.getElementById('tile-drawer');
  const toggleBtn = document.getElementById('tiles-toggle-btn');
  const issuesBtn = document.getElementById('issues-toggle-btn');
  if (!tab || (tab.status !== 'ready' && tab.status !== 'restored')) {
    drawer.classList.add('hidden');
    toggleBtn.classList.add('hidden');
    issuesBtn.classList.add('hidden');
    return;
  }
  const isRestored = tab.status === 'restored';
  const liveTiles = isRestored ? [] : tab.tiles;
  const bookmarkTiles = isRestored ? (tab.tileBookmarks || []) : [];
  const totalCount = isRestored ? bookmarkTiles.length : liveTiles.length;
  const loadedCount = isRestored ? (tab.loadedTileIds || []).length : tab.loadedAssets.size;
  const issues = tab.issues || [];
  const errCnt = issues.filter(i => i.severity === 'error').length;
  const warnCnt = issues.filter(i => i.severity === 'warning').length;

  toggleBtn.classList.remove('hidden');
  toggleBtn.textContent = (isRestored ? '上次書籤' : 'Tiles') + ' (' + loadedCount + '/' + totalCount + ')';
  toggleBtn.classList.toggle('on', tab.drawerOpen && tab.drawerView === 'tiles');

  if (errCnt > 0 || warnCnt > 0) {
    issuesBtn.classList.remove('hidden');
    issuesBtn.classList.toggle('err', errCnt > 0);
    issuesBtn.classList.toggle('warn', errCnt === 0 && warnCnt > 0);
    issuesBtn.textContent = '異常 (' + issues.length + ')';
  } else {
    issuesBtn.classList.add('hidden');
  }

  drawer.classList.toggle('hidden', !tab.drawerOpen);
  if (!tab.drawerOpen) return;

  document.getElementById('drawer-title').textContent = (isRestored ? '上次書籤' : 'Tiles') + ' (' + loadedCount + '/' + totalCount + ')';
  document.getElementById('drawer-sub').textContent =
    (tab.archiveId ? tab.archiveId.label + ' · ' : '') +
    tab.fileName +
    (tab.archiveBytes > 0 ? (' · ' + fmtBytes(tab.archiveBytes)) : '') +
    (tab.isZip64 ? ' · ZIP64' : '');

  const tTabBtn = document.getElementById('drawer-tab-tiles');
  const lTabBtn = document.getElementById('drawer-tab-log');
  tTabBtn.classList.toggle('active', tab.drawerView === 'tiles');
  lTabBtn.classList.toggle('active', tab.drawerView === 'log');
  lTabBtn.classList.toggle('err', tab.drawerView !== 'log' && errCnt > 0);
  lTabBtn.classList.toggle('warn', tab.drawerView !== 'log' && errCnt === 0 && warnCnt > 0);
  lTabBtn.textContent = '錯誤記錄 (' + issues.length + ')';

  const banner = document.getElementById('drawer-issue-banner');
  if (tab.drawerView === 'tiles' && (errCnt > 0 || warnCnt > 0)) {
    banner.classList.remove('hidden');
    banner.classList.toggle('err', errCnt > 0);
    banner.classList.toggle('warn', errCnt === 0 && warnCnt > 0);
    banner.textContent = '偵測到異常：' + (errCnt ? errCnt + ' 錯誤 ' : '') + (warnCnt ? warnCnt + ' 警告' : '') + ' · 查看詳情';
  } else {
    banner.classList.add('hidden');
  }

  document.getElementById('drawer-tile-controls').classList.toggle('hidden', tab.drawerView !== 'tiles');
  document.getElementById('drawer-log-controls').classList.toggle('hidden', tab.drawerView !== 'log');

  const list = document.getElementById('drawer-list');
  list.innerHTML = '';

  if (tab.drawerView === 'log') {
    if (!issues.length) {
      const empty = document.createElement('div');
      empty.style.cssText = 'padding:24px 12px;text-align:center;color:var(--muted);font-size:12px;';
      empty.textContent = '暫無錯誤或異常記錄。';
      list.appendChild(empty);
      return;
    }
    const wrap = document.createElement('div');
    wrap.style.padding = '10px';
    [...issues].reverse().forEach(it => {
      const card = document.createElement('div');
      card.className = 'issue-card ' + (it.severity === 'error' ? 'err' : it.severity === 'warning' ? 'warn' : '');
      const h = document.createElement('div'); h.style.fontWeight = '700'; h.textContent = it.title;
      const tg = document.createElement('div'); tg.style.cssText = 'color:#7dd3fc;font-size:11px;margin-top:2px;'; tg.textContent = '對象：' + it.tileName;
      const r = document.createElement('div'); r.textContent = '原因：' + it.reason;
      const sg = document.createElement('div'); sg.textContent = '建議：' + it.suggestion;
      card.append(h, tg, r, sg);
      if (it.detail) { const dt = document.createElement('div'); dt.className = 'issue-detail'; dt.textContent = it.detail; card.appendChild(dt); }
      wrap.appendChild(card);
    });
    list.appendChild(wrap);
    return;
  }

  document.getElementById('tile-sort-select').value = tab.sortMode;
  if (isRestored) {
    if (!bookmarkTiles.length) {
      const empty = document.createElement('div');
      empty.style.cssText = 'padding:24px 12px;text-align:center;color:var(--muted);font-size:12px;';
      empty.textContent = '暫無已儲存的 Tile 書籤，請重新授權／掛載本機檔案。';
      list.appendChild(empty);
      return;
    }
    const loadedSet = new Set(tab.loadedTileIds || []);
    const sortedBm = [...bookmarkTiles].sort((a, b) => {
      if (tab.sortMode === 'id-desc') return cmpTileIds(b, a);
      if (tab.sortMode === 'filename') return natCmp(a.folder || '', b.folder || '') || natCmp(a.objName, b.objName);
      if (tab.sortMode === 'size') return (b.totalSizeBytes || 0) - (a.totalSizeBytes || 0);
      return cmpTileIds(a, b);
    });
    sortedBm.forEach((bm, idx) => {
      const row = document.createElement('div'); row.className = 'tile-row';
      const meta = document.createElement('div'); meta.className = 'tile-meta';
      const idLine = document.createElement('div'); idLine.className = 'tile-id-line';
      idLine.textContent = '#' + (idx + 1) + ' · ' + ((bm.parsedId && bm.parsedId.label) || bm.objName) + ' · ' + (loadedSet.has(bm.id) ? '上次已載入' : '上次未載入');
      const nameEl = document.createElement('div'); nameEl.className = 'tile-name'; nameEl.textContent = bm.objName;
      const subEl = document.createElement('div'); subEl.className = 'tile-sub';
      subEl.textContent = fmtBytes(bm.totalSizeBytes || 0) + ' · 需重新授權掛載檔案後載入';
      meta.append(idLine, nameEl, subEl);
      row.appendChild(meta);
      list.appendChild(row);
    });
    return;
  }
  const ordered = sortTiles(tab.tiles, tab.sortMode);
  ordered.forEach((tile, idx) => {
    const loaded = tab.loadedAssets.has(tile.id);
    const failed = tab.failedIds && tab.failedIds.has(tile.id);
    const expanded = !!tab.expanded[tile.id];
    const tIssues = issues.filter(i => i.tileId === tile.id || i.tileName === tile.objName);
    const row = document.createElement('div');
    row.className = 'tile-row';
    const top = document.createElement('div');
    top.className = 'tile-row-top';

    const expBtn = document.createElement('button');
    expBtn.type = 'button'; expBtn.className = 'mini-btn'; expBtn.textContent = expanded ? '▾' : '▸';
    expBtn.onclick = () => { tab.expanded[tile.id] = !expanded; renderDrawer(tab); };

    const meta = document.createElement('div');
    meta.className = 'tile-meta';
    const idLine = document.createElement('div'); idLine.className = 'tile-id-line';
    const flag = failed ? ' [失敗]' : (tIssues.length ? ' [!]' : '');
    idLine.textContent = '#' + (idx + 1) + ' · ' + tile.parsedId.label + ' · ' + (loaded ? '已載入' : (failed ? '失敗' : '未載入')) + flag;
    const nameEl = document.createElement('div'); nameEl.className = 'tile-name'; nameEl.textContent = tile.objName;
    const subEl = document.createElement('div'); subEl.className = 'tile-sub';
    subEl.textContent = fmtBytes(tile.totalSize) + ' · ' + (tile.mtlPaths.length ? tile.mtlPaths.length + ' MTL' : '缺 MTL') + (tile.texPaths.length ? ' · ' + tile.texPaths.length + ' 貼圖' : '');
    meta.append(idLine, nameEl, subEl);
    const qStats = tab.quickStats && tab.quickStats[tile.id];
    const isLargeObj = (tile.objSize || 0) >= LARGE_OBJ_BYTES;
    if (qStats) {
      const qs = document.createElement('div');
      qs.className = 'tile-sub'; qs.style.color = '#6ee7b7';
      qs.setAttribute('data-testid', 'tile-preview-stats-' + idx);
      qs.textContent = '預覽：v ' + qStats.vertexCount.toLocaleString() + ' · f ' + qStats.faceCount.toLocaleString();
      meta.appendChild(qs);
    } else if (!loaded && isLargeObj) {
      const lh = document.createElement('div');
      lh.className = 'tile-sub'; lh.style.color = '#fcd34d';
      lh.textContent = '大型檔案 · 可快速預覽（只讀 v/f）';
      meta.appendChild(lh);
    }

    const actions = document.createElement('div'); actions.className = 'tile-actions';
    if (!loaded) {
      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'mini-btn';
      prevBtn.setAttribute('data-testid', 'quick-preview-btn-' + idx);
      prevBtn.title = '快速預覽（只讀 v/f 頂點面數）';
      prevBtn.textContent = (tab.previewingIds && tab.previewingIds[tile.id]) ? '統計中…' : '快速預覽';
      if (isLargeObj) { prevBtn.style.color = '#fde68a'; prevBtn.style.borderColor = 'rgba(245,158,11,0.45)'; }
      prevBtn.onclick = async () => {
        tab.previewingIds[tile.id] = true; renderDrawer(tab);
        try { await quickPreviewTileForTab(tab, tile); }
        catch (err) { const ci = classifyErr(err, tile.objName, 'tile-load', { fileSizeBytes: tab.archiveBytes, isZip64: tab.isZip64, engine: tab.zipEngine }); ci.tileId = tile.id; tab.issues.push(ci); }
        finally { delete tab.previewingIds[tile.id]; renderUI(); }
      };
      actions.appendChild(prevBtn);
    }
    const jumpBtn = document.createElement('button'); jumpBtn.type = 'button'; jumpBtn.className = 'mini-btn'; jumpBtn.textContent = '跳轉';
    jumpBtn.onclick = async () => {
      if (!tab.loadedAssets.has(tile.id)) {
        try { await enqueueZipTask(() => loadSingleTileForTab(tab, tile)); tab.failedIds.delete(tile.id); }
        catch (err) { tab.failedIds.add(tile.id); const ci = classifyErr(err, tile.objName, 'tile-load', { fileSizeBytes: tab.archiveBytes, isZip64: tab.isZip64, engine: tab.zipEngine }); ci.tileId = tile.id; tab.issues.push(ci); }
        renderUI();
      }
      focusOnTile(tab, tile);
    };
    const toggleLoadBtn = document.createElement('button'); toggleLoadBtn.type = 'button';
    toggleLoadBtn.className = 'mini-btn ' + (loaded ? 'danger' : 'accent');
    toggleLoadBtn.textContent = loaded ? '卸載' : '載入';
    toggleLoadBtn.onclick = async () => {
      if (loaded) { unloadTileAsset(tab, tile.id); requestRender(); renderUI(); scheduleSaveSession(); }
      else {
        try { await enqueueZipTask(() => loadSingleTileForTab(tab, tile)); tab.failedIds.delete(tile.id); }
        catch (err) { tab.failedIds.add(tile.id); const ci = classifyErr(err, tile.objName, 'tile-load', { fileSizeBytes: tab.archiveBytes, isZip64: tab.isZip64, engine: tab.zipEngine }); ci.tileId = tile.id; tab.issues.push(ci); }
        requestRender(); renderUI(); scheduleSaveSession();
      }
    };
    actions.append(jumpBtn, toggleLoadBtn);
    top.append(expBtn, meta, actions);
    row.appendChild(top);

    if (expanded) {
      const comp = document.createElement('div'); comp.className = 'companion-list';
      const all = [...tile.mtlPaths, ...tile.texPaths];
      if (!all.length) { const e = document.createElement('div'); e.textContent = '未找到附屬 .mtl／貼圖檔'; comp.appendChild(e); }
      else { all.forEach(p => { const d = document.createElement('div'); d.textContent = origName(p) + ' (' + fmtBytes(tile.sizeMap.get(p) || 0) + ')'; comp.appendChild(d); }); }
      tIssues.forEach(it => {
        const ic = document.createElement('div'); ic.className = 'issue-card ' + (it.severity === 'error' ? 'err' : 'warn');
        ic.style.marginTop = '6px'; ic.textContent = it.title + '：' + it.reason + '（建議：' + it.suggestion + '）';
        comp.appendChild(ic);
      });
      row.appendChild(comp);
    }
    list.appendChild(row);
  });
}

function renderUI() {
  const container = document.getElementById('tabs-container');
  container.innerHTML = '';
  for (const tab of tabs) {
    const wrap = document.createElement('div');
    wrap.className = 'tab-item' + (tab.id === activeTabId ? ' active' : '');
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'tab-btn'; btn.textContent = tab.title;
    btn.onclick = () => switchTab(tab.id);
    const cls = document.createElement('button');
    cls.type = 'button'; cls.className = 'tab-close'; cls.setAttribute('aria-label', 'Close ' + tab.title); cls.textContent = '×';
    cls.onclick = () => {
      const idx = tabs.indexOf(tab);
      disposeTabResources(tab);
      tabs.splice(idx, 1);
      if (tabs.length === 0) tabs.push(createTab());
      if (activeTabId === tab.id) switchTab(tabs[Math.max(0, idx - 1)].id); else renderUI();
    };
    wrap.appendChild(btn); wrap.appendChild(cls);
    container.appendChild(wrap);
  }

  const t = getActiveTab();
  const showEmpty = Boolean(t && t.status === 'empty');
  const emptyOverlay = document.getElementById('empty-overlay');
  const collapsedGuideBar = document.getElementById('collapsed-guide-bar');
  if (emptyOverlay) emptyOverlay.classList.toggle('hidden', !showEmpty || emptyGuideCollapsed);
  if (collapsedGuideBar) collapsedGuideBar.classList.toggle('hidden', !showEmpty || !emptyGuideCollapsed);
  document.getElementById('restored-overlay').classList.toggle('hidden', !t || t.status !== 'restored');
  document.getElementById('progress-overlay').classList.toggle('hidden', !t || t.status !== 'loading');
  document.getElementById('error-overlay').classList.toggle('hidden', !t || t.status !== 'error');

  if (t && t.status === 'restored') {
    const metaBox = document.getElementById('restored-meta-box');
    if (metaBox) {
      metaBox.innerHTML = '';
      const rows = [
        ['來源檔案／資料夾', (t.sourceMeta && t.sourceMeta.name) || t.fileName || t.title],
        ['類型', t.sourceKind === 'folder' ? '解壓資料夾' : (t.sourceKind === 'url' ? '分享連結' : '.zip 壓縮檔')],
        ['檔案大小', fmtBytes((t.sourceMeta && t.sourceMeta.sizeBytes) || 0) + ((t.sourceMeta && t.sourceMeta.fileCount > 1) ? ('（' + t.sourceMeta.fileCount + ' 檔）') : '')],
      ];
      if (t.sourceMeta && t.sourceMeta.relativePath) rows.push(['相對路徑', t.sourceMeta.relativePath]);
      if (t.sourceMeta && t.sourceMeta.lastModified) rows.push(['最後修改時間', new Date(t.sourceMeta.lastModified).toLocaleString('zh-HK', { hour12: false })]);
      rows.push(['上次進度', Math.round(t.progress || 0) + '% · 已載入 ' + (t.loadedTileIds ? t.loadedTileIds.length : 0) + '/' + (t.tileBookmarks ? t.tileBookmarks.length : 0) + ' Tiles']);
      rows.push(['上次設定', (t.axisMode === 'z-up' ? 'Z-Up' : 'Y-Up') + ' · 排序 ' + t.sortMode + (t.wireframe ? ' · 線框模式' : '')]);
      if (t.pendingRestoreCamera && Array.isArray(t.pendingRestoreCamera.position)) {
        const p = t.pendingRestoreCamera.position;
        rows.push(['已存相機位置', '[' + p.map(v => Math.round(v)).join(', ') + ']']);
      }
      if (t.issues && t.issues.length) rows.push(['上次記錄', t.issues.length + ' 筆錯誤／警告']);
      rows.forEach(([k, v]) => {
        const d = document.createElement('div');
        const lbl = document.createElement('span'); lbl.className = 'meta-label'; lbl.textContent = k + '：';
        const val = document.createElement('span'); val.textContent = v;
        d.append(lbl, val);
        metaBox.appendChild(d);
      });
    }
    const reauthPrimary = document.getElementById('reauth-primary-btn');
    const reauthAlt = document.getElementById('reauth-alt-btn');
    if (reauthPrimary) reauthPrimary.textContent = t.sourceKind === 'folder' ? '重新授權／掛載資料夾' : '重新授權／掛載本機檔案';
    if (reauthAlt) reauthAlt.textContent = t.sourceKind === 'folder' ? '改選 .zip' : '改選資料夾';
  }

  if (t && t.status === 'loading') {
    document.getElementById('progress-title').textContent = 'Loading ' + t.title;
    document.getElementById('progress-step').textContent = t.step;
    document.getElementById('progress-fill').style.width = t.progress + '%';
    document.getElementById('progress-pct').textContent = t.progress + '%';
  }
  if (t && t.status === 'error') {
    const fi = t.fatalIssue;
    document.getElementById('fatal-title').textContent = fi ? fi.title : '無法載入 ZIP 壓縮檔';
    const szTxt = t.archiveBytes > 0 ? (' · ' + fmtBytes(t.archiveBytes) + (t.isZip64 ? ' · ZIP64' : '')) : '';
    document.getElementById('fatal-target').textContent = '對象：' + (fi ? fi.tileName : (t.fileName || t.title)) + szTxt;
    document.getElementById('fatal-reason').textContent = '原因：' + (fi ? fi.reason : t.error);
    document.getElementById('fatal-suggestion').textContent = fi ? ('建議處理：' + fi.suggestion) : '';
    const dEl = document.getElementById('fatal-detail');
    if (fi && fi.detail) { dEl.textContent = fi.detail; dEl.classList.remove('hidden'); } else { dEl.classList.add('hidden'); }
    const retryBtn = document.getElementById('retry-btn');
    if (retryBtn) {
      retryBtn.textContent = (fi && (fi.code === 'FILE_PERMISSION_LOST' || fi.code === 'FILE_READ_ERROR'))
        ? '重新授權此資料夾／檔案'
        : (t.sourceKind === 'folder' ? '選擇其他資料夾' : '選擇其他 .zip');
    }
  }
  if (t) {
    document.getElementById('axis-btn').textContent = 'Axis: ' + (t.axisMode === 'z-up' ? 'Z-Up' : 'Y-Up');
    document.getElementById('wireframe-btn').classList.toggle('on', t.wireframe);
  }
  renderDrawer(t);
  updateTelemetryUI();
}

// Controls
document.getElementById('new-tab-btn').onclick = () => { const t = createTab(); switchTab(t.id); };
document.getElementById('keep-current-btn').onclick = () => {
  const cur = getActiveTab(); if (!cur) return;
  for (let i = tabs.length - 1; i >= 0; i--) { if (tabs[i].id !== cur.id) { disposeTabResources(tabs[i]); tabs.splice(i, 1); } }
  renderUI(); scheduleSaveSession();
};
document.getElementById('release-all-btn').onclick = () => {
  while (tabs.length) disposeTabResources(tabs.pop());
  clearSessionTexCache();
  switchTab(createTab().id); saveSessionState();
};
document.getElementById('mode-select').onchange = (e) => {
  modeSetting = e.target.value;
  const cfg = getThrottleConfig();
  renderer.setPixelRatio(isCurrentlyLoading ? cfg.loadDpr : cfg.idleDpr);
  updateTelemetryUI();
  scheduleSaveSession();
};
document.getElementById('tile-sort-select').onchange = (e) => {
  const t = getActiveTab(); if (!t) return;
  t.sortMode = e.target.value; renderDrawer(t); scheduleSaveSession();
};
document.getElementById('tiles-toggle-btn').onclick = () => {
  const t = getActiveTab(); if (!t) return;
  t.drawerOpen = !(t.drawerOpen && t.drawerView === 'tiles'); t.drawerView = 'tiles'; renderDrawer(t);
};
document.getElementById('issues-toggle-btn').onclick = () => {
  const t = getActiveTab(); if (!t) return;
  t.drawerOpen = !(t.drawerOpen && t.drawerView === 'log'); t.drawerView = 'log'; renderDrawer(t);
};
document.getElementById('drawer-tab-tiles').onclick = () => { const t = getActiveTab(); if (t) { t.drawerView = 'tiles'; renderDrawer(t); } };
document.getElementById('drawer-tab-log').onclick = () => { const t = getActiveTab(); if (t) { t.drawerView = 'log'; renderDrawer(t); } };
document.getElementById('drawer-issue-banner').onclick = () => { const t = getActiveTab(); if (t) { t.drawerView = 'log'; renderDrawer(t); } };
document.getElementById('drawer-close-btn').onclick = () => { const t = getActiveTab(); if (t) { t.drawerOpen = false; renderDrawer(t); } };
document.getElementById('log-copy-btn').onclick = (e) => { const t = getActiveTab(); if (t) copyTextSafe(formatLogText(t), e.currentTarget); };
document.getElementById('log-clear-btn').onclick = () => { const t = getActiveTab(); if (t) { t.issues = []; renderDrawer(t); scheduleSaveSession(); } };
document.getElementById('fatal-copy-btn').onclick = (e) => { const t = getActiveTab(); if (t) copyTextSafe(formatLogText(t), e.currentTarget); };
document.getElementById('fatal-back-btn').onclick = () => { const t = getActiveTab(); if (t) { t.status = 'empty'; t.fatalIssue = null; renderUI(); scheduleSaveSession(); } };
document.getElementById('load-all-tiles-btn').onclick = async () => {
  const t = getActiveTab(); if (!t) return;
  for (const tile of t.tiles) {
    if (!t.loadedAssets.has(tile.id)) {
      try { await enqueueZipTask(() => loadSingleTileForTab(t, tile)); t.failedIds.delete(tile.id); }
      catch (err) { t.failedIds.add(tile.id); const ci = classifyErr(err, tile.objName, 'tile-load', { fileSizeBytes: t.archiveBytes, isZip64: t.isZip64, engine: t.zipEngine }); ci.tileId = tile.id; t.issues.push(ci); }
    }
  }
  requestRender(); renderUI(); scheduleSaveSession();
};
document.getElementById('unload-all-tiles-btn').onclick = () => {
  const t = getActiveTab(); if (!t) return;
  for (const tid of Array.from(t.loadedAssets.keys())) unloadTileAsset(t, tid);
  requestRender(); renderUI(); scheduleSaveSession();
};
renderer.domElement.addEventListener('webglcontextlost', (ev) => {
  ev.preventDefault();
  const t = getActiveTab();
  if (t) { t.issues.push(classifyErr(new Error('WebGL context lost'), t.fileName || 'Viewport', 'webgl')); renderUI(); }
});
const fileInput = document.getElementById('zip-file-input');
const folderInput = document.getElementById('folder-file-input');
const pickerFeedbackEl = document.getElementById('picker-feedback');
function showPickerFeedback(sev, msg) {
  if (!pickerFeedbackEl) return;
  pickerFeedbackEl.classList.remove('hidden');
  pickerFeedbackEl.style.borderColor = sev === 'error' ? 'rgba(239,68,68,0.5)' : sev === 'warning' ? 'rgba(245,158,11,0.5)' : 'rgba(56,189,248,0.4)';
  pickerFeedbackEl.style.background = sev === 'error' ? 'rgba(127,29,29,0.45)' : sev === 'warning' ? 'rgba(120,53,15,0.4)' : 'rgba(12,74,110,0.35)';
  pickerFeedbackEl.style.color = sev === 'error' ? '#fecaca' : sev === 'warning' ? '#fde68a' : '#e0f2fe';
  pickerFeedbackEl.textContent = msg;
}
function logPickerIssue(sev, code, kind, title, reason, suggestion, detail) {
  const t = getActiveTab();
  if (t) {
    t.issues.push(makeIssue(sev, code, kind === 'folder' ? '資料夾選擇器' : 'ZIP 檔案選擇器', title, reason, suggestion, detail || ''));
    renderUI();
  }
  showPickerFeedback(sev, title + '：' + reason + (detail ? ' (' + detail + ')' : ''));
}
function validatePickerEl(kind) {
  const el = kind === 'folder' ? folderInput : fileInput;
  if (!el || !el.isConnected) {
    logPickerIssue('error', 'FILE_PICKER_UNAVAILABLE', kind, '無法開啟檔案選擇器', '檔案輸入元件尚未掛載或已遺失。', '請重新整理頁面後再試，或使用拖放匯入。');
    return null;
  }
  if (el.disabled) {
    logPickerIssue('error', 'FILE_PICKER_DISABLED', kind, '檔案選擇器目前被停用', '輸入元件處於 disabled 狀態。', '請稍後再試。');
    return null;
  }
  try { el.value = ''; } catch (err) {
    logPickerIssue('error', 'FILE_PICKER_TRIGGER_FAILED', kind, '重設檔案選擇器失敗', '瀏覽器拒絕重設檔案輸入欄。', '請改用拖放匯入。', String(err));
    return null;
  }
  if (kind === 'folder' && !('webkitdirectory' in el || 'directory' in el)) {
    logPickerIssue('warning', 'FOLDER_PICKER_UNSUPPORTED', kind, '此瀏覽器未完整支援資料夾選擇', '缺乏 webkitdirectory 支援，若無反應請改用「選擇 .zip」。', '建議於手機改選 .zip 壓縮檔。');
    return el;
  }
  setTimeout(() => {
    showPickerFeedback('info', kind === 'folder' ? '已觸發資料夾選擇器，請於系統視窗揀選資料夾…' : '已觸發 .zip 檔案選擇器，請於系統視窗揀選壓縮檔…');
  }, 0);
  return el;
}
function triggerPickerSafe(kind) {
  const el = validatePickerEl(kind);
  if (!el) return;
  try { el.click(); } catch (err) {
    logPickerIssue('error', 'FILE_PICKER_TRIGGER_FAILED', kind, '無法彈出檔案選擇器', '瀏覽器阻止了程式觸發檔案選擇器。', '請改用直接點按標籤按鈕或拖放匯入。', err instanceof Error ? err.name + ': ' + err.message : String(err));
  }
}
const collapseBtn = document.getElementById('collapse-guide-btn');
if (collapseBtn) collapseBtn.onclick = () => { emptyGuideCollapsed = true; renderUI(); };
const expandBtn = document.getElementById('expand-guide-btn');
if (expandBtn) expandBtn.onclick = () => { emptyGuideCollapsed = false; renderUI(); };
const cancelProgressBtn = document.getElementById('progress-cancel-btn');
if (cancelProgressBtn) cancelProgressBtn.onclick = () => {
  const t = getActiveTab();
  if (!t) return;
  t.loadGen = (t.loadGen || 0) + 1;
  t.status = 'empty';
  setTabProgress(t, 0, '', true);
  renderUI();
};

document.getElementById('pick-file-btn').onclick = (e) => {
  if (!validatePickerEl('zip')) e.preventDefault();
};
document.getElementById('pick-folder-btn').onclick = (e) => {
  if (!validatePickerEl('folder')) e.preventDefault();
};
document.getElementById('pick-file-btn').onkeydown = (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); triggerPickerSafe('zip'); }
};
document.getElementById('pick-folder-btn').onkeydown = (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); triggerPickerSafe('folder'); }
};
document.getElementById('retry-btn').onclick = () => {
  const t = getActiveTab();
  triggerPickerSafe(t && t.sourceKind === 'folder' ? 'folder' : 'zip');
};
document.getElementById('reauth-primary-btn').onclick = () => {
  const t = getActiveTab();
  triggerPickerSafe(t && t.sourceKind === 'folder' ? 'folder' : 'zip');
};
document.getElementById('reauth-alt-btn').onclick = () => {
  const t = getActiveTab();
  triggerPickerSafe(t && t.sourceKind === 'folder' ? 'zip' : 'folder');
};
document.getElementById('restored-log-btn').onclick = () => {
  const t = getActiveTab(); if (!t) return;
  t.drawerOpen = true;
  t.drawerView = (t.issues && t.issues.length) ? 'log' : 'tiles';
  renderDrawer(t);
};
document.getElementById('restored-clear-btn').onclick = () => {
  const t = getActiveTab(); if (!t) return;
  t.status = 'empty'; t.fileName = ''; t.title = 'New Tab'; t.sourceMeta = null;
  t.tileBookmarks = []; t.loadedTileIds = []; t.loadedTileNames = [];
  t.issues = []; t.fatalIssue = null; t.pendingRestoreCamera = null; t.drawerOpen = false;
  renderUI(); saveSessionState();
};
fileInput.onchange = (e) => {
  const f = e.target.files[0]; e.target.value = '';
  const t = getActiveTab();
  if (f && t) { if (pickerFeedbackEl) pickerFeedbackEl.classList.add('hidden'); handleZipFileForTab(t, f); }
};
fileInput.oncancel = () => showPickerFeedback('info', '已取消選擇 .zip 檔案。');
folderInput.onchange = (e) => {
  const arr = e.target.files ? Array.from(e.target.files) : []; e.target.value = '';
  const t = getActiveTab();
  if (arr.length && t) { if (pickerFeedbackEl) pickerFeedbackEl.classList.add('hidden'); handleFolderFilesForTab(t, arr); }
};
folderInput.oncancel = () => showPickerFeedback('info', '已取消選擇資料夾。');
const dropZone = document.getElementById('drop-zone');
dropZone.ondragover = (e) => { e.preventDefault(); dropZone.classList.add('dragover'); };
dropZone.ondragleave = () => dropZone.classList.remove('dragover');
dropZone.ondrop = async (e) => {
  e.preventDefault(); dropZone.classList.remove('dragover');
  const t = getActiveTab(); if (!t) return;
  try {
    const res = await collectDroppedFiles(e.dataTransfer);
    if (!res.files.length) return;
    if (res.isFolder) handleFolderFilesForTab(t, res.files, res.folderLabel);
    else handleZipFileForTab(t, res.files[0]);
  } catch (err) {
    const ci = classifyErr(err, 'Dropped Folder', 'file-read');
    t.sourceKind = 'folder'; t.fatalIssue = ci; t.issues = [...(t.issues || []), ci];
    t.status = 'error'; t.error = ci.reason; renderUI();
  }
};
document.getElementById('axis-btn').onclick = () => {
  const t = getActiveTab(); if (!t) return;
  t.axisMode = t.axisMode === 'z-up' ? 'y-up' : 'z-up';
  if (t.rootGroup) { alignTabModel(t); switchTab(t.id); } else { renderUI(); scheduleSaveSession(); }
};
document.getElementById('wireframe-btn').onclick = () => {
  const t = getActiveTab(); if (!t) return;
  t.wireframe = !t.wireframe;
  if (t.rootGroup) { applyWireframe(t.rootGroup, t.wireframe); requestRender(); }
  renderUI(); scheduleSaveSession();
};
document.getElementById('reset-btn').onclick = () => {
  const t = getActiveTab(); if (!t) return;
  if (t.rootGroup) { alignTabModel(t); switchTab(t.id); }
};
document.getElementById('ambient-slider').oninput = (e) => {
  const v = parseFloat(e.target.value);
  ambientLight.intensity = v;
  document.getElementById('ambient-val').textContent = v.toFixed(2);
  requestRender(); scheduleSaveSession();
};
document.getElementById('dock-toggle-btn').onclick = () => {
  const panel = document.getElementById('dock-panel');
  const hidden = panel.classList.toggle('hidden');
  document.getElementById('dock-toggle-btn').textContent = hidden ? 'Show Controls' : 'Hide Controls';
};

// Restore persisted session metadata on startup (tabs, settings, bookmarks, logs, camera snapshots)
const persistedSession = loadSessionState();
let firstTab;
if (persistedSession && Array.isArray(persistedSession.tabs) && persistedSession.tabs.length) {
  nextTabSeq = Math.max(persistedSession.tabSeq || 2, persistedSession.tabs.length + 1);
  if (persistedSession.modeSetting) {
    modeSetting = persistedSession.modeSetting;
    const modeSel = document.getElementById('mode-select');
    if (modeSel) modeSel.value = modeSetting;
  }
  if (typeof persistedSession.ambientIntensity === 'number') {
    ambientLight.intensity = persistedSession.ambientIntensity;
    const ambEl = document.getElementById('ambient-slider');
    if (ambEl) ambEl.value = String(persistedSession.ambientIntensity);
    const ambVal = document.getElementById('ambient-val');
    if (ambVal) ambVal.textContent = persistedSession.ambientIntensity.toFixed(2);
  }
  for (const pt of persistedSession.tabs) hydrateTabFromPersisted(pt);
  const startId = tabs.some(x => x.id === persistedSession.activeTabId) ? persistedSession.activeTabId : tabs[0].id;
  firstTab = tabs.find(x => x.id === startId) || tabs[0];
  switchTab(firstTab.id);
} else {
  firstTab = createTab();
  switchTab(firstTab.id);
}

// Auto-queue URL params (?file=/..., ?zip=..., ?url=...) or Web Share Target / launchQueue
const launchParams = parseShareLaunchParams(window.location.search);
if (launchParams.fileUrl) {
  handleZipUrlForTab(firstTab, launchParams.fileUrl, launchParams.title);
}
if (window.launchQueue && typeof window.launchQueue.setConsumer === 'function') {
  window.launchQueue.setConsumer(async (params) => {
    const handles = params && params.files ? params.files : [];
    if (!handles.length) return;
    const resolved = [];
    for (const h of handles) {
      if (typeof h.getFile === 'function') {
        try { resolved.push(await h.getFile()); } catch {}
      }
    }
    if (!resolved.length) return;
    const t = getActiveTab() || firstTab;
    if (resolved.length === 1 && /\\.zip$/i.test(resolved[0].name)) handleZipFileForTab(t, resolved[0], 1);
    else handleFolderFilesForTab(t, resolved);
  });
}
</script>
</body>
</html>`;
}
