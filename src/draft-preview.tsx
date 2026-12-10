import { useEffect, useRef } from "react";
import katex from "katex";
import { authorLabel, type Paper } from "./model";

export const citePattern = String.raw`\\cite\w*(?:\[[^\]]*\]){0,2}\{([^}]+)\}`;
const piecePattern = new RegExp(String.raw`(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|(?<!\\)\$[^\n$]+?\$|` + citePattern.replace("([^}]+)", "[^}]+") + ")", "g");

export function DraftPreview({ value, papers }: { value: string; papers: Map<string, Paper> }) {
  function plain(text: string) {
    return text.replace(/\\(?:textit|textbf|emph)\{([^}]+)\}/g, "$1").replace(/~+/g, " ")
      .replaceAll("---", "—").replaceAll("--", "–").replace(/\\([%&#_$])/g, "$1");
  }
  return <div className="draft-preview" aria-label="Readable draft preview">
    {value.trim() ? value.trim().split(/\n\s*\n/).map((part, index) => {
      const heading = part.match(/^\\(section|subsection|subsubsection|paragraph)\*?\{([^}]+)\}\s*/);
      const body = (heading ? part.slice(heading[0].length) : part).replace(/\s*\n\s*/g, " ");
      const content = body.split(piecePattern).map((text, inner) => {
        const citation = text.match(new RegExp("^" + citePattern + "$"));
        if (citation) {
          const labels = citation[1].split(",").map(key => {
            const paper = papers.get(key.trim());
            return paper ? [authorLabel(paper.authors) || paper.short || paper.title, paper.year].filter(Boolean).join(", ") : key.trim();
          });
          return <span className="inline-citation" key={inner}>({labels.join("; ")})</span>;
        }
        if (text.startsWith("$$") && text.endsWith("$$") || text.startsWith("\\[") && text.endsWith("\\]")) {
          return <MathPart key={inner} value={text.slice(2, -2)} display />;
        }
        if (text.startsWith("\\(") && text.endsWith("\\)")) return <MathPart key={inner} value={text.slice(2, -2)} />;
        if (text.startsWith("$") && text.endsWith("$") && text.length > 2) return <MathPart key={inner} value={text.slice(1, -1)} />;
        return plain(text);
      });
      return <div key={index}>{heading && (heading[1] === "section" ? <h2>{plain(heading[2])}</h2> : <h3>{plain(heading[2])}</h3>)}{body && <p>{content}</p>}</div>;
    }) : <p className="empty-value">Write in the LaTeX editor to preview your draft.</p>}
  </div>;
}

function MathPart({ value, display = false }: { value: string; display?: boolean }) {
  const element = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!element.current) return;
    try {
      katex.render(value, element.current, { displayMode: display, throwOnError: false, trust: false, maxSize: 15, maxExpand: 120 });
    } catch {
      element.current.textContent = value;
    }
  }, [value, display]);
  return <span className={display ? "display-math" : undefined} ref={element} />;
}
