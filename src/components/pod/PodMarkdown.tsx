import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { sanitizeExternalHref, type PodCitationSource } from './podAiClient';

interface PodMarkdownProps {
  content: string;
  sources?: PodCitationSource[];
}

const CodeBlock: React.FC<{ code: string; language: string }> = React.memo(({ code, language }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  return (
    <div className="my-1.5 overflow-hidden rounded-lg border border-white/10 bg-[#05080f]">
      <div className="flex items-center justify-between border-b border-white/[0.08] bg-white/[0.03] px-2.5 py-1">
        <span className="font-mono text-[9.5px] uppercase tracking-wider text-zinc-400">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code block"
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
        >
          {copied ? (
            <>
              <Check className="h-2.5 w-2.5 text-emerald-400" strokeWidth={2.2} />
              <span className="text-emerald-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-2.5 w-2.5" strokeWidth={2} />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-2.5 font-mono text-[11px] leading-relaxed text-cyan-100">
        <code>{code}</code>
      </pre>
    </div>
  );
});

/**
 * Pure React inline tokenizer (zero dangerouslySetInnerHTML / zero raw HTML).
 * Supports **bold**, *italic*, `code`, $math$, safe [label](https://...) links,
 * and clickable [n] inline citation references mapped to verified retrieved URLs.
 */
function renderInline(
  text: string,
  keyPrefix: string,
  sourcesByIndex: Map<number, PodCitationSource>
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe =
    /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\$[^$\n]+\$|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\[(\d{1,2})\])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key} className="italic text-zinc-200">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="rounded border border-white/10 bg-white/[0.08] px-1 py-0.5 font-mono text-[11px] text-cyan-200"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('$') && token.endsWith('$')) {
      nodes.push(
        <span
          key={key}
          className="rounded bg-violet-500/12 px-1 py-0.5 font-mono text-[11px] text-violet-200"
        >
          {token.slice(1, -1)}
        </span>
      );
    } else if (match[2] && match[3]) {
      const safeHref = sanitizeExternalHref(match[3]);
      if (safeHref) {
        nodes.push(
          <a
            key={key}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-cyan-400/50 underline-offset-2 text-cyan-300 hover:text-cyan-200"
          >
            {match[2]}
          </a>
        );
      } else {
        nodes.push(match[2]);
      }
    } else if (match[4]) {
      const citeNum = Number(match[4]);
      const source = sourcesByIndex.get(citeNum);
      const safeHref = source ? sanitizeExternalHref(source.url) : null;
      if (source && safeHref) {
        nodes.push(
          <a
            key={key}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            title={`${source.title} (${source.domain})`}
            aria-label={`Source ${citeNum}: ${source.title}`}
            className="mx-0.5 inline-flex items-center rounded border border-cyan-400/35 bg-cyan-500/15 px-1 py-0 text-[9.5px] font-semibold text-cyan-200 align-baseline transition-colors hover:bg-cyan-500/28"
          >
            {citeNum}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(token);
    }

    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(line);
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

export const PodMarkdown: React.FC<PodMarkdownProps> = React.memo(({ content, sources = [] }) => {
  const sourcesByIndex = new Map<number, PodCitationSource>();
  for (const s of sources) {
    sourcesByIndex.set(s.index, s);
  }

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <CodeBlock key={`code-${i}`} code={codeLines.join('\n')} language={language} />
      );
      continue;
    }

    if (trimmed.startsWith('$$')) {
      if (trimmed.endsWith('$$') && trimmed.length > 4) {
        blocks.push(
          <div
            key={`math-${i}`}
            className="my-1.5 overflow-x-auto rounded-lg border border-violet-400/20 bg-violet-500/10 px-2.5 py-1.5 font-mono text-[11px] text-violet-100"
          >
            {trimmed.slice(2, -2).trim()}
          </div>
        );
        i += 1;
        continue;
      }
      const mathLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().endsWith('$$')) {
        mathLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) {
        const last = lines[i].trim().slice(0, -2).trim();
        if (last) mathLines.push(last);
        i += 1;
      }
      blocks.push(
        <div
          key={`mathb-${i}`}
          className="my-1.5 overflow-x-auto rounded-lg border border-violet-400/20 bg-violet-500/10 px-2.5 py-1.5 font-mono text-[11px] text-violet-100"
        >
          {mathLines.join('\n')}
        </div>
      );
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-2 border-white/10" />);
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const cls =
        level === 1
          ? 'mt-1.5 mb-1 text-[13px] font-bold text-white'
          : level === 2
            ? 'mt-1.5 mb-0.5 text-[12.5px] font-semibold text-cyan-100'
            : 'mt-1 mb-0.5 text-xs font-semibold text-zinc-100';
      blocks.push(
        <div key={`h-${i}`} className={cls}>
          {renderInline(text, `h-${i}`, sourcesByIndex)}
        </div>
      );
      i += 1;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="my-1 border-l-2 border-cyan-400/50 pl-2.5 text-[11.5px] text-zinc-300"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx} className={idx > 0 ? 'mt-0.5' : ''}>
              {renderInline(ql, `bq-${i}-${idx}`, sourcesByIndex)}
            </p>
          ))}
        </blockquote>
      );
      continue;
    }

    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="my-1.5 overflow-x-auto rounded-lg border border-white/10">
          <table className="w-full border-collapse text-left text-[10.5px]">
            <thead className="bg-white/[0.06] text-zinc-200">
              <tr>
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="border-b border-white/10 px-2 py-1 font-semibold whitespace-nowrap">
                    {renderInline(h, `th-${i}-${hIdx}`, sourcesByIndex)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="border-b border-white/[0.06] last:border-b-0">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-2 py-1 text-zinc-300 align-top">
                      {renderInline(row[cIdx] ?? '', `td-${i}-${rIdx}-${cIdx}`, sourcesByIndex)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-1 list-disc space-y-0.5 pl-4 text-zinc-100">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ul-${i}-${idx}`, sourcesByIndex)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-1 list-decimal space-y-0.5 pl-4 text-zinc-100">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ol-${i}-${idx}`, sourcesByIndex)}</li>
          ))}
        </ol>
      );
      continue;
    }

    const paraLines: string[] = [trimmed];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('$$') &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('>') &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }

    blocks.push(
      <p key={`p-${i}`} className="my-1 first:mt-0 last:mb-0 whitespace-pre-wrap break-words">
        {paraLines.map((pl, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(pl, `p-${i}-${idx}`, sourcesByIndex)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className="space-y-0.5 text-xs leading-relaxed break-words">{blocks}</div>;
});
