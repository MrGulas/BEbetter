import type { TaskRow, TimeLogRow } from './schema';

export interface TaskSubtask {
  id: string;
  text: string;
  done: boolean;
}

export function parseSubtasks(raw?: string | null): TaskSubtask[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => ({
        id: typeof item.id === 'string' && item.id ? item.id : `sub-${idx}-${Date.now()}`,
        text: typeof item.text === 'string' ? item.text : String(item.title ?? ''),
        done: Boolean(item.done),
      }))
      .filter((s) => s.text.trim().length > 0);
  } catch {
    return [];
  }
}

export function stringifySubtasks(subtasks: TaskSubtask[]): string {
  return JSON.stringify(subtasks);
}

export function getSubtaskStats(raw?: string | null): { done: number; total: number } {
  const list = parseSubtasks(raw);
  const done = list.filter((s) => s.done).length;
  return { done, total: list.length };
}

export function getTaskActualMinutes(task: TaskRow, timeLogs: TimeLogRow[]): number {
  const fromLogs = timeLogs
    .filter((l) => l.task_id === task.id)
    .reduce((acc, l) => acc + (Number(l.duration_min) || 0), 0);
  const stored = Number(task.total_min) || 0;
  return Math.max(fromLogs, stored);
}
