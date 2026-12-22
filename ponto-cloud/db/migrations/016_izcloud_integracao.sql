-- ============================================================================
-- 016 — Campos de integração com o iZCloud API v1
--
-- O vínculo com o iZCloud usa o próprio UUID local como external_id
-- (empresa -> empregador; funcionário; equipamento -> REP/iDFace). Para o
-- iDFace são necessários device_id e idcloud_code, além de guardar a URL de
-- push devolvida pelo iZCloud e o resultado da última sincronização.
-- ============================================================================

ALTER TABLE equipamentos ADD COLUMN IF NOT EXISTS device_id text;
ALTER TABLE equipamentos ADD COLUMN IF NOT EXISTS idcloud_code text;
ALTER TABLE equipamentos ADD COLUMN IF NOT EXISTS izcloud_push_url text;
ALTER TABLE equipamentos ADD COLUMN IF NOT EXISTS izcloud_sync_at timestamptz;
ALTER TABLE equipamentos ADD COLUMN IF NOT EXISTS izcloud_sync_error text;
