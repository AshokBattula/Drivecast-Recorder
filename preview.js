// preview.js — Binds the premium preview page and streams from IndexedDB.

const DB_NAME = "DriveCastDB";
const STORE_NAME = "recordings";

// Open IndexedDB to load the video blob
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
    request.onerror = (e) => reject(request.error);
  });
}

// Retrieve the latest recording blob
async function getLatestRecording() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const request = store.get("latest");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Parse URL Parameters
function parseParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    link: params.get("link") || "",
    name: params.get("name") || "DriveCast-Recording.webm",
    error: params.get("error") === "true",
    errorMsg: params.get("errorMsg") || "Google Drive upload failed.",
  };
}

// Format the date/time beautifully
function formatStamp(filename) {
  // Simple extractor if it is matching the stamp format
  const match = filename.match(/recording-(.+)\.webm/);
  if (match && match[1]) {
    const rawStamp = match[1].replace(/-/g, ":");
    try {
      const date = new Date(rawStamp);
      if (!isNaN(date.getTime())) {
        return date.toLocaleString();
      }
    } catch (_) {}
  }
  return new Date().toLocaleString();
}

document.addEventListener("DOMContentLoaded", async () => {
  const params = parseParams();
  
  const videoPlayer = document.getElementById("videoPlayer");
  const loader = document.getElementById("loader");
  const statusCard = document.getElementById("statusCard");
  const statusTitle = document.getElementById("statusTitle");
  const statusDesc = document.getElementById("statusDesc");
  const statusIcon = document.getElementById("statusIcon");
  const shareBox = document.getElementById("shareBox");
  const shareLinkInput = document.getElementById("shareLink");
  const copyBtn = document.getElementById("copyBtn");
  const driveBtn = document.getElementById("driveBtn");
  const downloadBtn = document.getElementById("downloadBtn");
  
  const metaName = document.getElementById("metaName");
  const metaSaved = document.getElementById("metaSaved");

  // 1. Populate metadata
  metaName.textContent = params.name;
  metaName.title = params.name;

  // 2. Fetch and bind local video from IndexedDB for instant preview
  try {
    const blob = await getLatestRecording();
    if (blob) {
      const blobUrl = URL.createObjectURL(blob);
      videoPlayer.src = blobUrl;
      
      // Hook up local download button
      downloadBtn.addEventListener("click", () => {
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = params.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      });
    } else {
      throw new Error("No local recording found in database.");
    }
  } catch (e) {
    console.error("Local preview error:", e);
    loader.innerHTML = `<p style="color: hsl(28, 85%, 50%); font-weight:600;">⚠️ Preview failed: ${e.message}</p>`;
    downloadBtn.disabled = true;
  }

  // Hide the loader once video metadata starts loading
  videoPlayer.onloadedmetadata = () => {
    loader.classList.add("hide");
  };

  // 3. Configure the status state depending on Drive upload status
  const uploadCard = document.getElementById("uploadCard");
  const uploadBtn = document.getElementById("uploadBtn");
  const uploadSpinner = document.getElementById("uploadSpinner");
  const uploadError = document.getElementById("uploadError");

  function setUploadedState(link) {
    statusCard.className = "status-card success";
    statusTitle.textContent = "Saved to Google Drive";
    statusDesc.textContent = "Anyone with the link can now view your recording on your Google Drive.";
    statusIcon.className = "status-indicator icon-success";
    
    shareLinkInput.value = link;
    driveBtn.href = link;
    metaSaved.textContent = "Google Drive + Offline Storage";
    
    // Animate and reveal drive controls
    shareBox.style.display = "flex";
    shareBox.classList.add("reveal-anim");
    driveBtn.style.display = "inline-flex";
    driveBtn.classList.add("reveal-anim");

    // Copy to clipboard automatically on initial upload success
    copyToClipboard(link);
  }

  function copyToClipboard(text) {
    navigator.clipboard.writeText(text).then(() => {
      // Show success animation state
      const normalText = copyBtn.querySelector(".btn-text");
      const successText = copyBtn.querySelector(".btn-success-text");
      
      normalText.style.display = "none";
      successText.style.display = "inline";
      copyBtn.style.backgroundColor = "var(--success)";
      copyBtn.style.borderColor = "var(--success)";
      
      setTimeout(() => {
        normalText.style.display = "inline";
        successText.style.display = "none";
        copyBtn.style.backgroundColor = "";
        copyBtn.style.borderColor = "";
      }, 2000);
    }).catch(err => console.error("Failed to copy link:", err));
  }

  // Bind manual copy button
  copyBtn.addEventListener("click", () => {
    const linkVal = shareLinkInput.value || params.link;
    if (linkVal) copyToClipboard(linkVal);
  });

  if (params.error) {
    // Show local backup error state (if offscreen recording finalization failed entirely)
    statusCard.className = "status-card error";
    statusTitle.textContent = "Saved locally (Offline)";
    statusDesc.textContent = `Google Drive upload was bypassed or failed: "${params.errorMsg}". Your file is safely stored on this computer.`;
    statusIcon.className = "status-indicator icon-error";
    
    shareBox.style.display = "none";
    driveBtn.style.display = "none";
    metaSaved.textContent = "Offline Storage (Local Only)";
  } else if (!params.link) {
    // Local-first draft state! Show "Create Share Link" button.
    statusCard.className = "status-card draft";
    statusTitle.textContent = "Local Draft";
    statusDesc.textContent = "This video is currently stored on your computer. Click 'Create Share Link' to upload and share it.";
    statusIcon.className = "status-indicator icon-draft";
    
    shareBox.style.display = "none";
    driveBtn.style.display = "none";
    uploadCard.style.display = "flex";
    metaSaved.textContent = "Offline Storage (Local Draft)";

    // Hook up dynamic upload click
    uploadBtn.addEventListener("click", async () => {
      // Set loading state
      uploadBtn.disabled = true;
      uploadSpinner.style.display = "inline-block";
      uploadBtn.querySelector(".upload-btn-text").textContent = "Uploading to Drive...";
      uploadError.style.display = "none";

      try {
        // Send message to background to upload
        const response = await chrome.runtime.sendMessage({ type: "UPLOAD_RECORDING" });
        if (response && response.ok) {
          // Success! Hide upload card and transition into shareable state
          uploadCard.style.display = "none";
          setUploadedState(response.link);
        } else {
          throw new Error(response?.error || "Google Drive upload failed.");
        }
      } catch (err) {
        console.error("Upload click failed:", err);
        uploadError.textContent = `Error: ${err.message || "Failed to upload."}`;
        uploadError.style.display = "block";
        
        // Reset button state
        uploadBtn.disabled = false;
        uploadSpinner.style.display = "none";
        uploadBtn.querySelector(".upload-btn-text").textContent = "Create Share Link";
      }
    });
  } else {
    // Direct uploaded state (e.g. if loaded via history or direct upload link)
    setUploadedState(params.link);
  }
});

