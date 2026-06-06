-- Исправление RLS для LLM-таблиц
-- Проблема: при включённом RLS запись с сервера блокируется (ошибка 42501),
-- потому что есть только политики на SELECT, без INSERT/UPDATE/DELETE.
--
-- Решение: разрешить полный доступ серверной роли service_role.
-- Клиентские ключи (anon / authenticated) по-прежнему ограничены
-- политиками на SELECT из 001_llm_schema.sql.
--
-- Выполните в Supabase Dashboard → SQL Editor → Run.

-- event_entities
DROP POLICY IF EXISTS "service_write_event_entities" ON event_entities;
CREATE POLICY "service_write_event_entities"
  ON event_entities FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- event_embeddings
DROP POLICY IF EXISTS "service_write_event_embeddings" ON event_embeddings;
CREATE POLICY "service_write_event_embeddings"
  ON event_embeddings FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- user_entity_preferences
DROP POLICY IF EXISTS "service_write_user_entity_prefs" ON user_entity_preferences;
CREATE POLICY "service_write_user_entity_prefs"
  ON user_entity_preferences FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- user_embeddings
DROP POLICY IF EXISTS "service_write_user_embeddings" ON user_embeddings;
CREATE POLICY "service_write_user_embeddings"
  ON user_embeddings FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
