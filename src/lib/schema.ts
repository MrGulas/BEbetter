export const OWNER_USER_ID = 'owner' as const;

export const TABLE_NAMES = [
  'goals',
  'tasks',
  'daily_log',
  'inbox',
  'time_logs',
  'workouts',
  'polar_health',
  'gear',
  'trips',
  'trip_expenses',
  'finances',
  'tea',
  'recipes',
  'notes',
  'ui_settings',
  'collections',
  'business_units',
  'experiments',
  'leads',
] as const;

export type TableName = (typeof TABLE_NAMES)[number];

export interface TableSchemaConfig {
  primaryKey: string;
  hasUserId: boolean;
  defaultOrderBy: string;
  columns: readonly string[];
  numericColumns: readonly string[];
}

export const TABLE_SCHEMAS: Record<TableName, TableSchemaConfig> = {
  goals: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'quarter DESC, title ASC',
    columns: [
      'id',
      'user_id',
      'title',
      'quarter',
      'status',
      'progress',
      'notes',
      'deadline',
      'progress_mode',
      'current_value',
      'target_value',
      'unit',
    ],
    numericColumns: ['progress', 'current_value', 'target_value'],
  },
  tasks: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'due_date ASC, title ASC',
    columns: [
      'id',
      'user_id',
      'goal_id',
      'project',
      'title',
      'status',
      'priority',
      'due_date',
      'total_min',
      'description_md',
      'subtasks_json',
      'est_min',
    ],
    numericColumns: ['total_min', 'est_min'],
  },
  daily_log: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'date DESC, start_time DESC',
    columns: ['id', 'user_id', 'date', 'start_time', 'end_time', 'category', 'summary', 'mood'],
    numericColumns: ['mood'],
  },
  inbox: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'created_at DESC',
    columns: ['id', 'user_id', 'created_at', 'text', 'type', 'processed'],
    numericColumns: ['processed'],
  },
  time_logs: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'date DESC, start_iso DESC',
    columns: ['id', 'user_id', 'date', 'project', 'task_id', 'goal_id', 'start_iso', 'end_iso', 'duration_min', 'notes'],
    numericColumns: ['duration_min'],
  },
  workouts: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'date DESC',
    columns: [
      'id',
      'user_id',
      'date',
      'type',
      'plan_details',
      'status',
      'rpe_score',
      'feeling_notes',
      'strava_activity_id',
      'distance_km',
      'duration_min',
      'elevation_m',
      'avg_hr',
      'pace_label',
      'strava_meta_json',
    ],
    numericColumns: ['rpe_score', 'distance_km', 'duration_min', 'elevation_m', 'avg_hr'],
  },
  polar_health: {
    primaryKey: 'date',
    hasUserId: true,
    defaultOrderBy: 'date DESC',
    columns: [
      'date',
      'user_id',
      'sleep_score',
      'hrv',
      'resting_hr',
      'recharge_status',
      'actual_workout',
      'weight_kg',
      'soreness',
      'running_index',
      'sleep_hours',
      'energy_score',
      'morning_note',
    ],
    numericColumns: [
      'sleep_score',
      'hrv',
      'resting_hr',
      'weight_kg',
      'soreness',
      'running_index',
      'sleep_hours',
      'energy_score',
    ],
  },
  gear: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'category ASC, name ASC',
    columns: [
      'id',
      'user_id',
      'name',
      'category',
      'weight_grams',
      'purchase_date',
      'max_lifespan_km',
      'current_km',
      'status',
    ],
    numericColumns: ['weight_grams', 'max_lifespan_km', 'current_km'],
  },
  trips: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'dates DESC',
    columns: [
      'id',
      'user_id',
      'title',
      'dates',
      'share_token',
      'drive_folder_id',
      'gpx_data',
      'transit_json',
      'waypoints_json',
    ],
    numericColumns: [],
  },
  trip_expenses: {
    primaryKey: 'id',
    hasUserId: false,
    defaultOrderBy: 'date DESC',
    columns: ['id', 'trip_id', 'paid_by', 'amount', 'currency', 'category', 'split_between', 'title', 'date'],
    numericColumns: ['amount'],
  },
  finances: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'date DESC',
    columns: ['id', 'user_id', 'date', 'category', 'amount', 'currency', 'type', 'note'],
    numericColumns: ['amount'],
  },
  tea: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'name ASC',
    columns: [
      'id',
      'user_id',
      'name',
      'type',
      'temp_c',
      'steep_sec_list',
      'grams_per_100ml',
      'effect_tag',
      'notes',
      'image_url',
    ],
    numericColumns: ['temp_c', 'grams_per_100ml'],
  },
  recipes: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'title ASC',
    columns: [
      'id',
      'user_id',
      'title',
      'category',
      'prep_min',
      'macros',
      'ingredients',
      'steps_json',
      'cover_url',
      'servings',
    ],
    numericColumns: ['prep_min', 'servings'],
  },
  notes: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'is_pinned DESC, updated_at DESC',
    columns: ['id', 'user_id', 'title', 'category', 'tags', 'content_md', 'is_pinned', 'updated_at'],
    numericColumns: ['is_pinned'],
  },
  ui_settings: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'updated_at DESC',
    columns: ['id', 'user_id', 'value_json', 'updated_at'],
    numericColumns: [],
  },
  collections: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'created_at DESC, title ASC',
    columns: [
      'id',
      'user_id',
      'collection_type',
      'title',
      'subtitle',
      'category_tags',
      'mood_tags',
      'rating',
      'duration_min',
      'status',
      'cover_url',
      'notes_md',
      'added_by',
      'created_at',
    ],
    numericColumns: ['rating', 'duration_min'],
  },
  business_units: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'created_at ASC, name ASC',
    columns: [
      'id',
      'user_id',
      'name',
      'description',
      'currency',
      'goal_id',
      'target_revenue',
      'avg_deal_value',
      'daily_touch_target',
      'strategy_notes',
      'status',
      'created_at',
    ],
    numericColumns: ['target_revenue', 'avg_deal_value', 'daily_touch_target'],
  },
  experiments: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'start_date DESC, title ASC',
    columns: [
      'id',
      'user_id',
      'business_id',
      'title',
      'hypothesis_text',
      'channel',
      'funnel_type',
      'offer_template',
      'wait_days',
      'target_volume',
      'current_volume',
      'replies_count',
      'calls_count',
      'deals_count',
      'revenue_amount',
      'status',
      'start_date',
      'notes',
    ],
    numericColumns: [
      'wait_days',
      'target_volume',
      'current_volume',
      'replies_count',
      'calls_count',
      'deals_count',
      'revenue_amount',
    ],
  },
  leads: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'last_sent_at DESC',
    columns: [
      'id',
      'user_id',
      'business_id',
      'experiment_id',
      'client_name',
      'company',
      'contact_email',
      'contact_channel',
      'offer_summary',
      'sent_subject',
      'sent_body',
      'gmail_thread_id',
      'last_sent_at',
      'reply_received_at',
      'reply_snippet',
      'followup_count',
      'est_value',
      'currency',
      'stage',
      'notes',
    ],
    numericColumns: ['followup_count', 'est_value'],
  },
};

export function isValidTableName(name: string): name is TableName {
  return (TABLE_NAMES as readonly string[]).includes(name);
}

const DATE_ONLY_COLUMNS = new Set(['date', 'due_date', 'deadline', 'purchase_date']);

function normalizePragueDateCell(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  // Convert ISO timestamp (e.g. Google Sheets midnight CET serialized as 2026-11-22T23:00:00.000Z)
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const dt = new Date(trimmed);
    if (!Number.isNaN(dt.getTime())) {
      try {
        return new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Europe/Prague',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(dt);
      } catch {
        return trimmed.slice(0, 10);
      }
    }
  }
  // Handle DD.MM.YYYY or DD-MM-YYYY
  const dmy = trimmed.match(/^(\d{2})[./-](\d{2})[./-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return trimmed;
}

export function sanitizeRecordForTable(
  table: TableName,
  raw: Record<string, unknown>,
  options: { generatePkIfMissing?: boolean } = {}
): Record<string, unknown> {
  const schema = TABLE_SCHEMAS[table];
  const allowed = new Set(schema.columns);
  const numeric = new Set(schema.numericColumns);
  const out: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(raw)) {
    if (!allowed.has(key)) continue;
    if (value === undefined) continue;
    if (numeric.has(key) && value !== null && value !== '') {
      if (typeof value === 'boolean') {
        out[key] = value ? 1 : 0;
      } else if (typeof value === 'string' && /^(true|false)$/i.test(value.trim())) {
        out[key] = value.trim().toLowerCase() === 'true' ? 1 : 0;
      } else {
        const n = Number(value);
        out[key] = Number.isNaN(n) ? null : n;
      }
    } else if (value === '') {
      out[key] = key === schema.primaryKey ? '' : null;
    } else if (DATE_ONLY_COLUMNS.has(key)) {
      out[key] = normalizePragueDateCell(value);
    } else {
      out[key] = value;
    }
  }

  if (schema.hasUserId) {
    out.user_id = OWNER_USER_ID;
  }

  if (options.generatePkIfMissing && !out[schema.primaryKey]) {
    if (schema.primaryKey === 'date') {
      out.date = new Date().toISOString().slice(0, 10);
    } else {
      out[schema.primaryKey] = crypto.randomUUID();
    }
  }

  // Guard against Google Sheets UTC midnight -1 day shift on time_logs when start_iso is known
  if (table === 'time_logs' && typeof out.start_iso === 'string' && out.start_iso) {
    const startDt = new Date(out.start_iso);
    if (!Number.isNaN(startDt.getTime())) {
      try {
        const pragueDate = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Europe/Prague',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(startDt);
        if (typeof out.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(out.date)) {
          const diffDays = Math.round(
            (Date.parse(`${pragueDate}T00:00:00Z`) - Date.parse(`${out.date}T00:00:00Z`)) /
              86_400_000
          );
          if (diffDays === 1) {
            out.date = pragueDate;
          }
        } else if (!out.date) {
          out.date = pragueDate;
        }
      } catch {
        // Keep original date if Intl timeZone is unavailable
      }
    }
  }

  return out;
}

// Strongly-typed entities mirroring schema.sql
export interface GoalRow {
  id: string;
  user_id?: string;
  title: string;
  quarter?: string | null;
  status?: string | null;
  progress?: number | null;
  notes?: string | null;
  deadline?: string | null;
  progress_mode?: 'manual' | 'auto_tasks' | 'numeric' | string | null;
  current_value?: number | null;
  target_value?: number | null;
  unit?: string | null;
}

export interface TaskRow {
  id: string;
  user_id?: string;
  goal_id?: string | null;
  project?: string | null;
  title: string;
  status?: 'todo' | 'in_progress' | 'done' | string | null;
  priority?: 'low' | 'medium' | 'high' | string | null;
  due_date?: string | null;
  total_min?: number | null;
  description_md?: string | null;
  subtasks_json?: string | null;
  est_min?: number | null;
}

export interface DailyLogRow {
  id: string;
  user_id?: string;
  date: string;
  start_time?: string | null;
  end_time?: string | null;
  category?: string | null;
  summary?: string | null;
  mood?: number | null;
}

export interface InboxRow {
  id: string;
  user_id?: string;
  created_at: string;
  text: string;
  type?: string | null;
  processed?: number | null;
}

export interface TimeLogRow {
  id: string;
  user_id?: string;
  date: string;
  project?: string | null;
  task_id?: string | null;
  goal_id?: string | null;
  start_iso?: string | null;
  end_iso?: string | null;
  duration_min?: number | null;
  notes?: string | null;
}

export interface WorkoutRow {
  id: string;
  user_id?: string;
  date: string;
  type?: string | null;
  plan_details?: string | null;
  status?: string | null;
  rpe_score?: number | null;
  feeling_notes?: string | null;
  strava_activity_id?: string | null;
  distance_km?: number | null;
  duration_min?: number | null;
  elevation_m?: number | null;
  avg_hr?: number | null;
  pace_label?: string | null;
  strava_meta_json?: string | null;
}

export interface PolarHealthRow {
  date: string;
  user_id?: string;
  sleep_score?: number | null;
  hrv?: number | null;
  resting_hr?: number | null;
  recharge_status?: string | null;
  actual_workout?: string | null;
  weight_kg?: number | null;
  soreness?: number | null;
  running_index?: number | null;
  sleep_hours?: number | null;
  energy_score?: number | null;
  morning_note?: string | null;
}

export interface GearRow {
  id: string;
  user_id?: string;
  name: string;
  category?: string | null;
  weight_grams?: number | null;
  purchase_date?: string | null;
  max_lifespan_km?: number | null;
  current_km?: number | null;
  status?: string | null;
}

export interface TripRow {
  id: string;
  user_id?: string;
  title: string;
  dates?: string | null;
  share_token?: string | null;
  drive_folder_id?: string | null;
  gpx_data?: string | null;
  transit_json?: string | null;
  waypoints_json?: string | null;
}

export interface TripExpenseRow {
  id: string;
  trip_id: string;
  paid_by: string;
  amount: number;
  currency?: string | null;
  category?: string | null;
  split_between?: string | null;
  title?: string | null;
  date?: string | null;
}

export interface FinanceRow {
  id: string;
  user_id?: string;
  date: string;
  category?: string | null;
  amount: number;
  currency?: string | null;
  type?: 'expense' | 'income' | string | null;
  note?: string | null;
}

export interface TeaRow {
  id: string;
  user_id?: string;
  name: string;
  type?: string | null;
  temp_c?: number | null;
  steep_sec_list?: string | null;
  grams_per_100ml?: number | null;
  effect_tag?: string | null;
  notes?: string | null;
  image_url?: string | null;
}

export interface RecipeRow {
  id: string;
  user_id?: string;
  title: string;
  category?: string | null;
  prep_min?: number | null;
  macros?: string | null;
  ingredients?: string | null;
  steps_json?: string | null;
  cover_url?: string | null;
  servings?: number | null;
}

export interface NoteRow {
  id: string;
  user_id?: string;
  title: string;
  category?: string | null;
  tags?: string | null;
  content_md?: string | null;
  is_pinned?: number | null;
  updated_at?: string | null;
}

export interface UiSettingRow {
  id: string;
  user_id?: string;
  value_json?: string | null;
  updated_at?: string | null;
}

export type CollectionStatus = 'inbox' | 'want' | 'in_progress' | 'done' | 'favorite';

export interface CollectionRow {
  id: string;
  user_id?: string;
  collection_type: string;
  title: string;
  subtitle?: string | null;
  category_tags?: string | null;
  mood_tags?: string | null;
  rating?: number | null;
  duration_min?: number | null;
  status?: CollectionStatus | string | null;
  cover_url?: string | null;
  notes_md?: string | null;
  added_by?: string | null;
  created_at?: string | null;
}

export type BusinessCurrency = 'CZK' | 'EUR' | 'USD';

export interface BusinessUnitRow {
  id: string;
  user_id?: string;
  name: string;
  description?: string | null;
  currency?: BusinessCurrency | string | null;
  goal_id?: string | null;
  target_revenue?: number | null;
  avg_deal_value?: number | null;
  daily_touch_target?: number | null;
  strategy_notes?: string | null;
  status?: 'active' | 'archived' | string | null;
  created_at?: string | null;
}

export type ExperimentStatus = 'active' | 'scaling' | 'adjust' | 'killed';

export interface ExperimentRow {
  id: string;
  user_id?: string;
  business_id: string;
  title: string;
  hypothesis_text?: string | null;
  channel?: string | null;
  funnel_type?: 'outreach' | 'content' | string | null;
  offer_template?: string | null;
  wait_days?: number | null;
  target_volume?: number | null;
  current_volume?: number | null;
  replies_count?: number | null;
  calls_count?: number | null;
  deals_count?: number | null;
  revenue_amount?: number | null;
  status?: ExperimentStatus | string | null;
  start_date?: string | null;
  notes?: string | null;
}

export type LeadStage =
  | 'waiting_reply'
  | 'followup_due'
  | 'replied'
  | 'call_scheduled'
  | 'proposal_sent'
  | 'won'
  | 'no_reply_closed';

export interface LeadRow {
  id: string;
  user_id?: string;
  business_id: string;
  experiment_id?: string | null;
  client_name?: string | null;
  company?: string | null;
  contact_email?: string | null;
  contact_channel?: string | null;
  offer_summary?: string | null;
  sent_subject?: string | null;
  sent_body?: string | null;
  gmail_thread_id?: string | null;
  last_sent_at?: string | null;
  reply_received_at?: string | null;
  reply_snippet?: string | null;
  followup_count?: number | null;
  est_value?: number | null;
  currency?: BusinessCurrency | string | null;
  stage?: LeadStage | string | null;
  notes?: string | null;
}

export interface TableRowMap {
  goals: GoalRow;
  tasks: TaskRow;
  daily_log: DailyLogRow;
  inbox: InboxRow;
  time_logs: TimeLogRow;
  workouts: WorkoutRow;
  polar_health: PolarHealthRow;
  gear: GearRow;
  trips: TripRow;
  trip_expenses: TripExpenseRow;
  finances: FinanceRow;
  tea: TeaRow;
  recipes: RecipeRow;
  notes: NoteRow;
  ui_settings: UiSettingRow;
  collections: CollectionRow;
  business_units: BusinessUnitRow;
  experiments: ExperimentRow;
  leads: LeadRow;
}
