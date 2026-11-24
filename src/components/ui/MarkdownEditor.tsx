'use client';

import React, { useRef, useState } from 'react';
import {
  Bold,
  CheckSquare,
  Code,
  Columns2,
  Eye,
  Heading1,
  Heading2,
  Italic,
  List,
  Pencil,
  Quote,
} from 'lucide-react';
import { MarkdownPreview } from './MarkdownPreview';
import { cn } from '@/lib/utils';

type EditorViewMode = 'edit' | 'split' | 'preview';

interface MarkdownEditorProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  minHeightClass?: string;
  defaultMode?: EditorViewMode;
  allowSplit?: boolean;
}

export function MarkdownEditor({
  value,
  onChange,
  placeholder = 'Пишите в Markdown (# Заголовок, **жирный**, - список, - [ ] чекбокс)...',
  minHeightClass = 'min-h-[220px]',
  defaultMode = 'edit',
  allowSplit = false,
}: MarkdownEditorProps) {
  const [mode, setMode] = useState<EditorViewMode>(defaultMode);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const applyFormat = (before: string, after = '', placeholderText = 'текст') => {
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${value && !value.endsWith('\n') ? '\n' : ''}${before}${placeholderText}${after}`);
      return;
    }

    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || placeholderText;
    const next = value.slice(0, start) + before + selected + after + value.slice(end);
    onChange(next);

    requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + before.length;
      el.setSelectionRange(cursorStart, cursorStart + selected.length);
    });
  };

  const applyLinePrefix = (prefix: string) => {
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${value && !value.endsWith('\n') ? '\n' : ''}${prefix}`);
      return;
    }

    const start = el.selectionStart ?? value.length;
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const next = value.slice(0, lineStart) + prefix + value.slice(lineStart);
    onChange(next);

    requestAnimationFrame(() => {
      el.focus();
      const pos = start + prefix.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleToggleCheckbox = (lineIndex: number) => {
    const lines = value.split(/\r?\n/);
    const line = lines[lineIndex];
    if (line === undefined) return;
    if (/^\s*[-*]\s+\[ \]/.test(line)) {
      lines[lineIndex] = line.replace(/\[ \]/, '[x]');
    } else if (/^\s*[-*]\s+\[[xX]\]/.test(line)) {
      lines[lineIndex] = line.replace(/\[[xX]\]/, '[ ]');
    }
    onChange(lines.join('\n'));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      applyFormat('**', '**', 'жирный');
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      applyFormat('*', '*', 'курсив');
    }
  };

  return (
    <div className="flex flex-1 flex-col space-y-2.5">
      {/* Toolbar + Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-subtle px-2.5 py-1.5">
        <div className="flex flex-wrap items-center gap-0.5">
          <button
            type="button"
            onClick={() => applyLinePrefix('# ')}
            title="Заголовок 1"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface hover:text-ink"
          >
            <Heading1 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyLinePrefix('## ')}
            title="Заголовок 2"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface hover:text-ink"
          >
            <Heading2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyFormat('**', '**', 'жирный')}
            title="Жирный (Ctrl+B)"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface hover:text-ink"
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyFormat('*', '*', 'курсив')}
            title="Курсив (Ctrl+I)"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface hover:text-ink"
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyLinePrefix('- ')}
            title="Список"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface hover:text-ink"
          >
            <List className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyLinePrefix('- [ ] ')}
            title="Чек-лист"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface hover:text-ink"
          >
            <CheckSquare className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyLinePrefix('> ')}
            title="Цитата"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface hover:text-ink"
          >
            <Quote className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyFormat('`', '`', 'код')}
            title="Код"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface hover:text-ink"
          >
            <Code className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="inline-flex rounded-xl bg-canvas p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setMode('edit')}
            className={cn(
              'inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium transition-colors',
              mode === 'edit' ? 'bg-surface text-ink shadow-gallery' : 'text-secondary hover:text-ink'
            )}
          >
            <Pencil className="h-3 w-3" />
            <span>Текст</span>
          </button>
          {allowSplit && (
            <button
              type="button"
              onClick={() => setMode('split')}
              className={cn(
                'hidden items-center gap-1 rounded-lg px-2 py-1 font-medium transition-colors lg:inline-flex',
                mode === 'split' ? 'bg-surface text-ink shadow-gallery' : 'text-secondary hover:text-ink'
              )}
            >
              <Columns2 className="h-3 w-3" />
              <span>Сплит</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={cn(
              'inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium transition-colors',
              mode === 'preview' ? 'bg-surface text-ink shadow-gallery' : 'text-secondary hover:text-ink'
            )}
          >
            <Eye className="h-3 w-3" />
            <span>Превью</span>
          </button>
        </div>
      </div>

      {/* Editor / Split / Preview Body — solid theme-safe backgrounds & high-contrast text */}
      {mode === 'edit' && (
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={cn(
            'w-full flex-1 resize-y rounded-2xl border border-hairline bg-canvas p-4 font-mono text-[13.5px] leading-relaxed text-ink caret-accent placeholder:text-muted focus:border-accent focus:outline-none',
            minHeightClass
          )}
        />
      )}

      {mode === 'split' && (
        <div className="grid flex-1 grid-cols-1 gap-3 lg:grid-cols-2">
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className={cn(
              'w-full resize-none rounded-2xl border border-hairline bg-canvas p-4 font-mono text-[13px] leading-relaxed text-ink caret-accent placeholder:text-muted focus:border-accent focus:outline-none',
              minHeightClass
            )}
          />
          <div
            className={cn(
              'overflow-y-auto rounded-2xl border border-hairline bg-canvas p-4',
              minHeightClass
            )}
          >
            <MarkdownPreview
              content={value}
              onToggleCheckbox={handleToggleCheckbox}
            />
          </div>
        </div>
      )}

      {mode === 'preview' && (
        <div
          className={cn(
            'flex-1 overflow-y-auto rounded-2xl border border-hairline bg-canvas p-5',
            minHeightClass
          )}
        >
          <MarkdownPreview
            content={value}
            onToggleCheckbox={handleToggleCheckbox}
          />
        </div>
      )}
    </div>
  );
}
