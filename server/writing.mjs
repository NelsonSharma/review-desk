import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const extensions = { drafts: "tex", notes: "md" };
const starterDrafts = [
  { id: "related", title: "Related work", content: "\\section{Related Work}\n\n" },
  { id: "contribution", title: "Contribution positioning", content: "\\section{Contribution Positioning}\n\n" },
];

export function migrateWriting(db) {
  db.exec(`
    CREATE TABLE writing_documents (
      review_id TEXT NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('drafts','notes')),
      id TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, file_key TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL,
      PRIMARY KEY (review_id, kind, id)
    );
    CREATE TABLE note_attachments (
      review_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'notes' CHECK(kind = 'notes'),
      document_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL,
      content BLOB NOT NULL, created INTEGER NOT NULL,
      PRIMARY KEY (review_id, document_id, id),
      FOREIGN KEY (review_id, kind, document_id) REFERENCES writing_documents(review_id, kind, id) ON DELETE CASCADE
    );
  `);
  const insert = prepareInsert(db);
  for (const row of db.prepare("SELECT id, document, touched FROM reviews").iterate()) {
    const drafts = JSON.parse(row.document).drafts;
    for (const draft of starterDrafts) {
      const content = drafts?.[draft.id];
      if (typeof content === "string") insert.run(row.id, "drafts", draft.id, draft.title, content, randomUUID(), row.touched);
    }
  }
  db.exec("UPDATE reviews SET document = json_remove(document, '$.drafts');");
}

function prepareInsert(db) {
  return db.prepare("INSERT INTO writing_documents (review_id, kind, id, title, content, file_key, updated) VALUES (?,?,?,?,?,?,?)");
}

function filePath(directory, row) {
  return join(directory, row.review_id, row.kind, `${row.id}.${row.file_key}.${extensions[row.kind]}`);
}

function readText(path) {
  try { return readFileSync(path, "utf8"); }
  catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

function writeText(path, text) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = path + ".tmp";
  try {
    writeFileSync(temporary, text, { mode: 0o600, flush: true });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function removeFile(path) {
  try { rmSync(path, { force: true }); }
  catch (error) { console.error("Could not remove a writing file:", error.message); }
}

// SQLite keeps a copy of each file's text so the same backup also restores writing files.
export function restoreWritingFiles(db, directory) {
  const current = new Set();
  for (const row of db.prepare("SELECT review_id, kind, id, content, file_key FROM writing_documents").iterate()) {
    const path = filePath(directory, row);
    current.add(path);
    if (readText(path) !== row.content) writeText(path, row.content);
  }
  const managedName = /^[a-z0-9_-]+\.[a-f0-9-]{36}\.(tex|md)(\.tmp)?$/i;
  for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !managedName.test(entry.name)) continue;
    const path = join(entry.parentPath, entry.name);
    if (!current.has(path)) removeFile(path);
  }
}

export function createWritingStore(db, directory, transaction) {
  const insert = prepareInsert(db);
  const find = db.prepare("SELECT * FROM writing_documents WHERE review_id = ? AND kind = ? AND id = ?");
  const list = db.prepare("SELECT * FROM writing_documents WHERE review_id = ? AND kind = ? ORDER BY updated DESC, title COLLATE NOCASE, id");
  const update = db.prepare(`UPDATE writing_documents SET title = ?, content = ?, file_key = ?, updated = ?, revision = revision + 1
    WHERE review_id = ? AND kind = ? AND id = ? AND revision = ?`);
  const remove = db.prepare("DELETE FROM writing_documents WHERE review_id = ? AND kind = ? AND id = ?");
  const removeThread = db.prepare("DELETE FROM comments WHERE review_id = ? AND kind = 'draft' AND target = ?");

  function change(action) {
    const staged = [];
    const obsolete = [];
    let result;
    try {
      result = transaction(db, () => action({
        save(row) {
          const path = filePath(directory, row);
          staged.push(path);
          writeText(path, row.content);
        },
        remove(row) { obsolete.push(filePath(directory, row)); },
      }));
    } catch (error) {
      staged.forEach(removeFile);
      throw error;
    }
    obsolete.forEach(removeFile);
    return result;
  }

  function add(files, reviewId, kind, input, updated = Date.now()) {
    const id = input.id ?? randomUUID();
    insert.run(reviewId, kind, id, input.title, input.content, randomUUID(), updated);
    const row = find.get(reviewId, kind, id);
    files.save(row);
    return row;
  }

  function seed(files, reviewId, writing, updated) {
    for (const item of writing?.drafts ?? starterDrafts) add(files, reviewId, "drafts", item, updated);
    for (const item of writing?.notes ?? []) add(files, reviewId, "notes", item, updated);
  }

  function save(files, previous, input) {
    const target = [previous.review_id, previous.kind, previous.id];
    const result = update.run(input.title, input.content, randomUUID(), Date.now(), ...target, input.revision);
    if (!result.changes) return undefined;
    const row = find.get(...target);
    files.save(row);
    files.remove(previous);
    return row;
  }

  function deleteDocument(files, row) {
    remove.run(row.review_id, row.kind, row.id);
    if (row.kind === "drafts") removeThread.run(row.review_id, row.id);
    files.remove(row);
  }

  function content(row) {
    return readText(filePath(directory, row)) ?? row.content;
  }

  return {
    seed, change, add, save, deleteDocument, content,
    find: (...args) => find.get(...args),
    list: (...args) => list.all(...args),
  };
}
