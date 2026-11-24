'use client';

import React from 'react';
import { cn } from '@/lib/utils';

interface MarkdownPreviewProps {
  content: string;
  className?: string;
  emptyText?: string;
  onToggleCheckbox?: (lineIndex: number) => void;
}

function renderInline(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex =
    /(\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`|\*[^*]+\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const full = match[0];
    if (full.startsWith('**') && full.endsWith('**')) {
      tokens.push(
        <strong key={key++} className="font-semibold text-ink">
          {full.slice(2, -2)}
        </strong>
      );
    } else if (full.startsWith('~~') && full.endsWith('~~')) {
      tokens.push(
        <del key={key++} className="text-muted line-through">
          {full.slice(2, -2)}
        </del>
      );
    } else if (full.startsWith('`') && full.endsWith('`')) {
      tokens.push(
        <code
          key={key++}
          className="rounded-md bg-subtle px-1.5 py-0.5 font-mono text-[0.85em] text-ink"
        >
          {full.slice(1, -1)}
        </code>
      );
    } else if (full.startsWith('*') && full.endsWith('*')) {
      tokens.push(
        <em key={key++} className="italic">
          {full.slice(1, -1)}
        </em>
      );
    } else if (match[2] && match[3]) {
      tokens.push(
        <a
          key={key++}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent underline underline-offset-2 hover:opacity-80"
        >
          {match[2]}
        </a>
      );
    }
    lastIndex = match.index + full.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

export function MarkdownPreview({
  content,
  className,
  emptyText = 'Пока пусто. Начните писать в редакторе…',
  onToggleCheckbox,
}: MarkdownPreviewProps) {
  const trimmed = (content || '').trim();
  if (!trimmed) {
    return <p className="text-sm italic text-muted">{emptyText}</p>;
  }

  const lines = content.split(/\r?\n/);
  const nodes: React.ReactNode[] = [];
  let inCodeBlock = false;
  let codeLines: string[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];

    if (line.trim().startsWith('```')) {
      if (inCodeBlock) {
        nodes.push(
          <pre
            key={`code-${idx}`}
            className="overflow-x-auto rounded-xl bg-subtle p-3 font-mono text-xs leading-relaxed text-ink"
          >
            <code>{codeLines.join('\n')}</code>
          </pre>
        );
        codeLines = [];
        inCodeBlock = false;
      } else {
        inCodeBlock = true;
        codeLines = [];
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    if (!line.trim()) {
      nodes.push(<div key={idx} className="h-2" />);
      continue;
    }
    if (/^---+$/.test(line.trim())) {
      nodes.push(<hr key={idx} className="my-3 border-subtle" />);
      continue;
    }
    if (line.startsWith('### ')) {
      nodes.push(
        <h3 key={idx} className="pt-2 text-sm font-semibold tracking-tight text-ink">
          {renderInline(line.slice(4))}
        </h3>
      );
      continue;
    }
    if (line.startsWith('## ')) {
      nodes.push(
        <h2 key={idx} className="pt-2.5 text-base font-semibold tracking-tight text-ink">
          {renderInline(line.slice(3))}
        </h2>
      );
      continue;
    }
    if (line.startsWith('# ')) {
      nodes.push(
        <h1 key={idx} className="pt-2 text-xl font-semibold tracking-tight text-ink">
          {renderInline(line.slice(2))}
        </h1>
      );
      continue;
    }
    if (line.startsWith('> ')) {
      nodes.push(
        <blockquote
          key={idx}
          className="border-l-2 border-accent pl-3 text-secondary italic"
        >
          {renderInline(line.slice(2))}
        </blockquote>
      );
      continue;
    }

    const checkboxMatch = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/);
    if (checkboxMatch) {
      const checked = checkboxMatch[1].toLowerCase() === 'x';
      nodes.push(
        <div key={idx} className="flex items-start gap-2.5 pl-0.5">
          <button
            type="button"
            disabled={!onToggleCheckbox}
            onClick={() => onToggleCheckbox?.(idx)}
            className={cn(
              'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] transition-colors',
              checked
                ? 'border-accent bg-accent text-accent-fg'
                : 'border-muted bg-transparent text-transparent',
              onToggleCheckbox && 'cursor-pointer hover:border-ink'
            )}
          >
            ✓
          </button>
          <span className={cn(checked ? 'text-muted line-through' : 'text-ink')}>
            {renderInline(checkboxMatch[2])}
          </span>
        </div>
      );
      continue;
    }

    const bulletMatch = line.match(/^\s*[-*]\s+(.*)$/);
    if (bulletMatch) {
      nodes.push(
        <div key={idx} className="flex items-start gap-2 pl-1 text-ink">
          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
          <span>{renderInline(bulletMatch[1])}</span>
        </div>
      );
      continue;
    }

    const orderedMatch = line.match(/^\s*(\d+)\.\s+(.*)$/);
    if (orderedMatch) {
      nodes.push(
        <div key={idx} className="flex items-start gap-2 pl-1 text-ink">
          <span className="font-mono text-xs text-muted">{orderedMatch[1]}.</span>
          <span>{renderInline(orderedMatch[2])}</span>
        </div>
      );
      continue;
    }

    nodes.push(
      <p key={idx} className="text-ink">
        {renderInline(line)}
      </p>
    );
  }

  if (inCodeBlock && codeLines.length > 0) {
    nodes.push(
      <pre
        key="code-unclosed"
        className="overflow-x-auto rounded-xl bg-subtle p-3 font-mono text-xs leading-relaxed text-ink"
      >
        <code>{codeLines.join('\n')}</code>
      </pre>
    );
  }

  return <div className={cn('space-y-2 text-sm leading-relaxed text-ink', className)}>{nodes}</div>;
}
