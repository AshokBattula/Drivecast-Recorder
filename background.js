// background.js — the coordinator (Manifest V3 service worker).
importScripts("drive.js");

const FOLDER_NAME = "DriveCast Recordings";

// Reset stale recording state on service worker startup/reload to prevent getting stuck in "Stop recording" mode
chrome.storage.local.set({ recording: false, widgetTabId: null });

// ---------- Auth ----------
function getToken(interactive) {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, (token) => {
      if (chrome.runtime.lastError || !token) {
        reject(new Error(chrome.runtime.lastError?.message || "Could not sign in to Google."));
      } else {
        resolve(token);
      }
    });
  });
}

// If a Drive call returns 401/403, the cached token is likely stale (e.g.
// taken before the Drive API was enabled or before a scope change). Drop it
// and retry once with a fresh interactive consent.
async function withFreshTokenOnAuthError(fn) {
  try {
    return await fn();
  } catch (e) {
    const m = String(e.message || "");
    if (!/\b(401|403)\b/.test(m)) throw e;
    const stale = await getToken(false).catch(() => null);
    if (stale) {
      await new Promise((r) => chrome.identity.removeCachedAuthToken({ token: stale }, r));
    }
    await chrome.storage.local.remove("driveFolderId");
    return await fn();
  }
}

// ---------- Drive folder (created once, then reused) ----------
async function getFolderId(token) {
  const { driveFolderId } = await chrome.storage.local.get("driveFolderId");
  if (driveFolderId) return driveFolderId;
  const id = await Drive.createFolder(token, FOLDER_NAME);
  await chrome.storage.local.set({ driveFolderId: id });
  return id;
}

// ---------- Offscreen document (does the actual recording) ----------
async function ensureOffscreen() {
  const exists = await chrome.offscreen.hasDocument();
  if (exists) return;
  try {
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["USER_MEDIA", "DISPLAY_MEDIA", "BLOBS"],
      justification: "Record screen/tab media with MediaRecorder and upload it.",
    });
  } catch (e) {
    if (!String(e).includes("Only a single offscreen")) throw e;
  }
}

async function startRecording(options) {
  await ensureOffscreen();

  // Save the target tab ID passed directly from the popup context
  const tabId = options?.tabId ?? null;
  await chrome.storage.local.set({ widgetTabId: tabId, lastLink: null });

  chrome.runtime
    .sendMessage({
      target: "offscreen",
      type: "START",
      options: options || {},
    })
    .catch(() => {});
}

async function injectWidget() {
  const { recording, widgetTabId } = await chrome.storage.local.get(["recording", "widgetTabId"]);
  if (!recording) return;

  if (typeof widgetTabId === "number") {
    injectWidgetIntoTab(widgetTabId);
  }

  const tabs = await chrome.tabs.query({ active: true });
  for (const tab of tabs) {
    if (tab.id && tab.id !== widgetTabId) {
      injectWidgetIntoTab(tab.id);
    }
  }
}


function stopRecording() {
  chrome.runtime.sendMessage({ target: "offscreen", type: "STOP" }).catch(() => {});
}

function sendToOffscreen(type) {
  chrome.runtime.sendMessage({ target: "offscreen", type }).catch(() => {});
}

async function dismissWidget() {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id) {
      chrome.tabs.sendMessage(tab.id, { type: "RECORDING_DONE" }).catch(() => {});
    }
  }
  await chrome.storage.local.remove("widgetTabId");
}

// ---------- Screenshot ----------
async function takeScreenshot() {
  const dataUrl = await chrome.tabs.captureVisibleTab({ format: "png" });
  const blob = await (await fetch(dataUrl)).blob();
  const name = "screenshot-" + stamp() + ".png";
  const link = await withFreshTokenOnAuthError(async () => {
    const token = await getToken(true);
    const folderId = await getFolderId(token);
    const r = await Drive.uploadAndShare(token, blob, name, folderId);
    return r.link;
  });
  await saveAndNotify(link, name);
  return link;
}

// ---------- Shared result handling ----------
async function saveAndNotify(link, name) {
  await chrome.storage.local.set({ lastLink: link, recording: false });
  await dismissWidget();
  
  if (name && name.endsWith(".webm")) {
    notify("Recording uploaded!", "Opening your DriveCast preview.");
    const previewUrl = chrome.runtime.getURL("preview.html") + 
      "?link=" + encodeURIComponent(link || "") + 
      "&name=" + encodeURIComponent(name);
    chrome.tabs.create({ url: previewUrl, active: true });
  } else {
    notify("Screenshot saved to Drive", name);
    if (link) chrome.tabs.create({ url: link, active: true });
  }
}

function notify(title, message) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title,
    message: message || "",
  });
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

// ---------- Message routing ----------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target === "offscreen") return false; // not for us

  (async () => {
    try {
      if (msg.type === "START_RECORDING") {
        await startRecording(msg.options);
        sendResponse({ ok: true });
      } else if (msg.type === "STOP_RECORDING") {
        stopRecording();
        sendResponse({ ok: true });
      } else if (msg.type === "PAUSE_RECORDING") {
        sendToOffscreen("PAUSE");
        sendResponse({ ok: true });
      } else if (msg.type === "RESUME_RECORDING") {
        sendToOffscreen("RESUME");
        sendResponse({ ok: true });
      } else if (msg.type === "RECORDING_STARTED") {
        await chrome.storage.local.set({ recording: true });
        injectWidget(); // run concurrently
        sendResponse({ ok: true });
      } else if (msg.type === "TAKE_SCREENSHOT") {
        const link = await takeScreenshot();
        sendResponse({ ok: true, link });
      } else if (msg.type === "GET_STATE") {
        const state = await chrome.storage.local.get(["recording", "lastLink"]);
        sendResponse({ ok: true, ...state });
      } else if (msg.type === "OFFSCREEN_RESULT") {
        await chrome.storage.local.set({ recording: false });
        await dismissWidget();
        if (msg.error) {
          notify("Recording failed", msg.error);
        } else {
          notify("Recording saved!", "Open DriveCast to view your recording.");
          const previewUrl = chrome.runtime.getURL("preview.html") + 
            "?name=" + encodeURIComponent(msg.name || "recording.webm");
          chrome.tabs.create({ url: previewUrl, active: true });
        }
        sendResponse({ ok: true });
      } else if (msg.type === "UPLOAD_RECORDING") {
        const result = await uploadRecording();
        sendResponse({ ok: true, ...result });
      }
    } catch (e) {
      console.error(e);
      await chrome.storage.local.set({ recording: false });
      sendResponse({ ok: false, error: e.message });
    }
  })();

  return true; // keep channel open for async sendResponse
});

// ---------- Active Dynamic Widget Injection ----------
async function injectWidgetIntoTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab || !tab.url) return;
    
    const isSupportedScheme = tab.url.startsWith("http") || tab.url.startsWith("file");
    if (!isSupportedScheme) return;

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["recorder-ui.js"],
    });
  } catch (e) {
    console.warn(`Recorder UI not injected into tab ${tabId}:`, e.message);
  }
}

chrome.tabs.onActivated.addListener(async (activeInfo) => {
  const { recording } = await chrome.storage.local.get("recording");
  if (recording) {
    await injectWidgetIntoTab(activeInfo.tabId);
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const { recording } = await chrome.storage.local.get("recording");
  if (recording && changeInfo.status === "complete") {
    await injectWidgetIntoTab(tabId);
  }
});

// ---------- Deferred Upload Flow ----------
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

async function getLatestRecordingFromDB() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const request = store.get("latest");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function uploadRecording() {
  const { token, folderId } = await withFreshTokenOnAuthError(async () => {
    const t = await getToken(true);
    const f = await getFolderId(t);
    return { token: t, folderId: f };
  });

  const blob = await getLatestRecordingFromDB();
  if (!blob) throw new Error("No local recording found to upload.");

  const name = "recording-" + stamp() + ".webm";
  const r = await Drive.uploadAndShare(token, blob, name, folderId);
  return { link: r.link, name: r.name };
}

