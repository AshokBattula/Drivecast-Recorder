// recorder-ui.js — floating recording controls, injected into the active
// tab while a recording is in progress. Uses a closed shadow root so site
// CSS can't influence the widget.
(function () {
  console.log("[DriveCast] Injected recorder UI script.");
  if (window.__driveCastUI) {
    console.log("[DriveCast] UI already exists on this tab.");
    return;
  }
  window.__driveCastUI = true;

  const host = document.createElement("div");
  host.id = "drivecast-recorder-ui";
  Object.assign(host.style, {
    position: "fixed",
    bottom: "24px",
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: "2147483647",
    display: "block",
  });
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.innerHTML = `
    <style>
      :host, .bar, .bar * {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        box-sizing: border-box;
      }
      .bar {
        display: flex;
        align-items: center;
        gap: 10px;
        background: #1a1a1a;
        color: #fff;
        padding: 8px 10px 8px 14px;
        border-radius: 999px;
        box-shadow: 0 8px 24px rgba(0,0,0,0.35);
        font-size: 13px;
        user-select: none;
        cursor: grab;
      }
      .bar.dragging { cursor: grabbing; }
      .dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: #ef4444;
        animation: pulse 1s infinite;
      }
      .paused .dot { animation: none; background: #f59e0b; }
      @keyframes pulse {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.25; }
      }
      .timer {
        font-variant-numeric: tabular-nums;
        font-weight: 600;
        min-width: 48px;
        text-align: center;
      }
      button {
        background: transparent;
        color: #fff;
        border: none;
        cursor: pointer;
        font-size: 14px;
        padding: 4px 8px;
        border-radius: 6px;
        line-height: 1;
      }
      button:hover { background: rgba(255,255,255,0.12); }
      .stop {
        background: #ef4444;
        padding: 5px 12px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
      }
      .stop:hover { background: #dc2626; }
    </style>
    <div class="bar" id="bar">
      <div class="dot"></div>
      <div class="timer" id="timer">0:00</div>
      <button id="pause" title="Pause">&#10074;&#10074;</button>
      <button id="stop" class="stop" title="Stop">&#9632; Stop</button>
    </div>
  `;
  (document.body || document.documentElement).appendChild(host);

  const bar = shadow.querySelector("#bar");
  const timerEl = shadow.querySelector("#timer");
  const pauseBtn = shadow.querySelector("#pause");
  const stopBtn = shadow.querySelector("#stop");

  const startedAt = Date.now();
  let pausedAt = null;
  let pausedTotal = 0;
  let paused = false;

  function fmt(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return mm + ":" + String(ss).padStart(2, "0");
  }
  const tick = setInterval(() => {
    if (paused) return;
    timerEl.textContent = fmt(Date.now() - startedAt - pausedTotal);
  }, 250);

  function cleanup() {
    clearInterval(tick);
    try { host.remove(); } catch (_) {}
    window.__driveCastUI = false;
  }

  pauseBtn.addEventListener("click", () => {
    paused = !paused;
    if (paused) {
      pausedAt = Date.now();
      pauseBtn.innerHTML = "&#9654;";
      pauseBtn.title = "Resume";
      bar.classList.add("paused");
      chrome.runtime.sendMessage({ type: "PAUSE_RECORDING" }).catch(() => {});
    } else {
      pausedTotal += Date.now() - pausedAt;
      pauseBtn.innerHTML = "&#10074;&#10074;";
      pauseBtn.title = "Pause";
      bar.classList.remove("paused");
      chrome.runtime.sendMessage({ type: "RESUME_RECORDING" }).catch(() => {});
    }
  });

  stopBtn.addEventListener("click", () => {
    cleanup();
    chrome.runtime.sendMessage({ type: "STOP_RECORDING" }).catch(() => {});
  });

  // Drag to reposition.
  let dragging = false, dx = 0, dy = 0;
  bar.addEventListener("mousedown", (e) => {
    if (e.target.tagName === "BUTTON") return;
    dragging = true;
    dx = e.clientX;
    dy = e.clientY;
    bar.classList.add("dragging");
    e.preventDefault();
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const rect = host.getBoundingClientRect();
    host.style.left = (rect.left + (e.clientX - dx)) + "px";
    host.style.top = (rect.top + (e.clientY - dy)) + "px";
    host.style.bottom = "auto";
    host.style.transform = "none";
    dx = e.clientX;
    dy = e.clientY;
  });
  window.addEventListener("mouseup", () => {
    dragging = false;
    bar.classList.remove("dragging");
  });

  // Background tells us when uploading is done or the recording errored.
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "RECORDING_DONE") cleanup();
  });
})();
