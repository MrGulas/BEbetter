'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Clock,
  ExternalLink,
  Play,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { useSync } from '@/components/SyncProvider';
import { useWorkTimer } from '@/components/TimerProvider';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import {
  extractCleanExcerpt,
  getAllItemTags,
  isKnowledgeItem,
  normalizeKnowledgeStatus,
} from '@/lib/knowledge-utils';

function extractSourceUrl(subtitle?: string | null, notes?: string | null): string | null {
  const combined = `${subtitle || ''} ${notes || ''}`;
  const m = combined.match(/https?:\/\/[^\s)>"']+/i);
  return m ? m[0] : null;
}

/**
 * Compact "Импульс дня" anti-procrastination widget for the Home Dashboard.
 * Clicking the title or "Изучить" opens a dedicated reader modal for this exact item.
 */
export function DailyImpulseWidget() {
  const collections = useTable('collections');
  const { startTimer } = useWorkTimer();
  const { notify } = useSync();
  const [cursor, setCursor] = useState(0);
  const [readerOpen, setReaderOpen] = useState(false);

  const candidates = useMemo(() => {
    const knowledgeWant = collections.rows.filter(
      (r) => isKnowledgeItem(r) && normalizeKnowledgeStatus(r.status) === 'want'
    );
    const quick = knowledgeWant.filter((r) => (Number(r.duration_min) || 15) <= 15);
    return quick.length > 0 ? quick : knowledgeWant;
  }, [collections.rows]);

  if (candidates.length === 0) {
    return null;
  }

  const item = candidates[cursor % candidates.length];
  const dur = Number(item.duration_min) || 10;
  const excerpt = extractCleanExcerpt(item.notes_md, 110);
  const tags = getAllItemTags(item);
  const firstTag = tags[0];
  const sourceUrl = extractSourceUrl(item.subtitle, item.notes_md);

  const handleStartFocusTimer = () => {
    haptic([10, 20]);
    startTimer({
      project: firstTag || 'База знаний',
      taskId: null,
      taskTitle: item.title,
      goalId: null,
      goalTitle: null,
      notes: item.title,
    });
    void collections.upsert({ ...item, status: 'in_progress' });
    notify(`Таймер фокуса запущен (${dur}м): ${item.title}`, 'success');
  };

  const handleMarkDone = async () => {
    haptic([10, 25]);
    await collections.upsert({ ...item, status: 'done' });
    setReaderOpen(false);
    notify(`Отмечено изученным: ${item.title}`, 'success');
  };

  return (
    <>
      <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-surface p-4 shadow-gallery sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={() => {
            haptic(8);
            setReaderOpen(true);
          }}
          className="flex min-w-0 flex-1 items-start gap-3 text-left transition-opacity hover:opacity-90"
        >
          {item.cover_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.cover_url}
              alt={item.title}
              className="h-12 w-16 shrink-0 rounded-xl border border-white/10 object-cover"
            />
          ) : (
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
              <Sparkles className="h-5 w-5" />
            </span>
          )}

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-accent">
                Импульс дня
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted tabular-nums">
                <Clock className="h-2.5 w-2.5" />
                {dur}м
              </span>
              {firstTag && (
                <span className="rounded bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-secondary">
                  {firstTag}
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-sm font-semibold text-ink hover:underline">
              {item.title}
            </p>
            {excerpt && <p className="mt-0.5 line-clamp-1 text-xs text-muted">{excerpt}</p>}
          </div>
        </button>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              haptic(8);
              setReaderOpen(true);
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg transition-opacity hover:opacity-95"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>Изучить ({dur}м)</span>
          </button>

          {candidates.length > 1 && (
            <button
              type="button"
              onClick={() => {
                haptic(6);
                setCursor((c) => c + 1);
              }}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl bg-subtle px-2.5 py-1.5 text-xs font-medium text-secondary transition-colors hover:text-ink"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Другой</span>
            </button>
          )}

          <Link
            href="/knowledge"
            className="inline-flex items-center whitespace-nowrap rounded-xl px-2 py-1.5 font-mono text-[11px] text-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            Вся база →
          </Link>
        </div>
      </div>

      {/* Dedicated Card Reader Modal for the selected Daily Impulse item */}
      <BottomSheet open={readerOpen} onClose={() => setReaderOpen(false)} maxWidthClass="sm:max-w-xl">
        <div className="flex max-h-[88dvh] flex-col overflow-hidden bg-[#121214] text-white">
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/10 bg-[#0E0E10] px-5 py-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-orange-400">
                <span>Импульс дня</span>
                <span className="text-white/40">•</span>
                <span className="text-white/65">{dur} мин</span>
                {tags.slice(0, 3).map((t) => (
                  <span key={t} className="rounded bg-white/10 px-1.5 py-0.5 normal-case text-white/80">
                    {t}
                  </span>
                ))}
              </div>
              <h2 className="mt-1 text-base font-semibold leading-snug text-white">{item.title}</h2>
            </div>
            <button
              type="button"
              onClick={() => setReaderOpen(false)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white/80 hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-5">
            {item.cover_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={item.cover_url}
                alt={item.title}
                className="max-h-52 w-full rounded-2xl border border-white/10 object-cover"
              />
            )}

            {sourceUrl && (
              <a
                href={sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 font-mono text-xs text-sky-300 hover:bg-sky-500/20"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span className="truncate">{sourceUrl}</span>
              </a>
            )}

            <div className="whitespace-pre-line rounded-2xl border border-white/10 bg-[#0B0B0D] p-4 text-xs leading-relaxed text-white/85">
              {item.notes_md?.trim() || item.subtitle?.trim() || 'Описание пока не добавлено.'}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#0E0E10] px-5 py-3.5">
            <button
              type="button"
              onClick={handleStartFocusTimer}
              className="inline-flex items-center gap-1.5 rounded-pill bg-orange-500 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-400"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>Запустить таймер ({dur}м)</span>
            </button>

            <button
              type="button"
              onClick={() => void handleMarkDone()}
              className="inline-flex items-center gap-1.5 rounded-pill bg-emerald-500/20 px-4 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Отметить изученным</span>
            </button>
          </div>
        </div>
      </BottomSheet>
    </>
  );
}
