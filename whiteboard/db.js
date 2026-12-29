// IndexedDB transactions commit a whole board, including its view and editable objects.
let database;

export function connect() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("local-whiteboard", 1);
    request.onupgradeneeded = () => {
      const boards = request.result.createObjectStore("boards", { keyPath: "revision" });
      boards.createIndex("byId", "id", { unique: true });
    };
    request.onsuccess = () => {
      database = request.result;
      database.onversionchange = () => database.close();
      resolve();
    };
    request.onerror = () => reject(request.error);
  });
}

function transaction(mode, run) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction("boards", mode);
    const result = run(tx.objectStore("boards"));
    tx.oncomplete = () => resolve(result.result);
    tx.onabort = () => reject(tx.error);
    // Queue all requests synchronously so navigation cannot interrupt a save.
    if (mode === "readwrite") tx.commit?.();
  });
}

export const list = () => transaction("readonly", boards => boards.getAll());
export const load = id => transaction("readonly", boards => boards.index("byId").get(id));
export const remove = revision => transaction("readwrite", boards => boards.delete(revision));

// Replace only the revision we actually opened. A concurrent save leaves
// another revision with the same unique board ID, aborting this transaction.
export async function save(doc) {
  const snapshot = { ...doc, revision: crypto.randomUUID() };
  try {
    await transaction("readwrite", boards => {
      if (doc.revision) boards.delete(doc.revision);
      return boards.add(snapshot);
    });
  } catch (error) {
    if (error?.name !== "ConstraintError") throw error;
    snapshot.id = crypto.randomUUID();
    snapshot.title += " (recovered copy)";
    await transaction("readwrite", boards => boards.add(snapshot));
  }
  return snapshot;
}
