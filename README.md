# DriveCast — Screen & Screenshot Recorder

A Jam-style Chrome extension that records your screen/tab or grabs a screenshot,
uploads it to **your own Google Drive**, sets the file to **"anyone with the link"**,
and hands you the share link.

## What it does

- 🎥 Records screen / window / tab (with optional mic + system audio) → uploads a `.webm`.
- 📸 Captures the visible tab → uploads a `.png`.
- ☁️ Stores everything in a **DriveCast Recordings** folder in your Drive (counts against your 5 TB Google One quota).
- 🔗 Automatically shares each file as "anyone with the link" and gives you the link.

## One-time setup (≈10 minutes)

You need a Google OAuth client so the extension can talk to your Drive.

### 1. Load the extension to get its ID
1. Go to `chrome://extensions`, turn on **Developer mode** (top right).
2. Click **Load unpacked** and select this folder.
3. Copy the extension's **ID** (the long string shown on its card).
   - Keep this folder where it is — moving it changes the ID.

### 2. Create the OAuth client in Google Cloud
1. Open https://console.cloud.google.com/ and create a project (or pick one).
2. **APIs & Services → Library →** enable **Google Drive API**.
3. **APIs & Services → OAuth consent screen:** choose **External**, fill the basics,
   add your own Google account under **Test users**.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID:**
   - Application type: **Chrome Extension** (or "Chrome App" on older consoles).
   - Item / Application ID: **paste the extension ID from step 1**.
5. Copy the generated **Client ID** (ends in `.apps.googleusercontent.com`).

### 3. Wire it up
1. Open `manifest.json` and replace
   `PASTE_YOUR_OAUTH_CLIENT_ID_HERE.apps.googleusercontent.com`
   with your real Client ID.
2. Back on `chrome://extensions`, click the **reload** icon on the extension.

That's it. Click the toolbar icon and hit **Record** — the first time, Google will
ask you to authorize Drive access.

## Notes & limits

- Scope used is `drive.file` (least-privilege: the app only sees files it creates).
- Recordings are `.webm` (VP9/Opus). Re-encode to `.mp4` later if you need it.
- The popup can close while recording — the service worker keeps going. When you
  stop (popup button or Chrome's "Stop sharing" bar), it uploads and opens the link.
- Large videos use a resumable upload, so multi-GB recordings are fine.

## To publish later
Add a `"key"` to the manifest to lock the extension ID, then submit to the Chrome
Web Store and move the OAuth consent screen from "Testing" to "Production".
