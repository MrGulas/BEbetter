import type { CollectionRow } from '@/lib/schema';
import { parseCsvTags } from '@/lib/collection-utils';

export const KNOWLEDGE_TYPES = ['resource', 'idea', 'article', 'tool', 'video'] as const;
export type KnowledgeType = (typeof KNOWLEDGE_TYPES)[number];

export const KNOWLEDGE_TYPE_META: Record<
  KnowledgeType,
  { label: string; badge: string; gradient: string }
> = {
  resource: {
    label: 'Ресурс',
    badge: 'Ресурс',
    gradient: 'from-[#1C1917] via-[#29211B] to-[#111112]',
  },
  video: {
    label: 'Видео / Рилс',
    badge: 'Видео',
    gradient: 'from-[#1B1824] via-[#2D1F33] to-[#111112]',
  },
  idea: {
    label: 'Идея',
    badge: 'Идея',
    gradient: 'from-[#1E1B24] via-[#2B2238] to-[#111112]',
  },
  article: {
    label: 'Статья',
    badge: 'Статья',
    gradient: 'from-[#161F26] via-[#1E2E3A] to-[#111112]',
  },
  tool: {
    label: 'Инструмент',
    badge: 'AI / Tool',
    gradient: 'from-[#17231E] via-[#1E332A] to-[#111112]',
  },
};

export function isKnowledgeItem(row: CollectionRow): boolean {
  const t = (row.collection_type || '').toLowerCase().trim();
  return (KNOWLEDGE_TYPES as readonly string[]).includes(t);
}

export function normalizeKnowledgeType(raw?: string | null): KnowledgeType {
  const t = (raw || '').toLowerCase().trim();
  if (t === 'idea' || t === 'article' || t === 'tool' || t === 'video') return t;
  return 'resource';
}

export function extractDriveFileId(url?: string | null): string | null {
  if (!url) return null;
  const proxyMatch = url.match(/\/api\/media\/([a-zA-Z0-9_-]{8,120})/);
  if (proxyMatch) return proxyMatch[1];
  const driveMatch =
    url.match(/\/file\/d\/([a-zA-Z0-9_-]{8,120})/) ||
    url.match(/[?&]id=([a-zA-Z0-9_-]{8,120})/);
  return driveMatch ? driveMatch[1] : null;
}

export function isVideoMediaItem(row?: Pick<CollectionRow, 'collection_type' | 'cover_url' | 'subtitle'> | null): boolean {
  if (!row) return false;
  if ((row.collection_type || '').toLowerCase() === 'video') return true;
  const url = (row.cover_url || '').toLowerCase();
  if (url.includes('kind=video') || /\.(mp4|mov|webm|m4v)(\?|$)/.test(url)) return true;
  if ((row.subtitle || '').toLowerCase().startsWith('видео')) return true;
  return false;
}

export function getMediaPosterUrl(url?: string | null, sz = 'w1200'): string | null {
  if (!url) return null;
  const driveId = extractDriveFileId(url);
  if (driveId) {
    return `/api/media/${encodeURIComponent(driveId)}?thumb=1&sz=${sz}`;
  }
  return url;
}

export function getDriveViewUrl(url?: string | null): string | null {
  const driveId = extractDriveFileId(url);
  if (!driveId) return null;
  return `https://drive.google.com/file/d/${encodeURIComponent(driveId)}/view`;
}

export function normalizeKnowledgeStatus(
  raw?: string | null
): 'inbox' | 'want' | 'in_progress' | 'done' {
  if (raw === 'inbox' || raw === 'in_progress' || raw === 'done') return raw;
  return 'want';
}

export const KNOWLEDGE_STATUS_META: Record<
  'inbox' | 'want' | 'in_progress' | 'done',
  { label: string; emoji: string; badgeClass: string }
> = {
  inbox: {
    label: 'Не разобрано',
    emoji: '📥',
    badgeClass: 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/30',
  },
  want: {
    label: 'В очереди',
    emoji: '📌',
    badgeClass: 'bg-white/10 text-white/90 ring-1 ring-white/15',
  },
  in_progress: {
    label: 'В процессе',
    emoji: '⚡',
    badgeClass: 'bg-orange-500/20 text-orange-300 ring-1 ring-orange-400/35',
  },
  done: {
    label: 'Внедрено',
    emoji: '✅',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/35',
  },
};

export function getAllItemTags(row: CollectionRow): string[] {
  const merged = [...parseCsvTags(row.category_tags), ...parseCsvTags(row.mood_tags)];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of merged) {
    const k = t.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  }
  return out;
}

/**
 * Extracts a clean 2-3 line plain-text excerpt from markdown without breaking words mid-word.
 */
export function extractCleanExcerpt(md?: string | null, maxLen = 148): string {
  if (!md) return '';
  const cleaned = md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`~>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= maxLen) return cleaned;
  const slice = cleaned.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > maxLen * 0.6 ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[.,;:\-–—]+$/, '')}…`;
}
