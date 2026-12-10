import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowRight, ArrowUpRight, ChevronDown, ChevronUp, Columns3, Download,
  FileText, Link2, Pencil, Plus, Target, X,
} from "lucide-react";
import { authorLabel, type Claim, type Field, type Paper, type Profile, type Relation } from "./model";
import { RelationTag, Tags } from "./review-ui";

export function download(filename: string, contents: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PageHeader({ title, description, actions }: { title: string; description: string; actions: ReactNode }) {
  return <header className="page-heading"><div><h1>{title}</h1><p>{description}</p></div><div className="page-actions">{actions}</div></header>;
}

export function Comparison({ profile, fields, relations, selected, papers, max, editable, onToggle, onProfile, onFields, onOpenPaper, onLibrary }: {
  profile: Profile; fields: Field[]; relations: Map<string, Relation>; selected: Paper[]; papers: Paper[]; max: number; editable: boolean;
  onToggle: (id: string) => void; onProfile: () => void; onFields: () => void;
  onOpenPaper: (id: string) => void; onLibrary: () => void;
}) {
  const [nextPaper, setNextPaper] = useState("");
  const available = papers.filter(paper => !selected.some(item => item.id === paper.id));
  const canAdd = selected.length < max && available.length > 0;
  function exportComparison() {
    const quote = (value: string) => {
      const safe = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    const rows = [
      ["Field", profile.name, ...selected.map(paper => paper.title)],
      ["Year", "", ...selected.map(paper => paper.year?.toString() ?? "")],
      ["Relation category", "", ...selected.map(paper => relations.get(paper.relation)?.label ?? "")],
      ["Tags", "", ...selected.map(paper => paper.tags.join(", "))],
      ...fields.map(field => [field.label, profile.values[field.id] ?? "", ...selected.map(paper => paper.values[field.id] ?? "")]),
    ];
    download("paper-comparison.csv", rows.map(row => row.map(quote).join(",")).join("\r\n"), "text/csv;charset=utf-8");
  }
  return <div className="secondary-page">
    <PageHeader title="Compare papers" description="Compare problem settings, methods, and assumptions against your proposal." actions={<>
      <button type="button" className="button secondary" onClick={exportComparison} disabled={!selected.length}><Download size={16} /> Export CSV</button>
      {editable && <button type="button" className="button secondary" onClick={onFields}>Manage fields</button>}
      <button type="button" className="button primary" onClick={onProfile}>{editable && <Pencil size={16} />}{editable ? "Edit profile" : "Reference profile"}</button>
    </>} />
    <div className="compare-controls">
      <div className="compare-picker"><label htmlFor="compare-select"><Columns3 size={17} /> Comparison papers</label><div>
        <select id="compare-select" value={nextPaper} onChange={e => setNextPaper(e.target.value)} disabled={!canAdd}>
          <option value="">{selected.length >= max ? "Comparison is full" : available.length ? "Choose a paper" : "No more papers"}</option>
          {available.map(paper => <option key={paper.id} value={paper.id}>{(paper.short ? paper.short + " · " : "") + paper.title}</option>)}
        </select>
        <button type="button" className="button secondary" disabled={!canAdd || !available.some(paper => paper.id === nextPaper)} onClick={() => { onToggle(nextPaper); setNextPaper(""); }}><Plus size={16} /> Add</button>
      </div></div>
      <button type="button" className="text-button" onClick={onLibrary}>Open paper library <ArrowRight size={15} /></button>
    </div>
    <div className="compare-card table-wrap" role="region" aria-label="Scrollable comparison" tabIndex={0}
      style={{ "--comparison-columns": selected.length + 1 } as CSSProperties}>
      <table className="matrix" aria-label="Side-by-side comparison">
        <thead><tr>
          <th scope="col"><div className="matrix-field">Review field</div></th>
          <th scope="col" className="reference-cell"><span className="matrix-type"><Target size={16} /> Proposal</span>{profile.name !== "Proposal" && <strong>{profile.name}</strong>}</th>
          {selected.map(paper => <th key={paper.id} scope="col">
            <div className="matrix-paper-top"><RelationTag relation={relations.get(paper.relation)!} /><button className="icon-button" type="button" aria-label={"Remove " + (paper.short || paper.title) + " from comparison"} onClick={() => onToggle(paper.id)}><X size={16} /></button></div>
            <button type="button" className="matrix-paper-name" title={paper.title} onClick={() => onOpenPaper(paper.id)}>{paper.short || paper.title} <ArrowUpRight size={14} /></button>
            <span className="matrix-author">{[authorLabel(paper.authors), paper.year].filter(Boolean).join(" · ")}</span>
          </th>)}
        </tr></thead>
        <tbody>
          {!selected.length && <tr><th scope="row">Selection</th><td className="reference-cell"><span className="empty-value">Add a paper to compare against {profile.name}.</span></td></tr>}
          {fields.filter(field => selected.length || field.profile).map(({ id, label, profile: onProfile, paper: onPaper }) => <tr key={id}>
            <th scope="row">{label}</th>
            <td className="reference-cell">{(onProfile && profile.values[id]) || <span className="empty-value">—</span>}</td>
            {selected.map(paper => <td key={paper.id}>{paper.values[id] || <span className="empty-value">{onPaper ? "Pending review" : "—"}</span>}</td>)}
          </tr>)}
          {!!selected.length && <tr><th scope="row">Tags</th><td className="reference-cell"><span className="empty-value">—</span></td>{selected.map(paper => <td key={paper.id}><Tags tags={paper.tags} /></td>)}</tr>}
        </tbody>
      </table>
    </div>
    {profile.source && <p className="matrix-footnote"><Link2 size={16} /> {profile.source}</p>}
  </div>;
}

export function Positioning({ claims, papers, name, highlight, editable, onAdd, onEdit, onOpenPaper, onInsertClaim, onDrafts, thread }: {
  claims: Claim[]; papers: Paper[]; name: string; highlight?: string; editable: boolean; onAdd: () => void; onEdit: (id: string) => void;
  thread: (id: string) => ReactNode;
  onOpenPaper: (id: string) => void; onInsertClaim: (claim: Claim) => void; onDrafts: () => void;
}) {
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [category, setCategory] = useState("");
  const categories = [...new Set(claims.map(claim => claim.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  useEffect(() => {
    if (!highlight) return;
    setCategory("");
    setCollapsed(current => current.filter(id => id !== highlight));
    requestAnimationFrame(() => document.getElementById("claim-" + highlight)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }, [highlight, claims]);
  return <div className="secondary-page">
    <PageHeader title="Contribution positioning" description={`Track the papers that support each claim about ${name}.`} actions={<>
      <button type="button" className="button secondary" onClick={onDrafts}><FileText size={16} /> Open drafts</button>
      {editable && <button type="button" className="button primary" onClick={onAdd}><Plus size={17} /> Add claim</button>}
    </>} />
    {!claims.length && <div className="empty-state card"><Target size={30} /><h3>No positioning claims yet</h3>
      {editable && <><p>Add a claim and link a paper to document the comparison.</p><button type="button" className="button primary compact" onClick={onAdd}>Add a claim</button></>}</div>}
    {categories.length > 0 && <label className="category-filter"><span>Category</span><select aria-label="Filter claims by category" value={category} onChange={event => setCategory(event.target.value)}>
      <option value="">All categories</option>{categories.map(item => <option key={item}>{item}</option>)}</select></label>}
    <div className="claim-list">{claims.filter(claim => !category || category === claim.category).map(claim => {
      const isCollapsed = collapsed.includes(claim.id);
      const statusColor = claim.status === "Ready to cite" ? "green" : claim.status === "Needs evidence" ? "amber" : "purple";
      return <article key={claim.id} className={"claim-card" + (highlight === claim.id ? " highlighted" : "")} id={"claim-" + claim.id}>
        <div className="claim-top">
          <span className="claim-icon"><Target size={21} /></span>
          <div><div className="claim-title-row"><h2>{claim.title}</h2>{claim.category && <span className="tag">{claim.category}</span>}<span className={"relation-badge " + statusColor}><span />{claim.status}</span></div><p>{claim.statement || "Draft a statement for this claim."}</p></div>
          {editable && <div className="claim-actions"><button className="icon-button" type="button" onClick={() => onInsertClaim(claim)} aria-label={"Insert " + claim.title + " into draft"} title="Insert into draft"><FileText size={16} /></button><button type="button" className="button secondary compact" onClick={() => onEdit(claim.id)}><Pencil size={14} /> Edit</button></div>}
        </div>
        <button type="button" className="evidence-toggle" aria-expanded={!isCollapsed} onClick={() => setCollapsed(current => current.includes(claim.id) ? current.filter(id => id !== claim.id) : [...current, claim.id])}>
          <Link2 size={16} /> {claim.evidence.length} linked {claim.evidence.length === 1 ? "paper" : "papers"} {isCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </button>
        {!isCollapsed && <div className="claim-evidence">{claim.evidence.length ? claim.evidence.map(link => {
          const paper = papers.find(item => item.id === link.paperId);
          if (!paper) return null;
          return <div key={link.paperId} className="evidence-row"><button type="button" title={paper.title} onClick={() => onOpenPaper(paper.id)}>{paper.short || paper.title}<ArrowUpRight size={13} /></button><span className="tag">{link.role}</span><p>{link.note || "Evidence note pending."}</p></div>;
        }) : <p className="evidence-empty">No papers linked yet.</p>}</div>}
        {!isCollapsed && <div className="claim-thread">{thread(claim.id)}</div>}
      </article>;
    })}</div>
  </div>;
}
