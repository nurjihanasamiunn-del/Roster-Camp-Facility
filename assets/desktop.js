import { loadCore } from "./wasm.js";
import { openStorage, readFiles, storageEvents, writeFiles } from "./storage.js";

const element = (id) => document.getElementById(id);
const appLabels = { files: "Pengelola File", editor: "Editor Teks", calculator: "Kalkulator" };
const appWindows = new Map([...document.querySelectorAll("[data-app]")].map((node) => [node.dataset.app, node]));
const launchers = [...document.querySelectorAll("[data-open]")];
const tasks = new Map();
const encoder = new TextEncoder();
const editorText = element("editor-text");
const calculatorInput = element("calculator-input");
const nameDialog = element("name-dialog");
const nameInput = element("entry-name");
const nameConfirm = element("confirm-name");
const nameCancel = element("cancel-name");

let core;
let database;
let channel;
let windows;
let files;
let currentFolder = 0;
let selectedId = null;
let editor = null;
let nameAction = null;
let noticeTimer;
let saving = false;
let changingFiles = false;
let refreshQueued = false;
let calculated = false;

function notify(message, isError = false) {
  const notice = element("notice");
  notice.textContent = message;
  notice.dataset.error = isError;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.textContent = ""; }, isError ? 8500 : 3800);
}

function showError(error) {
  notify(error instanceof Error ? error.message : "Tindakan gagal. Coba lagi.", true);
}

function windowAction(type, app) {
  windows = core({ action: "window", command: { type, app } });
  renderWindows();
}

function revealWindow(app) {
  if (matchMedia("(max-width: 1120px)").matches) {
    appWindows.get(app).scrollIntoView({ block: "nearest" });
  }
}

function renderWindows() {
  const visible = [];
  for (const [app, state] of windows.windows) {
    const node = appWindows.get(app);
    const focused = app === windows.focused;
    const maximized = app === windows.maximized;
    node.hidden = state !== "visible" || Boolean(windows.maximized && !maximized);
    node.dataset.focused = focused;
    if (!node.hidden) visible.push(app);
    const maximize = node.querySelector('[data-window="maximize"]');
    maximize.textContent = maximized ? "▣" : "□";
    maximize.title = maximized ? "Pulihkan ukuran" : "Perbesar";
    maximize.setAttribute("aria-label", maximize.title + " " + appLabels[app]);
    const task = tasks.get(app);
    task.hidden = state === "closed";
    task.dataset.focused = focused;
    task.setAttribute("aria-pressed", focused);
  }
  for (const launcher of launchers) {
    const state = windows.windows.find(([app]) => app === launcher.dataset.open)[1];
    launcher.dataset.running = state !== "closed";
    launcher.dataset.focused = launcher.dataset.open === windows.focused;
  }
  element("windows").dataset.layout = visible.join("-");
  element("windows").dataset.maximized = Boolean(windows.maximized);
  const message = element("desktop-message");
  message.hidden = visible.length > 0;
  message.textContent = "Pilih aplikasi dari peluncur untuk membuka jendela.";
  element("tile-windows").disabled = windows.windows.every(([, state]) => state === "closed");
}

function entry(id) {
  return files.entries.find((item) => item.id === id);
}

function showFolder(id) {
  currentFolder = id;
  selectedId = null;
  renderFiles();
}

function renderPath() {
  const path = [{ id: 0, name: "Berkas saya" }];
  const parents = [];
  let parent = entry(currentFolder);
  while (parent) {
    parents.unshift(parent);
    parent = entry(parent.parent);
  }
  path.push(...parents);
  const pathNodes = [];
  for (const node of path) {
    if (pathNodes.length) {
      const divider = document.createElement("span");
      divider.className = "path-divider";
      divider.textContent = "›";
      divider.setAttribute("aria-hidden", "true");
      pathNodes.push(divider);
    }
    const active = node.id === currentFolder;
    const label = document.createElement(active ? "span" : "button");
    label.className = "path-node";
    label.textContent = node.name;
    if (active) label.setAttribute("aria-current", "location");
    else {
      label.type = "button";
      label.addEventListener("click", () => showFolder(node.id));
    }
    pathNodes.push(label);
  }
  element("file-path").replaceChildren(...pathNodes);
  element("parent-folder").disabled = currentFolder === 0;
}

function sizeLabel(text) {
  const byteCount = encoder.encode(text).length;
  if (byteCount < 1024) return byteCount + " B";
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(byteCount / 1024) + " KiB";
}

function renderFiles() {
  if (currentFolder && !entry(currentFolder)) currentFolder = 0;
  const items = files.entries.filter((item) => item.parent === currentFolder);
  items.sort((left, right) => left.kind === right.kind
    ? left.name.localeCompare(right.name, "id", { numeric: true })
    : left.kind === "folder" ? -1 : 1);
  const rows = items.map((item) => {
    const row = document.createElement("li");
    const button = document.createElement("button");
    button.className = "file-row";
    button.type = "button";
    button.dataset.id = item.id;
    const label = document.createElement("span");
    label.className = "row-label";
    const icon = document.createElement("span");
    icon.className = "row-icon " + item.kind;
    icon.setAttribute("aria-hidden", "true");
    const name = document.createElement("span");
    name.className = "row-name";
    name.textContent = item.name;
    label.append(icon, name);
    const size = document.createElement("span");
    size.className = "row-size";
    size.textContent = item.kind === "folder" ? "Folder" : sizeLabel(item.text ?? "");
    button.append(label, size);
    button.addEventListener("click", (event) => {
      selectedId = item.id;
      renderSelection();
      if (event.detail === 0) openSelected();
    });
    button.addEventListener("dblclick", openSelected);
    row.append(button);
    return row;
  });
  renderPath();
  element("file-list").replaceChildren(...rows);
  element("empty-folder").hidden = items.length > 0;
  element("file-count").textContent = items.length + " item";
  renderSelection();
}

function renderSelection() {
  const item = entry(selectedId);
  const selected = item?.parent === currentFolder ? item : null;
  element("open-file").disabled = !selected;
  element("rename-file").disabled = !selected;
  element("download-file").disabled = selected?.kind !== "text";
  element("delete-file").disabled = !selected;
  let summary = "";
  if (selected) {
    summary = selected.modified
      ? "Diubah " + dateFormat.format(selected.modified)
      : selected.kind === "folder" ? "Folder dipilih" : "Berkas dipilih";
  }
  element("file-selection").textContent = summary;
  for (const row of element("file-list").querySelectorAll("[data-id]")) {
    row.setAttribute("aria-pressed", Number(row.dataset.id) === selected?.id);
  }
}

function dirty() {
  return Boolean(editor && editorText.value !== editor.baseText);
}

function allowDiscard() {
  return !dirty() || window.confirm("Buang perubahan yang belum disimpan?");
}

function setEditor(item) {
  editorText.value = item?.text ?? "";
  editor = item ? {
    id: item.id, name: item.name, baseText: editorText.value, revision: item.revision,
  } : null;
  renderEditor();
}

function renderEditor() {
  const current = entry(editor?.id);
  const changed = dirty();
  editorText.disabled = !editor;
  element("document-name").textContent = current?.name ?? editor?.name ?? "Editor kosong";
  element("document-state").textContent = !editor ? "" : changed ? "Belum disimpan" : "Tersimpan";
  element("document-state").dataset.dirty = changed;
  element("editor-save").disabled = !changed || saving;
  element("editor-download").disabled = !editor;
  const lines = editor ? editorText.value.split("\n").length : 0;
  element("editor-count").textContent = lines + " baris";
}

function synchronizeFiles() {
  renderFiles();
  if (editor) {
    const item = entry(editor.id);
    if (item) editor.name = item.name;
    if (!dirty() && (!item || item.revision !== editor.revision)) {
      setEditor(item);
      return;
    }
  }
  renderEditor();
}

async function refreshFiles() {
  if (!database) return;
  if (changingFiles) {
    refreshQueued = true;
    return;
  }
  try {
    const snapshot = await readFiles(database);
    if (changingFiles) {
      refreshQueued = true;
      return;
    }
    files = core({ action: "files", snapshot });
    synchronizeFiles();
  } catch (error) {
    showError(error);
  }
}

async function changeFiles(change) {
  if (changingFiles) throw new Error("Tunggu penyimpanan sebelumnya selesai.");
  changingFiles = true;
  try {
    const apply = (snapshot) => core({ action: "change_files", snapshot, change });
    const result = database ? await writeFiles(database, apply) : apply(files);
    files = result.snapshot;
    synchronizeFiles();
    channel?.postMessage("files");
    return result.id;
  } finally {
    changingFiles = false;
    if (refreshQueued) {
      refreshQueued = false;
      void refreshFiles();
    }
  }
}

function openSelected() {
  const item = entry(selectedId);
  if (!item || item.parent !== currentFolder) return;
  if (item.kind === "folder") {
    showFolder(item.id);
    return;
  }
  const loadDocument = item.id !== editor?.id || item.revision !== editor.revision;
  if (loadDocument && !allowDiscard()) return;
  if (loadDocument) setEditor(item);
  windowAction("open", "editor");
  editorText.focus({ preventScroll: true });
  revealWindow("editor");
}

function askName(title, initial, action) {
  nameAction = action;
  element("dialog-title").textContent = title;
  element("name-error").textContent = "";
  nameInput.value = initial;
  nameDialog.showModal();
  nameInput.select();
}

function newEntry(kind) {
  if (kind === "text" && !allowDiscard()) return;
  const parent = currentFolder;
  askName(
    kind === "folder" ? "Folder baru" : "Berkas baru",
    kind === "folder" ? "" : "Catatan baru.txt",
    async (name) => {
      if (kind === "text" && name.trim() && !name.includes(".")) name = name.trim() + ".txt";
      const id = await changeFiles({ type: "create", kind, parent, name, modified: Date.now() });
      selectedId = id;
      renderSelection();
      if (kind === "text") {
        setEditor(entry(id));
        windowAction("open", "editor");
        requestAnimationFrame(() => {
          editorText.focus({ preventScroll: true });
          revealWindow("editor");
        });
      }
      notify(kind === "folder" ? "Folder dibuat." : "Berkas dibuat.");
    },
  );
}

function renameSelected() {
  const item = entry(selectedId);
  if (!item) return;
  askName("Ubah nama", item.name, async (name) => {
    await changeFiles({ type: "rename", id: item.id, name, modified: Date.now() });
    notify("Nama diperbarui.");
  });
}

async function importFile(event) {
  const item = event.target.files[0];
  const parent = currentFolder;
  event.target.value = "";
  if (!item) return;
  try {
    if (item.size > 2 * 1024 * 1024) throw new Error("Ukuran satu berkas teks maksimal 2 MiB.");
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(await item.arrayBuffer());
    } catch {
      throw new Error("Pilih berkas teks dengan pengodean UTF-8.");
    }
    selectedId = await changeFiles({
      type: "create", kind: "text", parent, name: item.name, text, modified: Date.now(),
    });
    renderSelection();
    notify("Berkas diimpor.");
  } catch (error) {
    showError(error);
  }
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function removeSelected() {
  const item = entry(selectedId);
  if (!item) return;
  const suffix = item.kind === "folder" ? " beserta isinya" : "";
  if (!window.confirm("Hapus “" + item.name + "”" + suffix + "?")) return;
  let current = entry(editor?.id);
  while (current && current.id !== item.id) current = entry(current.parent);
  if (current && !allowDiscard()) return;
  try {
    await changeFiles({ type: "remove", id: item.id });
    if (!entry(editor?.id) && current) setEditor(null);
    selectedId = null;
    renderSelection();
    notify("Item dihapus.");
  } catch (error) {
    showError(error);
  }
}

async function saveEditor() {
  if (saving || !dirty()) return;
  const documentAtSave = editor;
  const text = editorText.value;
  saving = true;
  renderEditor();
  try {
    await changeFiles({
      type: "write", id: documentAtSave.id, text,
      expected_revision: documentAtSave.revision, modified: Date.now(),
    });
    if (editor === documentAtSave) {
      editor.baseText = text;
      editor.revision = entry(editor.id).revision;
    }
    notify(database ? "Berkas tersimpan." : "Berkas disimpan untuk sesi ini.");
  } catch (error) {
    showError(error);
  } finally {
    saving = false;
    renderEditor();
  }
}

function calculate() {
  const expression = calculatorInput.value;
  const feedback = element("calculator-message");
  try {
    const result = core({ action: "calculate", expression });
    element("calculation-history").textContent = expression + " =";
    calculatorInput.value = result;
    feedback.textContent = "";
    calculated = true;
  } catch (error) {
    feedback.textContent = error.message;
  }
}

function enterCalculatorKey(key) {
  if (key === "equals") {
    calculate();
    return;
  }
  element("calculator-message").textContent = "";
  if (key === "clear") {
    calculatorInput.value = "";
    element("calculation-history").textContent = "";
  } else if (key === "backspace") {
    const start = calculatorInput.selectionStart;
    const end = calculatorInput.selectionEnd;
    calculatorInput.setRangeText("", start === end ? Math.max(0, start - 1) : start, end, "end");
  } else {
    if (calculated && /^[\d.(]$/.test(key)) {
      calculatorInput.value = "";
      element("calculation-history").textContent = "";
    }
    const start = calculatorInput.selectionStart;
    const end = calculatorInput.selectionEnd;
    if (calculatorInput.value.length - (end - start) < calculatorInput.maxLength) {
      calculatorInput.setRangeText(key, start, end, "end");
    }
  }
  calculated = false;
}

function bindDesktop() {
  for (const [app, node] of appWindows) {
    const task = document.createElement("button");
    task.className = "task-button";
    task.type = "button";
    task.textContent = appLabels[app];
    task.addEventListener("click", () => {
      windowAction("task", app);
      if (!node.hidden) revealWindow(app);
    });
    tasks.set(app, task);
    element("open-apps").append(task);

    node.addEventListener("pointerdown", (event) => {
      if (windows.focused !== app && !event.target.closest("[data-window]")) windowAction("focus", app);
    });
    node.querySelectorAll("[data-window]").forEach((button) => {
      button.addEventListener("click", () => {
        const type = button.dataset.window;
        if (app === "editor" && type === "close") {
          if (!allowDiscard()) return;
          setEditor(null);
        }
        windowAction(type, app);
      });
    });
  }
  for (const launcher of launchers) {
    launcher.disabled = false;
    launcher.addEventListener("click", () => {
      windowAction("open", launcher.dataset.open);
      revealWindow(launcher.dataset.open);
    });
  }
  element("tile-windows").addEventListener("click", () => windowAction("tile"));
  element("parent-folder").addEventListener("click", () => showFolder(entry(currentFolder)?.parent ?? 0));
  element("new-folder").addEventListener("click", () => newEntry("folder"));
  element("new-file").addEventListener("click", () => newEntry("text"));
  element("editor-new").addEventListener("click", () => newEntry("text"));
  element("import-file").addEventListener("click", () => element("file-input").click());
  element("file-input").addEventListener("change", importFile);
  element("open-file").addEventListener("click", openSelected);
  element("rename-file").addEventListener("click", renameSelected);
  element("download-file").addEventListener("click", () => {
    const item = entry(selectedId);
    if (item?.kind === "text") download(item.name, item.text ?? "");
  });
  element("delete-file").addEventListener("click", removeSelected);
  editorText.addEventListener("input", renderEditor);
  element("editor-save").addEventListener("click", saveEditor);
  element("editor-download").addEventListener("click", () => {
    if (editor) download(editor.name, editorText.value);
  });

  nameCancel.addEventListener("click", () => nameDialog.close());
  nameDialog.addEventListener("cancel", (event) => {
    if (nameConfirm.disabled) event.preventDefault();
  });
  element("name-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!nameAction || nameConfirm.disabled) return;
    nameConfirm.disabled = true;
    nameCancel.disabled = true;
    try {
      await nameAction(nameInput.value);
      nameDialog.close();
    } catch (error) {
      element("name-error").textContent = error.message;
      nameInput.focus();
    } finally {
      nameConfirm.disabled = false;
      nameCancel.disabled = false;
    }
  });

  element("calculator-keys").addEventListener("click", (event) => {
    const key = event.target.closest("[data-key]")?.dataset.key;
    if (key) enterCalculatorKey(key);
  });
  calculatorInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === "=") {
      event.preventDefault();
      calculate();
    }
    if (event.key === "Escape") enterCalculatorKey("clear");
  });
  calculatorInput.addEventListener("input", () => {
    calculated = false;
    element("calculator-message").textContent = "";
  });
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s"
      && !appWindows.get("editor").hidden && !nameDialog.open) {
      event.preventDefault();
      void saveEditor();
    }
  });
  window.addEventListener("beforeunload", (event) => {
    if (!dirty()) return;
    event.preventDefault();
    event.returnValue = "";
  });
}

const timeFormat = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dateFormat = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" });
function updateClock() {
  const now = new Date();
  element("system-time").dateTime = now.toISOString();
  element("system-time").textContent = timeFormat.format(now).replace(".", ":");
  element("system-date").textContent = dateFormat.format(now);
}

async function start() {
  core = await loadCore();
  windows = core({ action: "windows" });
  let snapshot = null;
  try {
    database = await openStorage();
    snapshot = await readFiles(database);
    files = core({ action: "files", snapshot });
    channel = storageEvents();
    channel?.addEventListener("message", (event) => {
      if (event.data === "files") void refreshFiles();
    });
    window.addEventListener("focus", refreshFiles);
  } catch {
    database?.close();
    database = null;
    files = core({ action: "files", snapshot: null });
    notify("Penyimpanan browser tidak tersedia. Unduh berkas sebelum menutup halaman.", true);
  }

  updateClock();
  setInterval(updateClock, 15000);
  element("storage-label").textContent = database ? "Penyimpanan lokal" : "Penyimpanan sesi";
  element("storage-status").dataset.temporary = !database;
  element("storage-status").hidden = false;
  bindDesktop();
  renderWindows();
  renderFiles();
  setEditor(entry(1));
}

start().catch((error) => {
  element("desktop-message").textContent = error.message + " Buka kembali halaman setelah berkas situs lengkap.";
});
