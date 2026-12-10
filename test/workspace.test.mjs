import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import test from "node:test";
import { makeApp } from "../server/app.mjs";
import { hashPassword } from "../server/security.mjs";
import { openStorage } from "../server/storage.mjs";
import { bibliography, blankReview, citationKey, exportReview, newPaper, parseImport, pastedKey, reviewSchema } from "../src/model.ts";

test("BibTeX uses the pasted entry and resolves a stable key", () => {
  const paper = { ...newPaper(), title: "Climate & Cities", bibtex: '@incollection{river2025, title={A {Nested} Title}, year="2025"}' };
  assert.equal(citationKey(paper), "river2025");
  assert.equal(bibliography([paper]), paper.bibtex + "\n");
  assert.equal(pastedKey('@misc(key, title="A ) title")'), "key");
  assert.equal(pastedKey("@misc{key, title={First}} @misc{second, title={Second}}"), "");
  assert.match(bibliography([{ ...paper, bibtex: "", citeKey: "sample" }]), /Climate \\& Cities/);
});

test("import migrates a legacy MAPO review without losing fields or citations", () => {
  const record = { ...newPaper(), title: "Original paper", tags: ["Baseline"], problem: "Old question", citeKey: "paper-1" };
  const { info, review } = parseImport({ papers: [record], profile: { name: "Approach", source: "Manuscript", problem: "Old approach" },
    claims: [] }, "Original review");
  assert.equal(review.papers[0].values.problem, "Old question");
  assert.equal(review.profile.values.problem, "Old approach");
  assert.equal(review.papers[0].citeKey, "paper-1");
  assert.deepEqual(review.tags, ["Baseline"]);
  assert.deepEqual(parseImport(exportReview(info, review), ""), { info, review });
});

test("opening an old SQLite workspace migrates draft text and restores files from a backup", async t => {
  const work = await mkdtemp(join(tmpdir(), "literature-desk-writing-"));
  t.after(() => rm(work, { recursive: true, force: true }));
  const source = join(work, "source");
  const db = openStorage(source);
  const review = { ...blankReview(), drafts: { related: "Existing draft\n", contribution: "Other draft\n" } };
  db.exec("DROP TABLE note_attachments; DROP TABLE writing_documents; PRAGMA user_version = 1;");
  db.prepare("INSERT INTO reviews (id, title, description, document, touched) VALUES (?, ?, ?, ?, ?)")
    .run("old-review", "Old review", "", JSON.stringify(review), 0);
  db.close();

  const migrated = openStorage(source);
  const path = join("writing", "old-review", "drafts");
  const names = await readdir(join(source, path));
  const related = names.find(name => name.startsWith("related."));
  assert.equal(names.length, 2);
  assert.match(related, /\.tex$/);
  assert.equal(await readFile(join(source, path, related), "utf8"), review.drafts.related);
  assert.equal(JSON.parse(migrated.prepare("SELECT document FROM reviews").get().document).drafts, undefined);

  const target = join(work, "restored");
  await mkdir(target);
  await backup(migrated, join(target, "literature.sqlite3"));
  migrated.close();
  const restored = openStorage(target);
  assert.equal(await readFile(join(target, path, related), "utf8"), review.drafts.related);
  restored.close();
});

test("workspace serves papers, writing, attachments, and comments with server-side role checks", async t => {
  const work = await mkdtemp(join(tmpdir(), "literature-desk-test-"));
  await mkdir(join(work, "data"));
  const db = openStorage(join(work, "data"));
  const password = "test-case-password";
  db.prepare("INSERT INTO users(username,password_hash,role) VALUES (?,?,?)").run("owner", await hashPassword(password), "admin");
  const metadataRequests = [];
  const bibtexRequests = [];
  const server = makeApp(db, { metadataSearch: async input => {
    metadataRequests.push(input);
    return { results: [], warnings: [] };
  }, bibtexLookup: async input => {
    bibtexRequests.push(input);
    return { bibtex: "@article{source2026, title={Paper}}", citeKey: "source2026", source: "crossref", warning: "" };
  } }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); await rm(work, { recursive: true, force: true }); });

  function client() {
    let cookie, csrf;
    return async (path, { method = "GET", data, originHeader = origin, token = true, status = 200 } = {}) => {
      const headers = { Origin: originHeader };
      if (cookie) headers.Cookie = cookie;
      const form = data instanceof FormData;
      if (method !== "GET") {
        headers["X-Review-Request"] = "1";
        if (csrf && token) headers["X-CSRF-Token"] = csrf;
      }
      if (data !== undefined && !form) headers["Content-Type"] = "application/json";
      const res = await fetch(origin + "/api" + path, {
        method, headers, body: data === undefined ? undefined : form ? data : JSON.stringify(data),
      });
      const result = res.headers.get("content-type")?.includes("application/json") ? await res.json() : await res.text();
      assert.equal(res.status, status, method + " " + path + ": " + JSON.stringify(result));
      const session = res.headers.get("set-cookie");
      if (session) cookie = session.split(";")[0];
      if (result?.csrf) csrf = result.csrf;
      return { result, res };
    };
  }
  const visitor = client(), owner = client(), reader = client(), reviewer = client(), editor = client();
  assert.deepEqual((await visitor("/state")).result.reviews, []);
  await owner("/login", { method: "POST", data: { username: "owner", password }, originHeader: "https://external.invalid", status: 403 });
  await visitor("/metadata/bibtex", { method: "POST", data: { doi: "10.1234/paper" }, status: 401 });
  await visitor("/metadata/search", { method: "POST", data: { query: "a paper", sources: ["crossref"] }, status: 401 });
  await owner("/login", { method: "POST", data: { username: "owner", password } });
  await owner("/metadata/search", { method: "POST", data: { query: "a paper", sources: [] }, status: 400 });
  await owner("/metadata/search", { method: "POST", data: { query: "a paper", sources: ["https://evil.invalid"] }, status: 400 });
  await owner("/metadata/search", { method: "POST", data: { query: "a paper", sources: ["crossref"] } });
  assert.deepEqual(metadataRequests, [{ query: "a paper", sources: ["crossref"] }]);
  await owner("/metadata/search", { method: "POST", data: { query: "another", sources: ["arxiv"] }, status: 429 });
  await owner("/metadata/bibtex", { method: "POST", data: { doi: "https://evil.invalid" }, status: 400 });
  await owner("/metadata/bibtex", { method: "POST", data: { doi: "10.1234/paper" }, token: false, status: 403 });
  const citation = (await owner("/metadata/bibtex", { method: "POST", data: { doi: "10.1234/paper" } })).result;
  assert.equal(citation.citeKey, "source2026");
  assert.deepEqual(bibtexRequests, [{ doi: "10.1234/paper" }]);
  await owner("/metadata/bibtex", { method: "POST", data: { doi: "10.1234/other" }, status: 429 });
  const created = (await owner("/reviews", { method: "POST", data: { title: "Study design", description: "Compare research methods" }, status: 201 })).result.review;
  const path = "/reviews/" + created.id;
  await visitor(path, { status: 404 });
  await owner(path + "/access", { method: "PATCH", data: { public: true, publicPdfs: true }, token: false, status: 403 });

  const passwords = {};
  for (const role of ["viewer", "commenter", "editor"]) {
    passwords[role] = (await owner("/admin/users", { method: "POST", data: { username: role, role, password }, status: 201 })).result.user;
  }
  await reader("/login", { method: "POST", data: { username: "viewer", password } });
  await reviewer("/login", { method: "POST", data: { username: "commenter", password } });
  await editor("/login", { method: "POST", data: { username: "editor", password } });
  await reader("/metadata/bibtex", { method: "POST", data: { doi: "10.1234/paper" }, status: 403 });
  await reader("/metadata/search", { method: "POST", data: { query: "a paper", sources: ["crossref"] }, status: 403 });
  const { review } = (await reader(path)).result;
  const field = { id: "design", label: "Study design", description: "Describe the design", paper: true, profile: true };
  const relation = { id: "replication", label: "Replication", description: "", color: "green" };
  const paper = { ...newPaper(), title: "Comparison study", authors: "Jordan Lee", year: 2025,
    bibtex: "@article{lee2025, title={Comparison study}, year={2025}}", tags: ["Trial"], relation: relation.id, values: { design: "Panel design" } };
  const content = reviewSchema.parse({ ...review, fields: [...review.fields, field], relations: [...review.relations, relation], tags: ["Trial"],
    papers: [paper], profile: { ...review.profile, values: { design: "Survey design" } },
    claims: [{ id: "scope", title: "Replicability", category: "Design", status: "Draft", statement: "Compare matched designs.",
      evidence: [{ paperId: paper.id, role: "Closest comparator", note: "The paper compares similar study designs." }] }] });
  await reader(path, { method: "PUT", data: { review: content, revision: 0 }, status: 403 });
  await reviewer(path, { method: "PUT", data: { review: content, revision: 0 }, status: 403 });
  await editor(path, { method: "PUT", data: { review: content, revision: 0 } });
  await editor(path, { method: "PUT", data: { review: content, revision: 0 }, status: 409 });
  await editor(path + "/access", { method: "PATCH", data: { public: true, publicPdfs: true }, status: 403 });
  await editor("/admin", { status: 403 });
  await visitor(path, { status: 404 });

  const comments = path + "/comments/paper/" + paper.id;
  const files = path + "/papers/" + paper.id + "/attachments";
  await reader(comments, { method: "POST", data: { body: "Read only" }, status: 403 });
  const comment = (await reviewer(comments, { method: "POST", data: { body: "Check the sample sizes." }, status: 201 })).result.comment;
  await editor(comments + "/" + comment.id, { method: "DELETE", status: 403 });

  const invalid = new FormData();
  invalid.append("pdf", new File(["not a PDF"], "fake.pdf", { type: "application/pdf" }));
  await editor(files, { method: "POST", data: invalid, status: 400 });
  const valid = new FormData();
  const bytes = "%PDF-1.7\n%%EOF";
  valid.append("pdf", new File([bytes], "study.pdf", { type: "application/pdf" }));
  const file = (await editor(files, { method: "POST", data: valid, status: 201 })).result.file;
  const pdfPath = file.url.slice(4);
  assert.equal((await reader(pdfPath)).result, bytes);

  await owner(path + "/access", { method: "PATCH", data: { public: true, publicPdfs: false } });
  assert.equal((await visitor(path)).result.review.papers[0].values.design, "Panel design");
  assert.equal((await visitor(comments)).result.comments[0].body, "Check the sample sizes.");
  assert.deepEqual((await visitor(files)).result.files, []);
  await visitor(pdfPath, { status: 404 });
  await visitor(comments, { method: "POST", data: { body: "Anonymous" }, status: 401 });
  await owner(path + "/access", { method: "PATCH", data: { public: true, publicPdfs: true } });
  const publicFile = await visitor(pdfPath);
  assert.equal(publicFile.result, bytes);
  assert.match(publicFile.res.headers.get("content-disposition"), /^attachment/);
  assert.match(publicFile.res.headers.get("cache-control"), /no-store/);
  await owner("/admin/users/" + passwords.commenter.id, { method: "PATCH", data: { role: "viewer", disabled: false } });
  await reviewer(comments, { method: "POST", data: { body: "Revoked access" }, status: 401 });
  const previewBackup = join(work, "saved.sqlite3");
  await backup(db, previewBackup);
  const saved = new DatabaseSync(previewBackup, { readOnly: true });
  assert.equal(saved.prepare("SELECT COUNT(*) AS n FROM attachments").get().n, 1);
  assert.equal(saved.prepare("SELECT COUNT(*) AS n FROM comments").get().n, 1);
  assert.equal(saved.prepare("SELECT COUNT(*) AS n FROM reviews").get().n, 1);
  saved.close();
  const restored = (await editor("/reviews/import", { method: "POST", status: 201, data: { data: exportReview(created, content) } })).result.review;
  const duplicate = (await editor("/reviews/" + restored.id)).result;
  assert.equal(duplicate.info.public, false);
  assert.equal(duplicate.review.profile.values.design, "Survey design");

  await editor(path, { method: "PUT", data: { revision: 1, review: { ...content, papers: [], claims: [] } } });
  await visitor(pdfPath, { status: 404 });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM comments").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM attachments").get().n, 0);

  const draftsPath = path + "/writing/drafts";
  const notesPath = path + "/writing/notes";
  const startingDrafts = (await reader(draftsPath)).result.documents;
  assert.deepEqual(new Set(startingDrafts.map(draft => draft.id)), new Set(["related", "contribution"]));
  await reader(draftsPath, { method: "POST", data: { title: "Denied", content: "" }, status: 403 });
  await editor(draftsPath, { method: "POST", data: { title: "", content: "" }, status: 400 });
  const draft = (await editor(draftsPath, { method: "POST", data: { title: "Methods", content: "Draft text" }, status: 201 })).result.document;
  const draftPath = draftsPath + "/" + draft.id;
  const update = { title: "Study methods", content: "Revised draft", revision: draft.revision };
  const savedDraft = (await editor(draftPath, { method: "PATCH", data: update })).result.document;
  assert.equal(savedDraft.revision, draft.revision + 1);
  await editor(draftPath, { method: "PATCH", data: update, status: 409 });
  const draftFilesPath = join(work, "data", "writing", created.id, "drafts");
  const draftFiles = (await readdir(draftFilesPath)).filter(name => name.startsWith(draft.id + "."));
  assert.equal(draftFiles.length, 1);
  assert.equal(await readFile(join(draftFilesPath, draftFiles[0]), "utf8"), update.content);
  const draftDownload = await visitor(draftPath + "/download");
  assert.equal(draftDownload.result, update.content);
  assert.match(draftDownload.res.headers.get("content-disposition"), /Study methods\.tex/);
  const draftThread = path + "/comments/draft/" + draft.id;
  await editor(draftThread, { method: "POST", data: { body: "Review the methods draft." }, status: 201 });
  await editor(draftPath, { method: "DELETE" });
  await visitor(draftThread, { status: 404 });
  assert.equal((await readdir(draftFilesPath)).some(name => name.startsWith(draft.id + ".")), false);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM comments").get().n, 0);

  const noteContent = "# Notebook\n\n**Keep this**";
  const note = (await editor(notesPath, { method: "POST", data: { title: "Notebook", content: noteContent }, status: 201 })).result.document;
  const notePath = notesPath + "/" + note.id;
  const noteAttachments = notePath + "/attachments";
  const upload = new FormData();
  upload.append("file", new File(["Attachment text"], "source.txt", { type: "text/plain" }));
  const attached = (await editor(noteAttachments, { method: "POST", data: upload, status: 201 })).result.file;
  const noteFilePath = attached.url.slice(4);
  assert.equal((await reader(noteFilePath)).result, "Attachment text");
  assert.equal((await visitor(notesPath)).result.documents[0].attachments[0].id, attached.id);
  await owner(path + "/access", { method: "PATCH", data: { public: true, publicPdfs: false } });
  assert.deepEqual((await visitor(notesPath)).result.documents[0].attachments, []);
  await visitor(noteFilePath, { status: 404 });
  const attachmentDownload = await reader(noteFilePath);
  assert.match(attachmentDownload.res.headers.get("content-disposition"), /^attachment/);
  assert.match(attachmentDownload.res.headers.get("content-type"), /^application\/octet-stream/);
  await reader(noteFilePath, { method: "DELETE", status: 403 });
  await editor(noteFilePath, { method: "DELETE" });
  await reader(noteFilePath, { status: 404 });
  const replacement = (await editor(noteAttachments, { method: "POST", data: upload, status: 201 })).result.file;

  const written = { drafts: [], notes: [{ id: note.id, title: note.title, content: noteContent }] };
  const importedWriting = (await editor("/reviews/import", {
    method: "POST", status: 201, data: { data: exportReview(created, content, written) },
  })).result.review;
  const importedPath = "/reviews/" + importedWriting.id + "/writing";
  assert.deepEqual((await reader(importedPath + "/drafts")).result.documents, []);
  const importedNote = (await reader(importedPath + "/notes")).result.documents[0];
  assert.equal(importedNote.id, note.id);
  assert.equal(importedNote.content, noteContent);
  assert.deepEqual(importedNote.attachments, []);

  await editor(notePath, { method: "DELETE" });
  await reader(replacement.url.slice(4), { status: 404 });
  assert.deepEqual((await reader(notesPath)).result.documents, []);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM note_attachments").get().n, 0);
});
