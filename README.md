# 🌲 Task Forest

*A cozy, local-first task manager where your to-dos grow like seedlings.*

Task Forest is a **privacy-first task manager** for macOS, Windows and Linux.
No accounts. No servers. No telemetry. Your tasks live in a SQLite database on
**your** machine — the app makes **zero network requests**.

![platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-blue) ![privacy](https://img.shields.io/badge/network%20requests-zero-green) ![license](https://img.shields.io/badge/license-source--available-orange)

## 🌿 Why Task Forest?

- **🔒 Private by architecture, not by promise.** There is no backend to breach, no account to de-anonymize, no analytics to opt out of. Data never leaves your device — verified, not claimed.
- **🧘 Calm by design.** A quiet forest theme, distraction-free list, and gentle language. Built to be kind to attention spans.
- **⚡ Efficient by default.** One form captures everything; the list is sorted by what's due next; done tasks quietly fall away.

## ✨ Features

- 📅 **Deadline-first list** — auto-grouped: 🔥 Overdue → 🌅 Today → 📅 This Week → 🗓️ Next Week → 🍂 Later → 🌊 Someday, with color-coded relative due badges ("Tomorrow", "3d overdue").
- 🔥 **Urgent flag** — pin a task to the front of its group.
- ✅ **One-tap checkboxes** — complete tasks and subtasks ("Roots") inline, right in the list.
- 🌳 **Fallen Logs** — completed tasks rest in a "last 7 days" section, then drift away (still searchable, still counted).
- 🏷️ **Tags** — quick-add with autocomplete, filter by tag.
- 🔍 **Full-text search** — titles, descriptions, subtasks, notes, tags and groves.
- 📊 **Growth Rings** — completions today / week / month / year / forever, a 14-day chart, and your most productive grove.
- 🔄 **Recurring tasks** — daily / weekly / monthly / yearly; completing one plants the next.
- 🌲 **Local file links** — attach paths and open them natively.
- 🖥️ **Desktop widget** — an always-on-top mini view of what's next.

## 📸 A look inside

| | |
|---|---|
| ![Growth Rings dashboard](docs/screenshots/growth-rings.png) | ![Plant a Seed form](docs/screenshots/plant-a-seed.png) |
| *Growth Rings — your productivity at a glance* | *Everything captured in one form* |

## ♿ Accessibility

Task Forest aims to be usable by everyone:

- ⌨️ **Full keyboard support** — every task, button and dialog is reachable and operable by keyboard; <kbd>Enter</kbd> opens a task, <kbd>Esc</kbd> closes any panel or dialog.
- 👁️ **Visible focus** — a gold focus ring shows exactly where you are; nothing relies on color alone for state.
- 📢 **Screen-reader labels** — all icon buttons are labelled, form fields are properly associated with their labels, dialogs use correct roles.
- 🌊 **Reduced motion** — animations respect your system's `prefers-reduced-motion` setting.

*Accessibility is an ongoing practice — if something blocks you, please open an issue.*

## 🔐 Privacy

- **Zero network requests at runtime** — fonts, icons and assets are bundled. (Verify it yourself with Little Snitch or Radio Silence; we like the scrutiny.)
- **Local SQLite database** at the OS-standard app-data location — `~/Library/Application Support/com.taskforest.app` on macOS, `%APPDATA%\com.taskforest.app` on Windows.
- **No accounts, no analytics, no crash reporting, no phoning home.**
- The only optional network feature is *outbound* Signal messaging if *you* choose to run a local signal-cli daemon (macOS/Linux).

## 🛠️ Build it yourself

Requirements: [Node.js 18+](https://nodejs.org) and [Rust](https://rustup.rs).

```bash
npm install
npm run tauri build      # macOS: .app + .dmg | Windows: .msi/.exe | Linux: .deb/.AppImage
```

For everyday hacking: `npm run tauri dev`.

### Download prebuilt binaries
Check the [Releases](../../releases) page — the GitHub Actions workflow in `.github/workflows/build.yml`
builds bundles for **macOS (Apple Silicon + Intel), Windows and Linux** on every `v*` tag.
Draft releases are created; review and publish with one click.

> **Upgrading from an older version?** The app automatically finds your old database and migrates every task, note and tag on first launch — nothing to do, nothing lost.

## 📄 License

**Task Forest Community License** — free for personal use. You may compile and run it for yourself, but redistributing, sharing, or selling the app or its code is not permitted. See [LICENSE](LICENSE) for the full terms. Commercial licensing available on request.
