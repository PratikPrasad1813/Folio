// Fails the release check if the Folio Desktop settings are wrong in a way the website's own tests cannot see.
//
// 1. dragDropEnabled must be false. Tauri's own file-drop handler otherwise swallows every browser
//    drag-and-drop event on Windows, so the Kanban board, the Ideas board and the task calendar
//    cannot move a card. It works in a normal browser, so only the installed app shows the bug.
// 2. The app version must be the same in every place it is written down, because the installer
//    names on the Download page are built from it.
import { readFileSync } from "node:fs";

const problems = [];
const read = (path) => readFileSync(path, "utf8");

const tauri = JSON.parse(read("src-tauri/tauri.conf.json"));
const windows = Array.isArray(tauri.app?.windows) ? tauri.app.windows : [];
if (windows.length === 0) problems.push("src-tauri/tauri.conf.json has no window.");
for (const win of windows) {
  if (win.dragDropEnabled !== false) {
    problems.push(
      `Window "${win.title ?? "main"}" must set "dragDropEnabled": false in src-tauri/tauri.conf.json, otherwise the Kanban board, Ideas board and task calendar cannot be dragged in the Windows app.`,
    );
  }
}

const versions = new Map();
versions.set("package.json", JSON.parse(read("package.json")).version);
versions.set("src-tauri/tauri.conf.json", tauri.version);
const cargo = read("src-tauri/Cargo.toml").match(/^version\s*=\s*"([^"]+)"/m);
versions.set("src-tauri/Cargo.toml", cargo ? cargo[1] : undefined);
const downloads = read("src/lib/desktop-downloads.ts").match(/DESKTOP_APP_VERSION\s*=\s*"([^"]+)"/);
versions.set("src/lib/desktop-downloads.ts", downloads ? downloads[1] : undefined);

if (new Set(versions.values()).size !== 1 || [...versions.values()].some((value) => !value)) {
  problems.push(
    `The app version is not the same everywhere: ${[...versions].map(([file, value]) => `${file} = ${value ?? "missing"}`).join(", ")}.`,
  );
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log(`Desktop settings are fine: drag and drop is enabled for the web view and every version reads ${[...versions.values()][0]}.`);
