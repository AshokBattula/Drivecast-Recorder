// popup.js — thin UI layer; all real work lives in the service worker.
const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);
const setStatus = (t) => ($("status").textContent = t || "");

function showLink(link) {
  if (!link) return;
  $("linkBox").style.display = "block";
  $("link").value = link;
}

async function refresh() {
  const res = await send({ type: "GET_STATE" });
  const rec = !!res?.recording;
  const btn = $("recordBtn");
  btn.textContent = rec ? "■ Stop recording" : "● Record screen";
  btn.classList.toggle("recording", rec);
  if (res?.lastLink) showLink(res.lastLink);
}

$("recordBtn").addEventListener("click", async () => {
  try {
    const res = await send({ type: "GET_STATE" });
    if (res?.recording) {
      await send({ type: "STOP_RECORDING" });
      setStatus("Uploading to Drive…");
      refresh();
    } else {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const options = {
        microphone: $("mic").checked,
        systemAudio: $("sysaudio").checked,
        tabId: activeTab?.id || null,
      };
      setStatus("Initializing media selector...");
      const startRes = await send({ type: "START_RECORDING", options });
      if (startRes && !startRes.ok) {
        setStatus("Error: " + (startRes.error || "Failed to start."));
      } else {
        setStatus("Pick a screen to start recording.");
      }
    }
  } catch (e) {
    console.error("Popup action failed:", e);
    setStatus("Error: " + e.message);
  }
});

$("shotBtn").addEventListener("click", async () => {
  setStatus("Capturing…");
  const r = await send({ type: "TAKE_SCREENSHOT" });
  if (r?.ok) {
    showLink(r.link);
    setStatus("Screenshot saved & shared.");
  } else {
    setStatus("Error: " + (r?.error || "failed"));
  }
});

$("copyBtn").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("link").value);
  setStatus("Link copied to clipboard.");
});

refresh();
