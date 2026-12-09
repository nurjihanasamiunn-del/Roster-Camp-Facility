// GitHub Pages project sites can share an origin. Scope data to the site path.
const workspacePath = new URL("../", import.meta.url).pathname;
const databaseName = "ruang85:" + workspacePath;
const storeName = "workspace";
const filesKey = "files";

export function openStorage() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Penyimpanan sedang dipakai tab lain."));
  });
}

export function readFiles(database) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readonly");
    const request = transaction.objectStore(storeName).get(filesKey);
    transaction.oncomplete = () => resolve(request.result ?? null);
    transaction.onabort = () => reject(transaction.error);
  });
}

export function writeFiles(database, apply) {
  return new Promise((resolve, reject) => {
    // Reading and writing the snapshot in one transaction prevents lost edits across tabs.
    const transaction = database.transaction(storeName, "readwrite");
    const store = transaction.objectStore(storeName);
    const request = store.get(filesKey);
    let result;
    let applyError;
    request.onsuccess = () => {
      try {
        result = apply(request.result ?? null);
        store.put(result.snapshot, filesKey);
      } catch (error) {
        applyError = error;
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(applyError ?? transaction.error ?? new Error("Penyimpanan gagal."));
  });
}

export function storageEvents() {
  return typeof BroadcastChannel === "function" ? new BroadcastChannel(databaseName) : null;
}
