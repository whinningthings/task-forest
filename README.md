# 🌲 Task Forest

*A quiet, cozy forest for your thoughts and tasks.*

Task Forest is a **local-first, privacy-respecting task manager** for Mac, Windows and Linux.
Your data lives in a SQLite database on **your** machine — nothing is sent to any server, ever.

![platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-blue) ![privacy](https://img.shields.io/badge/data-stays%20on%20your%20machine-green)

## ✨ Features

- 🌱 **Frictionless capture** — one form for everything: title, description, status, grove (category), recurrence, deadline, urgency, tags, subtasks ("Roots") and a first note.
- 📅 **Deadline-first list** — tasks are grouped automatically: 🔥 Overdue → 🌅 Today → 📅 This Week → 🗓️ Next Week → 🍂 Later → 🌊 Someday, with color-coded relative due badges ("Tomorrow", "3d overdue").
- 🔥 **Urgent flag** — pin a task to the front of its group with a glowing flame.
- ✅ **One-tap checkboxes** — complete tasks and subtasks inline; no dropdown archaeology.
- 🌳 **Fallen Logs** — completed tasks slide into a quiet "last 7 days" section, then drift away (still searchable, still counted).
- 🏷️ **Tags** — quick-add with autocomplete, filter the forest by tag.
- 🔍 **Full-text search** — across titles, descriptions, subtasks, notes, tags and groves.
- 📊 **Growth Rings** — a productivity dashboard: completions today / week / month / year / forever, a 14-day bar chart, and your most productive grove.
- 🔄 **Recurring tasks** — daily / weekly / monthly / yearly; completing one plants the next automatically.
- 🌲 **Local file links** — attach paths to files or folders and open them natively.
- 🖥️ **Desktop widget** — an always-on-top mini view of what's next.

## 🔐 Security & Privacy

- **No network calls.** No telemetry, no accounts, no cloud. The only optional network feature is *outbound* Signal messaging if *you* choose to run a local signal-cli daemon.
- **Local SQLite database** at the OS-standard app-data location (`~/Library/Application Support/com.taskforest.app` on macOS, `%APPDATA%\com.taskforest.app` on Windows).
- **Nothing personal in the repo.** No keys, tokens, or identifiers are needed to build or run Task Forest.

## 🛠️ Build it yourself

Requirements: [Node.js 18+](https://nodejs.org) and [Rust](https://rustup.rs).

```bash
npm install
npm run tauri build      # macOS: .app + .dmg | Windows: .msi/.exe | Linux: .deb/.AppImage
```

For everyday hacking: `npm run tauri dev`.

### Download prebuilt binaries
Check the [Releases](../../releases) page — the GitHub Actions workflow in `.github/workflows/build.yml`
builds signed-off, reproducible bundles for **macOS (Apple Silicon + Intel), Windows and Linux** on every `v*` tag.
Draft releases are created; review and publish them with one click.

## 📲 Optional: Signal integration (macOS/Linux)

Task Forest can listen to a local [signal-cli](https://github.com/AsamK/signal-cli) JSON-RPC socket
(`/tmp/signal-cli.sock`) so you can text `/add Buy milk` to yourself and have it appear as a task.
This is entirely optional — the app runs perfectly without it, and on Windows the feature is
simply unavailable (Unix sockets).

## 🪟 Windows notes

Fully supported: SQLite storage, all task features, widget, and theming.
`open_path` uses `explorer`, and the Signal listener is compiled out via `#[cfg(unix)]`.

> **Upgrading from an older version?** The app automatically finds your old database and migrates every task, note and tag on first launch — nothing to do, nothing lost.

## 📄 License

**Task Forest Community License** — free for personal use. You may compile and run it for yourself, but redistributing, sharing, or selling the app or its code is not permitted. See [LICENSE](LICENSE) for the full terms. Commercial licensing available on request.
