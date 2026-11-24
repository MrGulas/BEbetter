CREATE TABLE IF NOT EXISTS business_units (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  name TEXT NOT NULL,
  description TEXT,
  currency TEXT NOT NULL DEFAULT 'CZK',
  goal_id TEXT,
  target_revenue REAL DEFAULT 0,
  avg_deal_value REAL DEFAULT 0,
  daily_touch_target INTEGER DEFAULT 8,
  strategy_notes TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS experiments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  business_id TEXT NOT NULL,
  title TEXT NOT NULL,
  hypothesis_text TEXT,
  channel TEXT,
  funnel_type TEXT DEFAULT 'outreach',
  offer_template TEXT,
  wait_days INTEGER DEFAULT 4,
  target_volume INTEGER DEFAULT 40,
  current_volume INTEGER DEFAULT 0,
  replies_count INTEGER DEFAULT 0,
  calls_count INTEGER DEFAULT 0,
  deals_count INTEGER DEFAULT 0,
  revenue_amount REAL DEFAULT 0,
  status TEXT DEFAULT 'active',
  start_date TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  business_id TEXT NOT NULL,
  experiment_id TEXT,
  client_name TEXT,
  company TEXT,
  contact_email TEXT,
  contact_channel TEXT DEFAULT 'Email',
  offer_summary TEXT,
  sent_subject TEXT,
  sent_body TEXT,
  gmail_thread_id TEXT,
  last_sent_at TEXT,
  reply_received_at TEXT,
  reply_snippet TEXT,
  followup_count INTEGER DEFAULT 0,
  est_value REAL DEFAULT 0,
  currency TEXT DEFAULT 'CZK',
  stage TEXT DEFAULT 'waiting_reply',
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_experiments_business ON experiments(business_id);
CREATE INDEX IF NOT EXISTS idx_leads_business_stage ON leads(business_id, stage);
CREATE INDEX IF NOT EXISTS idx_leads_experiment ON leads(experiment_id);

INSERT OR IGNORE INTO business_units (id, user_id, name, description, currency, goal_id, target_revenue, avg_deal_value, daily_touch_target, strategy_notes, status, created_at)
VALUES (
  'biz_ivanmedvedev',
  'owner',
  'Ivanmedvedev.cz',
  'Разработка сайтов, e-commerce и AI-автоматизация для бизнеса (Чехия и ЕС)',
  'CZK',
  'bf9e1131-344e-4437-a3ae-90c85e86aaa6',
  20000,
  10000,
  8,
  'ЦА: чешские малые и средние компании (услуги, e-commerce, студии, B2B) с устаревшими сайтами, а также агентства в ЕС под White-label разработку. Правило 4 дней: ждём 4 дня после первого касания, затем делаем 1 короткий follow-up. Остановка теста: если после 40+ отправок Reply Rate < 4% — меняем оффер или закрываем гипотезу.',
  'active',
  '2026-11-24T12:00:00Z'
);

INSERT OR IGNORE INTO experiments (id, user_id, business_id, title, hypothesis_text, channel, funnel_type, wait_days, target_volume, current_volume, replies_count, calls_count, deals_count, revenue_amount, status, start_date)
VALUES
  ('exp_cold_email_prg', 'owner', 'biz_ivanmedvedev', 'Cold Email Прага', 'Персональный мини-аудит сайта + 1 конкретное улучшение для локальных компаний Праги даст Reply Rate >= 8%', 'Email', 'outreach', 4, 40, 0, 0, 0, 0, 0, 'active', '2026-11-24'),
  ('exp_reels_en', 'owner', 'biz_ivanmedvedev', 'Reels / Shorts EN', 'Короткие разборы редизайна и AI-автоматизации на английском привлекут входящие заявки из ЕС', 'Reels / Shorts', 'content', 4, 15, 0, 0, 0, 0, 0, 'active', '2026-11-24'),
  ('exp_linkedin_wl', 'owner', 'biz_ivanmedvedev', 'LinkedIn White-label', 'Предложение White-label Next.js / AI разработки для дизайн-студий ЕС даст 1–2 партнёра', 'LinkedIn', 'outreach', 4, 30, 0, 0, 0, 0, 0, 'active', '2026-11-24'),
  ('exp_webtrh', 'owner', 'biz_ivanmedvedev', 'Webtrh.cz', 'Быстрые отклики с готовым прототипом на чешские тендеры Webtrh.cz закроют 1 быструю сделку', 'Webtrh.cz', 'outreach', 4, 20, 0, 0, 0, 0, 0, 'active', '2026-11-24');
