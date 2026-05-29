// offscreen.js — runs MediaRecorder in a hidden document.
// The service worker can't use MediaRecorder, so the heavy lifting happens here.
let recorder = null;
let chunks = [];

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.target !== "offscreen") return;
  if (msg.type === "START") start(msg);
  else if (msg.type === "STOP") stop();
  else if (msg.type === "PAUSE") {
    if (recorder && recorder.state === "recording") recorder.pause();
  } else if (msg.type === "RESUME") {
    if (recorder && recorder.state === "paused") recorder.resume();
  }
});

async function start({ options }) {
  chunks = [];

  // Show the native screen/window/tab picker. The offscreen page was created
  // with reason DISPLAY_MEDIA, which authorizes this in MV3.
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: !!options.systemAudio,
    });
  } catch (e) {
    // User cancelled the picker, or permission denied.
    chrome.runtime
      .sendMessage({ target: "background", type: "OFFSCREEN_RESULT", error: "Capture cancelled." })
      .catch(() => {});
    window.close();
    return;
  }

  // Optionally layer in the microphone.
  if (options.microphone) {
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      mic.getAudioTracks().forEach((t) => stream.addTrack(t));
    } catch (e) {
      console.warn("Microphone unavailable:", e);
    }
  }

  try {
    const mimeType = pickMime();
    recorder = new MediaRecorder(stream, { mimeType });
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size) chunks.push(e.data);
    };
    recorder.onstop = () => finalize(stream, mimeType);
    recorder.start(1000); // flush a chunk every second
  } catch (e) {
    console.error("Failed to initialize MediaRecorder:", e);
    chrome.runtime
      .sendMessage({ target: "background", type: "OFFSCREEN_RESULT", error: "MediaRecorder initialization failed: " + e.message })
      .catch(() => {});
    stream.getTracks().forEach((t) => t.stop());
    window.close();
    return;
  }

  // Tell the background the picker was accepted so it can inject the widget.
  chrome.runtime
    .sendMessage({ target: "background", type: "RECORDING_STARTED" })
    .catch(() => {});

  // If the user clicks Chrome's "Stop sharing" bar, stop too.
  const v = stream.getVideoTracks()[0];
  if (v) v.addEventListener("ended", stop);
}

function stop() {
  if (recorder && recorder.state !== "inactive") recorder.stop();
}

async function finalize(stream, mimeType) {
  stream.getTracks().forEach((t) => t.stop());
  const blob = new Blob(chunks, { type: mimeType });
  chunks = [];
  try {
    // Save to IndexedDB so the preview page can access it instantly
    await saveLatestRecording(blob);

    const name = "recording-" + stamp() + ".webm";
    // We immediately notify background that it's complete.
    chrome.runtime
      .sendMessage({ target: "background", type: "OFFSCREEN_RESULT", name })
      .catch(() => {});
  } catch (e) {
    console.error("Recording finalization failed:", e);
    chrome.runtime
      .sendMessage({
        target: "background",
        type: "OFFSCREEN_RESULT",
        error: e.message || "Failed to save recording locally.",
        name: "recording-" + stamp() + ".webm",
      })
      .catch(() => {});
  } finally {
    window.close(); // free the recorder; SW recreates it next time
  }
}

// ---------- Local IndexedDB storage ----------
const DB_NAME = "DriveCastDB";
const STORE_NAME = "recordings";

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = (e) => resolve(e.target.result);
    request.onerror = (e) => reject(e.target.error);
  });
}

async function saveLatestRecording(blob) {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const request = store.put(blob, "latest");
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    console.error("Failed to save to IndexedDB:", e);
  }
}

function pickMime() {
  const list = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  return list.find((m) => MediaRecorder.isTypeSupported(m)) || "video/webm";
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

