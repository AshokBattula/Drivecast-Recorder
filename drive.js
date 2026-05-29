// drive.js — shared Google Drive REST helpers.
// Loaded by the service worker (importScripts) and the offscreen page (<script>).
// Everything is attached to globalThis.Drive so both contexts can reuse it.
(function () {
  const RESUMABLE_URL =
    "https://www.googleapis.com/upload/drive/v3/files" +
    "?uploadType=resumable&fields=id,name,webViewLink,webContentLink";
  const FILES_URL = "https://www.googleapis.com/drive/v3/files";

  // Start a resumable upload session and return the session URL.
  async function startSession(token, metadata) {
    const res = await fetch(RESUMABLE_URL, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify(metadata),
    });
    if (!res.ok) {
      throw new Error("Drive session failed (" + res.status + "): " + (await res.text()));
    }
    const url = res.headers.get("Location");
    if (!url) throw new Error("Drive did not return an upload session URL.");
    return url;
  }

  // PUT the actual bytes. Returns the created file resource.
  async function putBytes(sessionUrl, blob) {
    const res = await fetch(sessionUrl, {
      method: "PUT",
      headers: { "Content-Type": blob.type || "application/octet-stream" },
      body: blob,
    });
    if (!res.ok) {
      throw new Error("Upload failed (" + res.status + "): " + (await res.text()));
    }
    return res.json(); // { id, name, webViewLink, webContentLink }
  }

  // Make the file readable by anyone who has the link.
  async function shareAnyone(token, fileId) {
    const res = await fetch(FILES_URL + "/" + fileId + "/permissions", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ role: "reader", type: "anyone" }),
    });
    if (!res.ok) {
      throw new Error("Sharing failed (" + res.status + "): " + (await res.text()));
    }
    return res.json();
  }

  // Create (or reuse) a folder to keep recordings tidy.
  async function createFolder(token, name) {
    const res = await fetch(FILES_URL + "?fields=id", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: name,
        mimeType: "application/vnd.google-apps.folder",
      }),
    });
    if (!res.ok) throw new Error("Folder create failed (" + res.status + "): " + (await res.text()));
    return (await res.json()).id;
  }

  // Upload a blob, drop it in the given folder, share it, return the link.
  async function uploadAndShare(token, blob, name, folderId) {
    const metadata = { name: name, mimeType: blob.type };
    if (folderId) metadata.parents = [folderId];
    const sessionUrl = await startSession(token, metadata);
    const file = await putBytes(sessionUrl, blob);
    await shareAnyone(token, file.id);
    return { fileId: file.id, link: file.webViewLink, name: file.name };
  }

  globalThis.Drive = { uploadAndShare, shareAnyone, createFolder };
})();
