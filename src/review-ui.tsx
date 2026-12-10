import { cloneElement, useEffect, useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, Check, Columns3, FileText, Palette, Pencil, Plus, Trash2, X } from "lucide-react";
import { citationKey, labelKey, newId, profileSchema, evidenceRoles, claimSchema, claimStatuses, type Claim, type Field as ReviewField, type Paper, type Profile, type Relation } from "./model";
import { doiUrl } from "./metadata";

export function RelationTag({ relation }: { relation: Relation }) {
  const { label, color } = relation;
  return <span className={"relation-badge " + color}><span />{label}</span>;
}

export function Tags({ tags, limit = tags.length }: { tags: string[]; limit?: number }) {
  return tags.length ? <span className="tag-list">{tags.slice(0, limit).map(tag => <span className="tag" key={tag}>{tag}</span>)}{tags.length > limit && <span className="tag-more" title={tags.slice(limit).join(", ")}>+{tags.length - limit}</span>}</span> : <span className="empty-value">—</span>;
}

export function EditorPage({ title, subtitle, backLabel, busy, dirty, onClose, children }: {
  title: string; subtitle?: string; backLabel: string; busy?: boolean; dirty?: boolean; onClose: () => void; children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  useEffect(() => { heading.current?.focus(); }, []);
  return <section className="paper-editor" aria-labelledby={titleId}>
    <header className="paper-editor-heading"><div>
      <button type="button" className="text-button" disabled={busy} onClick={onClose}><ArrowLeft size={16} /> {backLabel}</button>
      <h1 ref={heading} id={titleId} tabIndex={-1}>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
    </div>{dirty && <span className="membership-label">Unsaved changes</span>}</header>
    {children}
  </section>;
}

export function useReportDirty(dirty: boolean, onDirty: (dirty: boolean) => void) {
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
}

export function Field({ label, help, children, wide }: {
  label: string; help?: string; children: ReactElement<{ "aria-labelledby"?: string; "aria-describedby"?: string }>; wide?: boolean;
}) {
  const id = useId();
  return <label className={wide ? "field full" : "field"}><span id={id}>{label}</span>
    {cloneElement(children, { "aria-labelledby": id, "aria-describedby": help ? id + "-help" : undefined })}
    {help && <small id={id + "-help"}>{help}</small>}</label>;
}

export function ErrorNotice({ message }: { message: string }) {
  return message ? <p role="alert" className="form-error">{message}</p> : null;
}

export function PaperDetails({ paper, fields, relation, claims, selected, onEdit, onToggle, onClaim, onClose, backLabel, children }: {
  paper: Paper; fields: ReviewField[]; relation: Relation; claims: Claim[]; selected: boolean; onEdit?: () => void; onToggle: () => void; onClaim: (id: string) => void; onClose: () => void; backLabel: string; children: ReactNode;
}) {
  const links = claims.flatMap(claim => claim.evidence.filter(item => item.paperId === paper.id).map(item => ({ claim, item })));
  return <EditorPage title={paper.title} onClose={onClose} backLabel={backLabel}>
    <div className="card paper-details">
      <div className="detail-top"><span className="paper-glyph large"><FileText size={23} /></span><RelationTag relation={relation} /></div>
      <p className="detail-byline">{[paper.authors.replace(/\s+and\s+/g, "; "), paper.year, paper.venue].filter(Boolean).join(" · ")}</p>
      <Tags tags={paper.tags} />
      <div className="detail-actions">
        {onEdit && <button type="button" className="button primary compact" onClick={onEdit}><Pencil size={15} /> Edit paper</button>}
        {paper.url && <a className="button secondary compact" href={paper.url} target="_blank" rel="noreferrer">Open source <ArrowUpRight size={15} /></a>}
        <button type="button" className={selected ? "button secondary compact is-selected" : "button secondary compact"} onClick={onToggle}>{selected ? <Check size={15} /> : <Columns3 size={15} />}{selected ? "In comparison" : "Add to comparison"}</button>
      </div>
      {paper.doi && <p className="paper-doi">DOI: <a href={doiUrl(paper.doi)} target="_blank" rel="noreferrer">{paper.doi} <ArrowUpRight size={13} /></a></p>}
      <dl className="paper-facts">{fields.filter(field => field.paper).map(({ id, label }) => <div key={id} className={id === "difference" ? "difference" : ""}>
        <dt>{label}</dt><dd>{paper.values[id] || <span className="empty-value">Pending review</span>}</dd>
      </div>)}</dl>
      <section className="linked-details">
        <h4>Linked claims</h4>
        {links.length ? links.map(({ claim, item }) => <button type="button" className="linked-claim" key={claim.id} onClick={() => onClaim(claim.id)}>
          <div><strong>{claim.title}</strong><span>{item.role}</span></div><ArrowUpRight size={16} />
        </button>) : <p>No linked claims yet.</p>}
        <div className="citation-key"><span>Citation key</span><code>{citationKey(paper)}</code></div>
        {paper.bibtex && <details className="citation-detail"><summary>BibTeX entry</summary><pre>{paper.bibtex}</pre></details>}
      </section>
      {children}
    </div>
  </EditorPage>;
}

export function ProfileForm({ profile, fields, backLabel, onClose, onSave, onDirty }: {
  profile: Profile; fields: ReviewField[]; backLabel: string; onClose: () => void; onSave?: (profile: Profile, addedFields: ReviewField[]) => Promise<string>; onDirty: (dirty: boolean) => void;
}) {
  const [draft, setDraft] = useState(profile);
  const [addedFields, setAddedFields] = useState<ReviewField[]>([]);
  const [fieldLabel, setFieldLabel] = useState("");
  const allFields = [...fields, ...addedFields];
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = JSON.stringify(draft) !== JSON.stringify(profile) || addedFields.length > 0 || Boolean(fieldLabel.trim());
  useReportDirty(dirty, onDirty);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onSave) return;
    const parsed = profileSchema.safeParse(draft);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setSaving(true);
    setError(await onSave(parsed.data, addedFields));
    setSaving(false);
  }
  function addField() {
    const label = fieldLabel.trim();
    if (!label) return;
    if (allFields.some(item => labelKey(item.label) === labelKey(label))) { setError("A review field already uses that name."); return; }
    setAddedFields([...addedFields, { id: newId(), label, description: "", paper: false, profile: true }]);
    setFieldLabel("");
    setError("");
  }
  return <EditorPage title="Reference Profile" subtitle="Your proposal appears alongside the papers in the comparison." backLabel={backLabel} busy={saving} dirty={dirty} onClose={onClose}>
    <form className="card" onSubmit={save}>
      <fieldset className="paper-editor-fields form-content" disabled={saving}>
        <div className="form-grid">
          <Field label="Proposal name" wide><input required maxLength={130} readOnly={!onSave} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></Field>
          {allFields.filter(field => field.profile).map(({ id, label, description }) => <Field key={id} label={label}><textarea rows={3} maxLength={12000} placeholder={onSave ? description : "—"} readOnly={!onSave} value={draft.values[id] ?? ""}
            onChange={e => setDraft({ ...draft, values: { ...draft.values, [id]: e.target.value } })} /></Field>)}
          {onSave && <div className="inline-field full profile-add"><Field label="New profile field"><input maxLength={75} value={fieldLabel} placeholder="e.g. Unit of analysis"
            onChange={event => setFieldLabel(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); addField(); } }} /></Field>
            <button type="button" className="button secondary compact" disabled={!fieldLabel.trim() || saving} onClick={addField}><Plus size={15} /> Add field</button></div>}
          <Field label="Source note" wide><textarea rows={2} maxLength={12000} readOnly={!onSave} value={draft.source} onChange={e => setDraft({ ...draft, source: e.target.value })} /></Field>
        </div>
      </fieldset>
      {onSave && <footer className="form-actions paper-editor-footer"><ErrorNotice message={error} /><button className="button secondary" type="button" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" className="button primary" disabled={saving}>{saving ? "Saving…" : "Save profile"}</button></footer>
      }
    </form>
  </EditorPage>;
}

export function ClaimForm({ claim, papers, backLabel, onClose, onSave, onDelete, onDirty }: {
  claim?: Claim; papers: Paper[]; backLabel: string; onClose: () => void; onSave: (claim: Claim) => Promise<string>;
  onDelete: (id: string) => Promise<string>; onDirty: (dirty: boolean) => void;
}) {
  const [initial] = useState<Claim>(() => claim ?? { id: newId(), title: "", category: "", statement: "", status: "Draft", evidence: [] });
  const [draft, setDraft] = useState(initial);
  const [paperId, setPaperId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deletePrompt, setDeletePrompt] = useState(false);
  const available = papers.filter(paper => !draft.evidence.some(link => link.paperId === paper.id));
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft) || Boolean(paperId);
  useReportDirty(dirty, onDirty);
  function addLink() {
    if (!available.some(paper => paper.id === paperId)) return;
    setDraft({ ...draft, evidence: [...draft.evidence, { paperId, role: "Closest comparator", note: "" }] });
    setPaperId("");
  }
  function editLink(id: string, updates: Partial<Claim["evidence"][number]>) {
    setDraft(current => ({ ...current, evidence: current.evidence.map(link => link.paperId === id ? { ...link, ...updates } : link) }));
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = claimSchema.safeParse(draft);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setSaving(true);
    setError(await onSave(parsed.data));
    setSaving(false);
  }
  async function remove() {
    if (!claim) return;
    setSaving(true);
    setError(await onDelete(claim.id));
    setSaving(false);
  }
  return <EditorPage title={claim ? "Edit claim" : "Add a claim"} subtitle="Connect a positioning statement to the papers that support or qualify it." backLabel={backLabel} busy={saving} dirty={dirty} onClose={onClose}>
    <form className="card" onSubmit={save}>
      <fieldset className="paper-editor-fields form-content" disabled={saving}>
        <div className="form-grid">
          <Field label="Claim title" wide><input required maxLength={160} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="What contribution are you positioning?" /></Field>
          <Field label="Category"><input maxLength={75} placeholder="e.g. Evaluation or Theory" value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })} /></Field>
          <Field label="Status"><select value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value as Claim["status"] })}>{claimStatuses.map(status => <option key={status}>{status}</option>)}</select></Field>
          <Field label="Statement" wide><textarea rows={4} maxLength={12000} value={draft.statement} onChange={e => setDraft({ ...draft, statement: e.target.value })} placeholder="State the contribution and the scope of the comparison." /></Field>
        </div>
        <h3 className="form-heading">Paper evidence</h3>
        <div className="evidence-picker"><select aria-label="Paper to link" value={paperId} onChange={e => setPaperId(e.target.value)}>
          <option value="">Choose a paper</option>{available.map(paper => <option key={paper.id} value={paper.id}>{paper.short || paper.title}</option>)}
        </select><button className="button secondary" type="button" onClick={addLink} disabled={!paperId}><Plus size={16} /> Link paper</button></div>
        {draft.evidence.map(link => {
          const paper = papers.find(item => item.id === link.paperId);
          return <div className="evidence-edit" key={link.paperId}>
            <div className="evidence-edit-title"><strong title={paper?.title}>{paper?.short || paper?.title}</strong><button type="button" className="icon-button" aria-label={"Remove " + (paper?.short || "paper")} onClick={() => setDraft({ ...draft, evidence: draft.evidence.filter(item => item.paperId !== link.paperId) })}><X size={16} /></button></div>
            <Field label="How this paper is used"><select value={link.role} onChange={e => editLink(link.paperId, { role: e.target.value as typeof link.role })}>{evidenceRoles.map(role => <option key={role}>{role}</option>)}</select></Field>
            <Field label="Evidence note"><textarea rows={2} maxLength={12000} value={link.note} onChange={e => editLink(link.paperId, { note: e.target.value })} /></Field>
          </div>;
        })}
        {deletePrompt && <div className="delete-prompt"><strong>Delete this claim?</strong><p>The linked papers will stay in your library.</p><button type="button" className="button danger compact" disabled={saving} onClick={remove}>Delete claim</button><button type="button" className="button secondary compact" onClick={() => setDeletePrompt(false)}>Keep claim</button></div>}
      </fieldset>
      <footer className="form-actions paper-editor-footer"><ErrorNotice message={error} />
        {claim && <button type="button" className="icon-button delete-action" aria-label="Delete claim" title="Delete claim" onClick={() => setDeletePrompt(true)} disabled={saving}><Trash2 size={17} /></button>}
        <button className="button secondary" type="button" onClick={onClose} disabled={saving}>Cancel</button>
        <button className="button primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save claim"}</button>
      </footer>
    </form>
  </EditorPage>;
}


const themes = {
  Light: { lavender: "Lavender", paper: "Paper", sage: "Sage", ocean: "Ocean", rose: "Rose" },
  Dark: { midnight: "Midnight", forest: "Forest", graphite: "Graphite", navy: "Navy", ember: "Ember" },
};

export function ThemeControl() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || "lavender");
  return <label className="theme-control" title="Color theme"><Palette size={17} />
    <select aria-label="Color theme" value={theme} onChange={event => {
      const value = event.target.value;
      document.documentElement.dataset.theme = value;
      setTheme(value);
      try { localStorage.setItem("literature-desk-theme", value); } catch { /* Keep the selection for this visit. */ }
    }}>{Object.entries(themes).map(([group, variants]) => <optgroup key={group} label={group}>
      {Object.entries(variants).map(([value, name]) => <option value={value} key={value}>{name}</option>)}</optgroup>)}</select>
  </label>;
}
