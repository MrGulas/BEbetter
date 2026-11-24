CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  title TEXT NOT NULL,
  quarter TEXT,
  status TEXT DEFAULT 'active',
  progress INTEGER DEFAULT 0,
  notes TEXT,
  deadline TEXT,
  progress_mode TEXT DEFAULT 'manual',
  current_value REAL,
  target_value REAL,
  unit TEXT
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  goal_id TEXT,
  project TEXT,
  title TEXT NOT NULL,
  status TEXT DEFAULT 'todo',
  priority TEXT DEFAULT 'medium',
  due_date TEXT,
  total_min INTEGER DEFAULT 0,
  description_md TEXT,
  subtasks_json TEXT,
  est_min INTEGER
);

CREATE TABLE IF NOT EXISTS daily_log (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  date TEXT NOT NULL,
  start_time TEXT,
  end_time TEXT,
  category TEXT,
  summary TEXT,
  mood INTEGER
);

CREATE TABLE IF NOT EXISTS inbox (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  created_at TEXT NOT NULL,
  text TEXT NOT NULL,
  type TEXT DEFAULT 'note',
  processed INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS time_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  date TEXT NOT NULL,
  project TEXT,
  task_id TEXT,
  goal_id TEXT,
  start_iso TEXT,
  end_iso TEXT,
  duration_min INTEGER DEFAULT 0,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS workouts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  date TEXT NOT NULL,
  type TEXT,
  plan_details TEXT,
  status TEXT DEFAULT 'planned',
  rpe_score INTEGER,
  feeling_notes TEXT,
  strava_activity_id TEXT,
  distance_km REAL,
  duration_min INTEGER,
  elevation_m INTEGER,
  avg_hr INTEGER,
  pace_label TEXT
);

CREATE TABLE IF NOT EXISTS polar_health (
  date TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  sleep_score INTEGER,
  hrv INTEGER,
  resting_hr INTEGER,
  recharge_status TEXT,
  actual_workout TEXT,
  weight_kg REAL,
  soreness INTEGER,
  running_index INTEGER
);

CREATE TABLE IF NOT EXISTS gear (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  name TEXT NOT NULL,
  category TEXT,
  weight_grams INTEGER DEFAULT 0,
  purchase_date TEXT,
  max_lifespan_km INTEGER,
  current_km REAL DEFAULT 0,
  status TEXT DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  title TEXT NOT NULL,
  dates TEXT,
  share_token TEXT UNIQUE,
  drive_folder_id TEXT,
  gpx_data TEXT,
  transit_json TEXT,
  waypoints_json TEXT
);

CREATE TABLE IF NOT EXISTS trip_expenses (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL,
  paid_by TEXT NOT NULL,
  amount REAL NOT NULL,
  currency TEXT DEFAULT 'CZK',
  category TEXT,
  split_between TEXT,
  title TEXT,
  date TEXT
);

CREATE TABLE IF NOT EXISTS finances (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  date TEXT NOT NULL,
  category TEXT,
  amount REAL NOT NULL,
  currency TEXT DEFAULT 'CZK',
  type TEXT DEFAULT 'expense',
  note TEXT
);

CREATE TABLE IF NOT EXISTS tea (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  name TEXT NOT NULL,
  type TEXT,
  temp_c INTEGER,
  steep_sec_list TEXT,
  grams_per_100ml REAL,
  effect_tag TEXT,
  notes TEXT,
  image_url TEXT
);

CREATE TABLE IF NOT EXISTS recipes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  title TEXT NOT NULL,
  category TEXT,
  prep_min INTEGER,
  macros TEXT,
  ingredients TEXT,
  steps_json TEXT,
  cover_url TEXT,
  servings INTEGER DEFAULT 2
);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  title TEXT NOT NULL,
  category TEXT,
  tags TEXT,
  content_md TEXT,
  is_pinned INTEGER DEFAULT 0,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS ui_settings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  value_json TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  collection_type TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  category_tags TEXT,
  mood_tags TEXT,
  rating REAL,
  duration_min INTEGER,
  status TEXT DEFAULT 'want',
  cover_url TEXT,
  notes_md TEXT,
  added_by TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS watch_rooms (
  code TEXT PRIMARY KEY,
  source TEXT DEFAULT 'tmdb',
  status TEXT DEFAULT 'lobby',
  deck_size INTEGER DEFAULT 15,
  deck_json TEXT NOT NULL,
  participants_json TEXT DEFAULT '[]',
  votes_json TEXT DEFAULT '{}',
  votes_p1_json TEXT DEFAULT '{}',
  votes_p2_json TEXT DEFAULT '{}',
  p1_name TEXT DEFAULT 'Игрок 1',
  p2_name TEXT DEFAULT 'Игрок 2',
  created_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS integrations (
  provider TEXT PRIMARY KEY,
  access_token TEXT,
  refresh_token TEXT,
  expires_at INTEGER,
  athlete_json TEXT,
  last_synced_at TEXT,
  updated_at TEXT
);