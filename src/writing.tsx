import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { BookOpen, CircleAlert, Copy, Download, Paperclip, Plus, Save, Search, Trash2 } from "lucide-react";
import MarkdownIt from "markdown-it";
import { api, errorMessage, writingPath, type Attachment, type WritingDocument, type WritingKind } from "./client";
import { citePattern, DraftPreview } from "./draft-preview";
import { authorLabel, citationKey, writingContentLimit, writingTitleLimit, type Paper } from "./model";
import { download } from "./review-views";
import "./writing.css";

const markdown = new MarkdownIt({ html: false });
const emptyPapers: Paper[] = [];
const titles = { drafts: "Drafts", notes: "Notes" };
const descriptions = { drafts: "Write LaTeX drafts and cite papers from this review.", notes: "Keep Markdown notes and supporting files with this review." };
const attachmentLimit = 25 * 1024 * 1024;

export type ClaimInsertion = { heading: string; content: string };
type EditedDocument = { id: string | null; title: string; content: string };
type Props = {
  reviewId: string;
  kind: WritingKind;
  open: boolean;
  editable: boolean;
  showAttachments?: boolean;
  papers?: Paper[];
  insertion?: ClaimInsertion;
  onDirty: (dirty: boolean) => void;
  onNotify: (message: string) => void;
  onBibliography?: () => void;
  thread?: (id: string) => ReactNode;
};

export function Writing({ reviewId, kind, open, editable, showAttachments, papers = emptyPapers, insertion, onDirty, onNotify, onBibliography, thread }: Props) {
  const path = writingPath(reviewId, kind);
  const draft = kind === "drafts";
  const noun = draft ? "draft" : "note";
  const format = draft ? "LaTeX" : "Markdown";
  const [documents, setDocuments] = useState<WritingDocument[]>();
  const [current, setCurrent] = useState<EditedDocument>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [preview, setPreview] = useState(!editable);
  const [query, setQuery] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const chosen = useRef(false);
  const handledInsertion = useRef<ClaimInsertion>(undefined);
  const saved = documents?.find(item => item.id === current?.id);
  const value = current?.content ?? "";
  const dirty = Boolean(current && (saved ? current.title !== saved.title || value !== saved.content : current.title || value));
  const citationMap = useMemo(() => new Map(papers.map(paper => [citationKey(paper), paper])), [papers]);
  const missing = useMemo(() => draft ? [...new Set([...value.matchAll(new RegExp(citePattern, "g"))]
    .flatMap(match => match[1].split(",")).map(key => key.trim()).filter(key => key && !citationMap.has(key)))] : [], [draft, value, citationMap]);
  const renderedMarkdown = useMemo(() => open && preview && !draft ? markdown.render(value) : "", [open, preview, draft, value]);

  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);

  useEffect(() => {
    if (!open || documents) return;
    const controller = new AbortController();
    api<{ documents: WritingDocument[] }>(path, { signal: controller.signal }).then(result => {
      setDocuments(result.documents);
      setCurrent((draft ? result.documents.find(item => item.id === "related") : undefined) ?? result.documents[0]);
      setError("");
    }).catch(error => {
      if (!controller.signal.aborted) setError(errorMessage(error));
    });
    return () => controller.abort();
  }, [open, documents, path, draft, retry]);

  useEffect(() => {
    if (!open || !draft || !editable || !documents || !insertion || busy || handledInsertion.current === insertion) return;
    handledInsertion.current = insertion;
    const contribution = documents.find(item => item.id === "contribution");
    const selected = (chosen.current ? current : contribution ?? current) ??
      { id: null, title: "Contribution positioning", content: "" };
    if (selected.content.includes(insertion.heading)) {
      setCurrent(selected);
      onNotify("This claim is already in the draft.");
      return;
    }
    const content = [selected.content.trimEnd(), insertion.content].filter(Boolean).join("\n\n");
    if (content.length > writingContentLimit) {
      setError("This draft has reached its character limit.");
      return;
    }
    chosen.current = true;
    setCurrent({ ...selected, content });
    setPreview(false);
    setError("");
    onNotify("Claim inserted into the draft");
  }, [open, draft, editable, documents, insertion, current, onNotify, busy]);

  function select(item?: WritingDocument) {
    if (busy || (dirty && !window.confirm(`Discard unsaved changes to this ${noun}?`))) return;
    chosen.current = true;
    setCurrent(item ?? { id: null, title: "", content: "" });
    setPreview(!editable);
    setError("");
    if (!item) requestAnimationFrame(() => titleInput.current?.focus());
  }

  function edit(next: EditedDocument) {
    chosen.current = true;
    setCurrent(next);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current || !current.title.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ document: WritingDocument }>(saved ? path + "/" + saved.id : path, {
        method: saved ? "PATCH" : "POST",
        data: { title: current.title.trim(), content: current.content, revision: saved?.revision },
      });
      setDocuments(previous => saved ? previous?.map(item => item.id === saved.id ? result.document : item) : [result.document, ...(previous ?? [])]);
      setCurrent(result.document);
      onNotify(draft ? "Draft saved" : "Note saved");
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!saved || busy || !window.confirm(`Delete “${saved.title}”?`)) return;
    setBusy(true);
    setError("");
    try {
      await api(path + "/" + saved.id, { method: "DELETE" });
      const remaining = documents?.filter(item => item.id !== saved.id) ?? [];
      setDocuments(remaining);
      setCurrent(remaining[0]);
      onNotify(draft ? "Draft deleted" : "Note deleted");
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function insertCitation(paper: Paper) {
    if (!current || busy) return;
    const citation = "\\cite{" + citationKey(paper) + "}";
    const start = editor.current?.selectionStart ?? value.length;
    const end = editor.current?.selectionEnd ?? value.length;
    const content = value.slice(0, start) + citation + value.slice(end);
    if (content.length > writingContentLimit) {
      setError("This draft has reached its character limit.");
      return;
    }
    edit({ ...current, content });
    setPreview(false);
    requestAnimationFrame(() => {
      editor.current?.focus();
      editor.current?.setSelectionRange(start + citation.length, start + citation.length);
    });
  }

  async function copy() {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(value);
      else {
        if (!editor.current) { setPreview(false); throw new Error("Switch to the editor to copy."); }
        editor.current.select();
        if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
      }
      onNotify(format + " copied");
    } catch {
      setError("Clipboard access is unavailable. Download the file instead.");
    }
  }

  function updateAttachments(attachments: Attachment[]) {
    setDocuments(previous => previous?.map(item => item.id === saved?.id ? { ...item, attachments } : item));
  }

  if (!open) return null;
  const useSidePanel = draft ? editable : showAttachments;
  return <div className="secondary-page writing-page">
    <header className="page-heading"><div><h1>{titles[kind]}</h1><p>{descriptions[kind]}</p></div>
      <div className="page-actions">
        {onBibliography && <button className="button secondary" type="button" onClick={onBibliography}><Download size={16} /> BibTeX</button>}
        {editable && <button className="button secondary" type="button" disabled={busy || !documents} onClick={() => select()}><Plus size={16} /> {draft ? "New draft" : "New note"}</button>}
        {editable && current && <button className="button primary" type="submit" form={kind + "-editor"} disabled={busy || !current.title.trim() || Boolean(saved && !dirty)}>
          <Save size={16} /> {draft ? "Save draft" : "Save note"}
        </button>}
      </div>
    </header>
    {!documents ? <div className="card writing-message">
      {error ? <><p className="form-error" role="alert">{error}</p><button className="button secondary compact" type="button" onClick={() => { setError(""); setRetry(count => count + 1); }}>Retry</button></>
        : <p role="status">Loading {kind}…</p>}
    </div> : <>
      {(documents.length > 0 || current) && <div className="writing-selection">
        <label htmlFor={kind + "-files"}>{draft ? "Saved drafts" : "Saved notes"}</label>
        <select id={kind + "-files"} value={current?.id ?? ""} disabled={busy} onChange={event => {
          const item = documents.find(document => document.id === event.target.value);
          if (item) select(item);
        }}>
          {!current?.id && <option value="" disabled>{current ? (draft ? "New draft" : "New note") : "Choose a file"}</option>}
          {documents.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </div>}
      {!current ? <div className="card writing-message"><p>{draft ? "No drafts yet." : "No notes yet."}</p></div> :
        <div className={"draft-grid" + (useSidePanel ? "" : " reader")}>
          <form id={kind + "-editor"} className="draft-card" aria-label={draft ? "Draft editor" : "Note editor"} onSubmit={save}>
            {editable && <label className="writing-title"><span>Title</span><input ref={titleInput} value={current.title} disabled={busy} required maxLength={writingTitleLimit}
              onChange={event => edit({ ...current, title: event.target.value })} /></label>}
            <div className="editor-toolbar">
              <div className="mode-switch"><button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>{format}</button>
                <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>Preview</button></div>
              <div className="editor-actions">
                <button type="button" className="icon-button" aria-label={"Copy " + format} title={"Copy " + format} onClick={copy}><Copy size={17} /></button>
                <button type="button" className="icon-button" aria-label={"Download " + format} title={"Download " + format} onClick={() => {
                  const filename = (current.title.trim() || noun).replace(/[<>:"/\\|?*\x00-\x1F]/g, "_");
                  download(filename + (draft ? ".tex" : ".md"), value, draft ? "application/x-tex;charset=utf-8" : "text/markdown;charset=utf-8");
                }}><Download size={17} /></button>
                {editable && saved && <button type="button" className="icon-button delete-action" aria-label={"Delete " + noun}
                  title={"Delete " + noun} disabled={busy} onClick={remove}><Trash2 size={17} /></button>}
              </div>
            </div>
            {preview ? draft ? <DraftPreview value={value} papers={citationMap} />
              : <div className="draft-preview markdown-preview" aria-label="Markdown preview" dangerouslySetInnerHTML={{ __html: renderedMarkdown || "<p>Write in the Markdown editor to preview your note.</p>" }} />
              : <textarea className="draft-editor" ref={editor} aria-label={format + " " + noun} maxLength={writingContentLimit} readOnly={!editable || busy}
                spellCheck={!draft} value={value} onChange={event => edit({ ...current, content: event.target.value })} />}
            {missing.length > 0 && <div className="draft-warning" role="status"><CircleAlert size={16} /><span>Missing from bibliography: <code>{missing.join(", ")}</code></span></div>}
            {error && <p className="form-error draft-error" role="alert">{error}</p>}
            <div className="editor-footer"><span>{value.trim().split(/\s+/).filter(Boolean).length.toLocaleString()} words</span>
              {editable && <span role="status">{busy ? "Saving…" : !saved ? "New " + noun : dirty ? "Unsaved edits" : "Saved"}</span>}</div>
          </form>
          {draft && editable && <CitationPanel papers={papers} query={query} onQuery={setQuery} onInsert={insertCitation} busy={busy} />}
          {!draft && showAttachments && <NoteAttachments key={saved?.id ?? "new"} path={saved ? path + "/" + saved.id + "/attachments" : undefined}
            files={saved?.attachments ?? []} editable={editable} busy={busy} onBusy={setBusy} onChange={updateAttachments} />}
        </div>}
      {thread && saved && <div className="draft-thread card">{thread(saved.id)}</div>}
    </>}
  </div>;
}

function CitationPanel({ papers, query, onQuery, onInsert, busy }: {
  papers: Paper[]; query: string; onQuery: (query: string) => void; onInsert: (paper: Paper) => void; busy: boolean;
}) {
  const results = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return papers.filter(paper => words.every(word => [paper.title, paper.short, paper.authors, citationKey(paper)].join(" ").toLowerCase().includes(word)));
  }, [papers, query]);
  return <aside className="citation-panel">
    <div className="citation-heading"><span className="claim-icon"><BookOpen size={18} /></span><div><h2>Paper citations</h2><p>Insert a citation at the cursor.</p></div></div>
    <div className="search-box"><Search size={17} /><input aria-label="Search citation list" placeholder="Find a citation…" value={query} onChange={event => onQuery(event.target.value)} /></div>
    <div className="citation-list">{results.length ? results.map(paper => <div className="citation-row" key={paper.id}>
      <div><strong title={paper.title}>{paper.short || paper.title}</strong><small>{[authorLabel(paper.authors), paper.year].filter(Boolean).join(" · ")}</small></div>
      <button type="button" className="icon-button" title="Insert citation" aria-label={"Cite " + (paper.short || paper.title)} disabled={busy} onClick={() => onInsert(paper)}><Plus size={17} /></button>
    </div>) : <p className="evidence-empty">No matching papers.</p>}</div>
  </aside>;
}

function NoteAttachments({ path, files, editable, busy, onBusy, onChange }: {
  path?: string; files: Attachment[]; editable: boolean; busy: boolean;
  onBusy: (busy: boolean) => void; onChange: (files: Attachment[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = input.current?.files?.[0];
    if (!path || !file || busy) return;
    if (file.size > attachmentLimit) { setError("Attachments can be up to 25 MiB."); return; }
    const form = new FormData();
    form.append("file", file);
    onBusy(true);
    setError("");
    try {
      const result = await api<{ file: Attachment }>(path, { method: "POST", data: form });
      onChange([result.file, ...files]);
      if (input.current) input.current.value = "";
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      onBusy(false);
    }
  }

  async function remove(file: Attachment) {
    if (!path || busy || !window.confirm(`Remove “${file.name}”?`)) return;
    onBusy(true);
    setError("");
    try {
      await api(path + "/" + file.id, { method: "DELETE" });
      onChange(files.filter(item => item.id !== file.id));
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      onBusy(false);
    }
  }

  return <aside className="citation-panel note-attachments" aria-label="Note attachments">
    <div className="citation-heading"><span className="claim-icon"><Paperclip size={17} /></span><h2>Attachments</h2></div>
    {!files.length && <p>{path ? "No attachments yet." : "Save the note to attach files."}</p>}
    {files.map(file => <div className="attachment-row" key={file.id}>
      <a href={file.url} title={file.name} download><Download size={15} /><strong>{file.name}</strong></a>
      {editable && <button className="icon-button delete-action" type="button" aria-label={"Remove " + file.name} title={"Remove " + file.name}
        onClick={() => remove(file)} disabled={busy}><Trash2 size={15} /></button>}
    </div>)}
    {editable && path && <form className="attachment-form" onSubmit={upload}>
      <input ref={input} type="file" aria-label="Choose attachment" required disabled={busy} />
      <button className="button secondary compact" type="submit" disabled={busy}><Plus size={16} /> {busy ? "Working…" : "Attach file"}</button>
    </form>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </aside>;
}
