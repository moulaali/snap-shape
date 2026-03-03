# SnapShape

Chrome Extension (Manifest V3) for fast sketching + lightweight diagramming in a canvas-based UI, with optional Gemini-powered “auto-correct” of rough drawings.

## Repository layout

- `extension/`
  - `manifest.json` — MV3 entry; permissions + service worker.
  - `background.js` — MV3 service worker:
    - opens `popout.html` on extension action click.
    - handles messages:
      - `SNAPSHAPE_GEMINI_AUTOCORRECT` (calls Gemini)
      - `SNAPSHAPE_DOWNLOAD_DATA_URL` (downloads exports)
  - `sidepanel.html` / `sidepanel.css` / `sidepanel.js` — primary UI + canvas engine.
  - `popout.html` — same UI in a dedicated popup window.
  - `contentScript.js` / `contentStyles.css` — minimal on-page overlay (separate from sidepanel UI).
  - `sidepanel/geometry.js` — geometry helpers used by selection/linking logic.

## Technical stack

- **Runtime**: Chrome Extension **Manifest V3**
- **Language**: vanilla **JavaScript (ES modules)** + HTML + CSS
- **UI**: single-page canvas app (no framework)
- **State**: in-memory model + persistence via `chrome.storage.local`
- **Export/Download**: `chrome.downloads.download()` via background service worker
- **AI integration (optional)**: Google **Gemini** Generative Language API (`generativelanguage.googleapis.com`)

## Key concepts / architecture

### UI surface(s)

- **Sidepanel UI**: `sidepanel.html` loads `sidepanel.js` as a module.
- **Popout UI**: `popout.html` provides the same tooling in a standalone popup window. The background service worker opens it when the user clicks the extension action.

### Canvas engine (sidepanel.js)

- **Core model**: `state` holds strokes, shapes, links, selection, viewport transform (scale/translate), and current editing/interaction modes.
- **Interaction modes** (high level):
  - drawing (pen/eraser)
  - panning/hand
  - selecting + resizing
  - shape insertion + linking
- **Viewport**: world/screen transforms + fit-to-window logic.

### Persistence

- Uses `chrome.storage.local` for:
  - project metadata (e.g., last filenames)
  - autosave-related data
  - Gemini API key (stored locally on the machine)

### Gemini “Auto-correct” flow

- UI captures a canvas snapshot as a PNG data URL.
- UI sends a message to the MV3 service worker: `SNAPSHAPE_GEMINI_AUTOCORRECT`.
- `background.js`:
  - reads `geminiApiKey` from `chrome.storage.local`
  - calls Gemini `generateContent`
  - returns either an inline image payload (preferred) or text
- UI renders the corrected image back into the canvas.

**Note**: API keys are not committed. The key is expected to be user-supplied and stored in `chrome.storage.local`.

## Permissions

From `extension/manifest.json`:

- `storage` — local persistence (projects, settings, Gemini key)
- `downloads` — exporting to disk
- `windows` — creating the popout window
- `host_permissions`: `https://generativelanguage.googleapis.com/*` — Gemini requests

## Local development

### Load the extension

1. Open Chrome: `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select the `extension/` directory

### Use

- Click the extension action to open `popout.html`.
- Use the toolbar to draw, add shapes, select/move, zoom/fit, and export.
- (Optional) add a Gemini API key in **Settings** to enable Auto-correct.

## Operational notes / guardrails

- This repo intentionally has **no build step** (no `package.json`). It is “drop-in” unpacked extension code.
- Do not commit secrets:
  - put any keys into the extension settings UI (stored in `chrome.storage.local`), not in source.

## Roadmap ideas

- Formal project file format + migrations
- Re-render strokes on resize (currently resizing clears the bitmap; model already tracks strokes)
- More shape types + connector routing
- Snapshot history and deterministic exports
