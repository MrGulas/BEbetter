'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  Film,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { useSync } from '@/components/SyncProvider';
import { haptic } from '@/lib/haptics';
import { refreshAllActiveTables } from '@/lib/offline-store';
import { cn } from '@/lib/utils';

interface QueuedMediaFile {
  id: string;
  file: File;
  isVideo: boolean;
  sizeLabel: string;
  status: 'queued' | 'uploading' | 'done' | 'error';
  error?: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

interface KnowledgeUploadModalProps {
  open: boolean;
  onClose: () => void;
  onOpenTriage?: () => void;
}

export function KnowledgeUploadModal({
  open,
  onClose,
  onOpenTriage,
}: KnowledgeUploadModalProps) {
  const { notify } = useSync();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [queue, setQueue] = useState<QueuedMediaFile[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [tags, setTags] = useState('');
  const [targetStatus, setTargetStatus] = useState<'inbox' | 'want'>('inbox');

  const addFiles = useCallback((files: FileList | File[]) => {
    const list = Array.from(files).filter(
      (f) => f.type.startsWith('image/') || f.type.startsWith('video/') || /\.(png|jpe?g|webp|gif|mp4|mov|webm|m4v)$/i.test(f.name)
    );
    if (list.length === 0) return;
    haptic(8);
    setQueue((prev) => [
      ...prev,
      ...list.map((file) => ({
        id: crypto.randomUUID(),
        file,
        isVideo: file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name),
        sizeLabel: formatBytes(file.size),
        status: 'queued' as const,
      })),
    ]);
  }, []);

  // Global Ctrl+V / Cmd+V screenshot paste while modal is open
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f && (f.type.startsWith('image/') || f.type.startsWith('video/'))) {
            pastedFiles.push(f);
          }
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        addFiles(pastedFiles);
        notify(`Вставлено из буфера: ${pastedFiles.length} файл(ов)`, 'success');
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFiles, notify, open]);

  const handleStartUpload = async () => {
    const pending = queue.filter((q) => q.status === 'queued' || q.status === 'error');
    if (pending.length === 0 || uploading) return;

    setUploading(true);
    let uploadedCount = 0;

    for (let i = 0; i < pending.length; i++) {
      const item = pending[i];
      setCurrentIdx(i + 1);
      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', error: undefined } : q))
      );

      try {
        const fd = new FormData();
        fd.append('file', item.file);
        fd.append('status', targetStatus);
        if (tags.trim()) fd.append('category_tags', tags.trim());

        const res = await fetch('/api/knowledge/upload', {
          method: 'POST',
          body: fd,
        });
        const json = (await res.json()) as { ok?: boolean; error?: string };

        if (!res.ok || !json.ok) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }

        uploadedCount += 1;
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'done' } : q))
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: msg } : q))
        );
        notify(`Ошибка загрузки ${item.file.name}: ${msg}`, 'error');
      }
    }

    setUploading(false);
    setCurrentIdx(0);

    if (uploadedCount > 0) {
      haptic([10, 25]);
      await refreshAllActiveTables();
      notify(`Загружено на Google Drive: ${uploadedCount} из ${pending.length}`, 'success');
    }
  };

  const totalCount = queue.length;
  const doneCount = queue.filter((q) => q.status === 'done').length;
  const pendingCount = queue.filter((q) => q.status === 'queued' || q.status === 'error').length;
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        if (!uploading) onClose();
      }}
      maxWidthClass="sm:max-w-xl"
    >
      <div className="space-y-4 p-6">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-ink">Загрузить медиа в Базу знаний</h3>
            <p className="mt-0.5 text-xs text-muted">
              Скриншоты и рилсы сохраняются в Google Drive → <code className="font-mono">Knowledge_Media</code>
            </p>
          </div>
          {!uploading && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-subtle text-muted hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Drag & Drop + Click + Ctrl+V Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files?.length) {
              addFiles(e.dataTransfer.files);
            }
          }}
          onClick={() => fileInputRef.current?.click()}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-7 text-center transition-colors',
            dragOver
              ? 'border-accent bg-accent/10'
              : 'border-hairline bg-canvas hover:border-accent/50 hover:bg-subtle/40'
          )}
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent/15 text-accent">
            <Upload className="h-5 w-5" />
          </span>
          <p className="mt-3 text-sm font-medium text-ink">
            Перетащите файлы или нажмите для выбора
          </p>
          <p className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-muted">
            <ClipboardPaste className="h-3.5 w-3.5 text-accent" />
            <span>PNG, JPG, WEBP, MP4, MOV · можно вставить по Ctrl+V</span>
          </p>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*"
            onChange={(e) => {
              if (e.target.files?.length) {
                addFiles(e.target.files);
                e.target.value = '';
              }
            }}
            className="hidden"
          />
        </div>

        {/* Optional batch metadata */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <input
            type="text"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="Теги для пачки (опционально: AI, UI/UX…)"
            disabled={uploading}
            className="rounded-xl bg-subtle px-3 py-2 text-xs text-ink placeholder:text-muted focus:outline-none"
          />
          <select
            value={targetStatus}
            onChange={(e) => setTargetStatus(e.target.value as 'inbox' | 'want')}
            disabled={uploading}
            className="rounded-xl bg-subtle px-3 py-2 text-xs text-ink focus:outline-none"
          >
            <option value="inbox">📥 Во входящие (разобрать в Triage)</option>
            <option value="want">📌 Сразу в очередь изучения</option>
          </select>
        </div>

        {/* File Queue & Progress */}
        {queue.length > 0 && (
          <div className="space-y-2.5">
            {uploading && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[11px] text-secondary">
                  <span>
                    Загрузка {currentIdx} из {pendingCount + doneCount} на Google Drive…
                  </span>
                  <span className="tabular-nums">{progressPct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-300"
                    style={{ width: `${Math.max(8, progressPct)}%` }}
                  />
                </div>
              </div>
            )}

            <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
              {queue.map((q) => (
                <li
                  key={q.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-canvas px-3 py-2 text-xs ring-1 ring-hairline"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {q.isVideo ? (
                      <Film className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                    ) : (
                      <ImageIcon className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                    )}
                    <span className="truncate font-medium text-ink">{q.file.name}</span>
                    <span className="shrink-0 font-mono text-[10px] text-muted">{q.sizeLabel}</span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {q.status === 'uploading' && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                    )}
                    {q.status === 'done' && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                    {q.status === 'error' && (
                      <span title={q.error}>
                        <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                      </span>
                    )}
                    {!uploading && q.status !== 'done' && (
                      <button
                        type="button"
                        onClick={() => setQueue((prev) => prev.filter((x) => x.id !== q.id))}
                        className="text-muted hover:text-ink"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {queue.length > 0 && !uploading ? (
            <button
              type="button"
              onClick={() => setQueue([])}
              className="text-xs text-muted hover:text-ink"
            >
              Очистить список
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            {doneCount > 0 && pendingCount === 0 && onOpenTriage && targetStatus === 'inbox' && (
              <button
                type="button"
                onClick={() => {
                  setQueue([]);
                  onClose();
                  onOpenTriage();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500/20 px-4 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/30"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Разобрать в Triage</span>
              </button>
            )}

            <button
              type="button"
              disabled={uploading || pendingCount === 0}
              onClick={() => void handleStartUpload()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-5 py-2 text-xs font-semibold text-accent-fg transition-opacity hover:opacity-95 disabled:opacity-50"
            >
              {uploading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Загрузка…</span>
                </>
              ) : (
                <>
                  <Upload className="h-3.5 w-3.5" />
                  <span>Загрузить ({pendingCount})</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </BottomSheet>
  );
}
