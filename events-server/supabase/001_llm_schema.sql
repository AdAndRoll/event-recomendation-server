-- LLM / semantic recommendation schema
-- Выполните в Supabase Dashboard → SQL Editor → Run
--
-- ВАЖНО: в этом проекте events.id имеет тип bigint (не uuid).
-- event_id во всех LLM-таблицах = bigint.

-- ============================================================
-- Задача 1 (активна): сущности из текста мероприятий
-- ============================================================

CREATE TABLE IF NOT EXISTS event_entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id bigint NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  entity_name text NOT NULL,
  entity_type text NOT NULL CHECK (entity_type IN ('artist', 'genre', 'theme')),
  confidence float NOT NULL DEFAULT 1.0 CHECK (confidence >= 0 AND confidence <= 1),
  source text NOT NULL DEFAULT 'llm' CHECK (source IN ('llm', 'ner', 'manual')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, entity_name, entity_type)
);

CREATE INDEX IF NOT EXISTS idx_event_entities_event_id ON event_entities(event_id);
CREATE INDEX IF NOT EXISTS idx_event_entities_type_name ON event_entities(entity_type, entity_name);

-- ============================================================
-- Задачи 2–4 (создать сейчас, использовать позже)
-- ============================================================

CREATE TABLE IF NOT EXISTS user_entity_preferences (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity_name text NOT NULL,
  entity_type text NOT NULL CHECK (entity_type IN ('artist', 'genre', 'theme')),
  weight float NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, entity_name, entity_type)
);

CREATE INDEX IF NOT EXISTS idx_user_entity_prefs_user ON user_entity_preferences(user_id);

-- pgvector для семантических эмбеддингов (задача 2)
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS event_embeddings (
  event_id bigint PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  embedding vector(384) NOT NULL,
  model text NOT NULL DEFAULT 'multilingual-e5-small',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_embeddings (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  profile_embedding vector(384) NOT NULL,
  model text NOT NULL DEFAULT 'multilingual-e5-small',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- IVFFlat-индекс создайте после наполнения event_embeddings (задача 2):
-- CREATE INDEX idx_event_embeddings_cosine ON event_embeddings
--   USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

-- ============================================================
-- Row Level Security (RLS)
-- В диалоге Supabase выберите: Enable RLS
-- Service role (ваш Express-сервер) обходит RLS автоматически.
-- ============================================================

ALTER TABLE event_entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_entity_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_embeddings ENABLE ROW LEVEL SECURITY;

-- Сущности и эмбеддинги событий — только чтение для авторизованных клиентов
CREATE POLICY "authenticated_read_event_entities"
  ON event_entities FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "authenticated_read_event_embeddings"
  ON event_embeddings FOR SELECT
  TO authenticated
  USING (true);

-- Персональные данные — только свой user_id
CREATE POLICY "users_read_own_entity_prefs"
  ON user_entity_preferences FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "users_read_own_embeddings"
  ON user_embeddings FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Запись/изменение LLM-таблиц — только через Express (service_role).
-- Для anon и authenticated без INSERT/UPDATE/DELETE политик доступ закрыт.
