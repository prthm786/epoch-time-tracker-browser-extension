# Epoch

Epoch is a browser extension that tracks how much time you spend on each website. It works in Chrome, Edge, Brave, and desktop Firefox. All data stays in your browser. There is no account, backend, or analytics.

## What it does

Epoch logs time for the active tab in the focused browser window. It ignores internal browser pages (such as `chrome://`, `about:`, and `file://`) and pauses automatically when you switch to another app or leave your computer idle.

From the toolbar popup you can check the live timer for the current site, switch between Today, Yesterday, and 7 Days, and pause tracking. The popup can be resized by dragging its bottom-left corner (double-click the corner to reset the size). Right-clicking a site row or clicking its menu button lets you jump to the open tab, change its category, set a daily limit, or exclude it.

The report page shows a 7-day bar chart, a focus score based on productive versus leisure categories, and a searchable breakdown table. Under Preferences you can change the idle timeout, switch the toolbar badge display, choose a theme (System, Light, or Dark) and accent color, create custom categories, roll up subdomains, split out specific URL paths like `youtube.com/shorts`, and export your logs as CSV or JSON.

When a site reaches its daily limit, Epoch sends a notification and shows a small banner inside the tab with options to snooze for 5 minutes or dismiss it for the rest of the day.

## Keyboard shortcuts

You can change these in `chrome://extensions/shortcuts` (Chromium) or under Manage Extension Shortcuts in `about:addons` (Firefox).

| Shortcut | Action |
| --- | --- |
| `Alt+Shift+T` | Open the Epoch popup |
| `Alt+Shift+P` | Pause or resume tracking |

## Installing locally

Build the browser packages first (requires Python 3, no extra packages):

```bash
python3 build.py
```

This creates `dist/chrome/` and `dist/firefox/`, along with zip archives for each.

In Chrome, Edge, or Brave, open `chrome://extensions`, turn on Developer mode, click Load unpacked, and select `dist/chrome/` (or the repository root directly).

In desktop Firefox, open `about:debugging#/runtime/this-firefox`, click Load Temporary Add-on, and select `dist/firefox/manifest.json`. Temporary add-ons are removed when Firefox restarts.

## Privacy and permissions

Epoch does not send browsing data anywhere. Daily totals are saved in `chrome.storage.local`, the current session lives in `chrome.storage.session`, and your preferences live in `chrome.storage.sync`.

The extension requests these permissions:

| Permission | Why it is needed |
| --- | --- |
| `tabs` | Reads the active tab URL (hostname or matching path) to log time and jump to open tabs |
| `storage` | Saves daily totals, active session state, and preferences |
| `alarms` | Saves elapsed time every minute during long sessions |
| `idle` | Pauses tracking when your system goes idle or locks |
| `notifications` | Alerts you when a daily site limit is reached or tracking is toggled by shortcut |
| `scripting` | Injects the limit banner into a tab only when that site hits its daily limit |

Site host permissions (`http://*/*` and `https://*/*`) are used solely for that limit banner. Nothing is injected into pages during normal browsing.

## Project structure

Extension for both browsers are built from the same source files. `manifest.json` is the base Chrome Manifest V3 manifest, and `manifest.firefox.json` holds the Firefox overrides merged by `build.py`.

```text
background/service-worker.js   Tracking loop, focus/idle checks, alarms, shortcuts, limit banner
popup/                         Toolbar popup UI and quick actions
dashboard/                     Full report, 7-day chart, preferences, CSV/JSON export
shared/constants.js            Storage keys, defaults, URL/path matching, exclusions
shared/storage.js              Helpers for session, local, and sync storage
shared/categories.js           Built-in and custom categories, focus score math
shared/format.js               Duration, clock, badge, and date formatting
shared/theme.js                System/light/dark theme and accent helpers
icons/                         Extension icons (16, 48, 128 px)
build.py                       Builds dist/chrome, dist/firefox, and zip files
```

### Notes for maintainers

The background script keeps no mutable state in global variables because Manifest V3 service workers can stop after roughly 30 seconds of inactivity. Every event listener is registered synchronously at the top level, and session state is read from and written to `chrome.storage`.

When changing user-facing features or manifest permissions, run `python3 build.py` to regenerate both browser outputs. Do not edit files inside `dist/`.

To test the exported CSV in Excel or LibreOffice Calc, widen column A if dates display as `###`. The file stores standard `YYYY-MM-DD` strings.

## Known limitations

Firefox for Android is not supported yet. It lacks the `chrome.windows` and `chrome.idle` APIs that desktop tracking depends on.

Browser popups cannot exceed 800x600 pixels, so the resize handle clamps within that range.

## License

Apache License 2.0. See [LICENSE](LICENSE).
