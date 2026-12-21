-- ============================================================================
-- 014 — Parâmetros vinculados ao horário
--
-- Antes o parâmetro era vinculado ao funcionário. Agora o vínculo fica no
-- horário, para que os parâmetros acompanhem a jornada de forma reutilizável.
-- A migração preserva o comportamento atual copiando o parâmetro usado pelos
-- funcionários de cada horário (o mais frequente, em caso de divergência).
-- ============================================================================

ALTER TABLE horarios
  ADD COLUMN IF NOT EXISTS parametro_id uuid REFERENCES parametros(id) ON DELETE SET NULL;

-- 1) Herda o parâmetro mais usado pelos funcionários vinculados ao horário.
UPDATE horarios h
   SET parametro_id = escolha.parametro_id
  FROM (
    SELECT horario_id,
           parametro_id,
           ROW_NUMBER() OVER (
             PARTITION BY horario_id
             ORDER BY COUNT(*) DESC, parametro_id
           ) AS rn
      FROM funcionarios
     WHERE horario_id IS NOT NULL
       AND parametro_id IS NOT NULL
     GROUP BY horario_id, parametro_id
  ) escolha
 WHERE escolha.horario_id = h.id
   AND escolha.rn = 1
   AND h.parametro_id IS NULL;

-- 2) Horários sem referência usam o parâmetro "Padrão" (ou o primeiro ativo)
--    da mesma empresa, mantendo o fallback anterior do frontend.
UPDATE horarios h
   SET parametro_id = escolhido.id
  FROM (
    SELECT DISTINCT ON (empresa_id) id, empresa_id
      FROM parametros
     WHERE ativo = true
     ORDER BY empresa_id, (nome = 'Padrão') DESC, created_at ASC
  ) escolhido
 WHERE h.parametro_id IS NULL
   AND escolhido.empresa_id = h.empresa_id;

-- 3) O vínculo antigo no funcionário deixa de existir.
ALTER TABLE funcionarios
  DROP COLUMN IF EXISTS parametro_id;
