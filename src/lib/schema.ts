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
    columns: ['id', 'user_id', 'title', 'quarter', 'status', 'progress', 'notes'],
    numericColumns: ['progress'],
  },
  tasks: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'due_date ASC, title ASC',
    columns: ['id', 'user_id', 'goal_id', 'project', 'title', 'status', 'priority', 'due_date', 'total_min'],
    numericColumns: ['total_min'],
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
    columns: ['id', 'user_id', 'date', 'project', 'task_id', 'start_iso', 'end_iso', 'duration_min', 'notes'],
    numericColumns: ['duration_min'],
  },
  workouts: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'date DESC',
    columns: ['id', 'user_id', 'date', 'type', 'plan_details', 'status', 'rpe_score', 'feeling_notes'],
    numericColumns: ['rpe_score'],
  },
  polar_health: {
    primaryKey: 'date',
    hasUserId: true,
    defaultOrderBy: 'date DESC',
    columns: ['date', 'user_id', 'sleep_score', 'hrv', 'resting_hr', 'recharge_status', 'actual_workout'],
    numericColumns: ['sleep_score', 'hrv', 'resting_hr'],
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
    ],
    numericColumns: ['temp_c', 'grams_per_100ml'],
  },
  recipes: {
    primaryKey: 'id',
    hasUserId: true,
    defaultOrderBy: 'title ASC',
    columns: ['id', 'user_id', 'title', 'category', 'prep_min', 'macros', 'ingredients', 'steps_json'],
    numericColumns: ['prep_min'],
  },
};

export function isValidTableName(name: string): name is TableName {
  return (TABLE_NAMES as readonly string[]).includes(name);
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
      const n = Number(value);
      out[key] = Number.isNaN(n) ? null : n;
    } else if (value === '') {
      out[key] = key === schema.primaryKey ? '' : null;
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
}

export interface PolarHealthRow {
  date: string;
  user_id?: string;
  sleep_score?: number | null;
  hrv?: number | null;
  resting_hr?: number | null;
  recharge_status?: string | null;
  actual_workout?: string | null;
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
}
