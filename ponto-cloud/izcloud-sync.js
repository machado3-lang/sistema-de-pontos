/**
 * Sincronização dos cadastros locais do Multicom Ponto com o iZCloud API v1.
 *
 * Mapeamento:
 *   - Conta (empresa raiz do tenant) -> tenant iZCloud (`external_tenant_id`)
 *   - Cada empresa local            -> empregador iZCloud (`external_id`)
 *   - Funcionário local             -> funcionário iZCloud (`external_id`)
 *   - Equipamento local             -> REP iDClass ou iDFace (`external_id`)
 *   - Vínculo funcionário ↔ REP     -> todos os funcionários ativos da empresa
 *
 * Todas as chamadas são best-effort quando usadas nos ganchos de cadastro:
 * uma falha de rede/iZCloud é registrada em log e não impede salvar no
 * Multicom Ponto. O endpoint manual de sincronização devolve os erros.
 */

import { query } from './db.js';
import * as iz from './izcloud-client.js';
import { descriptografar } from './secret-box.js';

const digits = (v) => String(v || '').replace(/\D/g, '');

function passcodeDoEquipamento(equipamento = {}) {
  const senha = equipamento.senha;
  if (!senha) return undefined;
  return descriptografar(senha) || undefined;
}

function ehIdface(equipamento = {}) {
  return /idface/i.test(String(equipamento.modelo || ''));
}

function payloadEmpresa(empresa) {
  const doc = digits(empresa.cpf_cnpj);
  return {
    nome: empresa.nome || empresa.razao_social || 'Empresa',
    razao_social: empresa.razao_social || empresa.nome || 'Empresa',
    cnpj: doc || undefined,
    tipo_documento: empresa.tipo_doc || (doc.length === 11 ? 'CPF' : 'CNPJ'),
    endereco: empresa.endereco || undefined,
    responsavel_nome: empresa.responsavel_nome || undefined,
    responsavel_cpf: digits(empresa.responsavel_cpf) || undefined,
  };
}

function payloadEmpregador(empresa) {
  return {
    nome: empresa.razao_social || empresa.nome || 'Empresa',
    cnpj: digits(empresa.cpf_cnpj) || undefined,
    local: [empresa.endereco, empresa.cidade, empresa.estado].filter(Boolean).join(', ') || undefined,
    responsavel_cpf: digits(empresa.responsavel_cpf) || undefined,
  };
}

function payloadFuncionario(funcionario) {
  const matricula = digits(funcionario.matricula);
  return {
    nome: funcionario.nome,
    cpf: digits(funcionario.cpf) || undefined,
    pis: digits(funcionario.pis) || undefined,
    matricula: matricula ? Number(matricula) : undefined,
    external_empregador_id: String(funcionario.empresa_id),
  };
}

async function carregarContexto(empresaId, raizId) {
  const alvoId = empresaId || raizId;
  if (!alvoId) return null;

  const { rows: empresaRows } = await query(
    `SELECT id, tenant_id, razao_social, nome, tipo_doc, cpf_cnpj, endereco, cidade,
            estado, responsavel_nome, responsavel_cpf
       FROM empresas WHERE id = $1 LIMIT 1`,
    [alvoId]
  );
  const empresa = empresaRows[0];
  if (!empresa) return null;
  const rootId = empresa.tenant_id || raizId || empresa.id;

  let raiz = empresa;
  if (rootId && String(rootId) !== String(empresa.id)) {
    const { rows: raizRows } = await query(
      `SELECT id, tenant_id, razao_social, nome, tipo_doc, cpf_cnpj, endereco, cidade,
              estado, responsavel_nome, responsavel_cpf
         FROM empresas WHERE id = $1 LIMIT 1`,
      [rootId]
    );
    if (raizRows[0]) raiz = raizRows[0];
  }
  return { empresa, raiz, externalTenantId: String(raiz.id) };
}

async function garantirTenantEEmpregador(empresaId, raizId, { provisionar = true } = {}) {
  if (!iz.configurado()) return null;
  const ctx = await carregarContexto(empresaId, raizId);
  if (!ctx) return null;
  if (provisionar) {
    await iz.provisionarEmpresa({
      external_tenant_id: ctx.externalTenantId,
      ...payloadEmpresa(ctx.raiz),
    });
  }
  const empregador = await iz.upsertEmpregador(
    ctx.externalTenantId,
    ctx.empresa.id,
    payloadEmpregador(ctx.empresa)
  );
  return {
    externalTenantId: ctx.externalTenantId,
    empresaId: ctx.empresa.id,
    idEmpregador: empregador?.id_Empregador || null,
  };
}

async function funcionariosAtivosDaEmpresa(empresaId) {
  const { rows } = await query(
    `SELECT id FROM funcionarios
      WHERE empresa_id = $1 AND ativo = true
      ORDER BY nome`,
    [empresaId]
  );
  return rows.map((r) => String(r.id));
}

async function sincronizarVinculosDosReps(empresaId, externalTenantId) {
  const { rows: reps } = await query(
    `SELECT id, modelo FROM equipamentos
      WHERE empresa_id = $1 AND ativo = true AND COALESCE(modelo, '') !~* 'idface'`,
    [empresaId]
  );
  if (!reps.length) return [];
  const funcionarios = await funcionariosAtivosDaEmpresa(empresaId);
  const resultados = [];
  for (const rep of reps) {
    try {
      const r = await iz.definirFuncionariosRep(externalTenantId, rep.id, funcionarios);
      resultados.push({ equipamento_id: rep.id, vinculados: r?.vinculados ?? funcionarios.length });
    } catch (e) {
      resultados.push({ equipamento_id: rep.id, erro: e.message });
    }
  }
  return resultados;
}

/** Sincroniza uma empresa (garante tenant do root + empregador da empresa). */
export async function syncEmpresa(empresaId, raizId) {
  if (!iz.configurado()) return null;
  try {
    return await garantirTenantEEmpregador(empresaId, raizId, { provisionar: true });
  } catch (e) {
    console.warn('[iZCloud] syncEmpresa:', e.message);
    return null;
  }
}

/** Sincroniza um funcionário e atualiza os vínculos dos REPs da empresa. */
export async function syncFuncionario(funcionarioId, raizId) {
  if (!iz.configurado()) return null;
  try {
    const { rows } = await query(
      `SELECT id, empresa_id, nome, cpf, pis, matricula, ativo
         FROM funcionarios WHERE id = $1 LIMIT 1`,
      [funcionarioId]
    );
    const f = rows[0];
    if (!f) return null;
    const ctx = await garantirTenantEEmpregador(f.empresa_id, raizId, { provisionar: true });
    if (!ctx) return null;
    const salvo = await iz.upsertFuncionario(ctx.externalTenantId, f.id, payloadFuncionario(f));
    await sincronizarVinculosDosReps(f.empresa_id, ctx.externalTenantId);
    return { externalTenantId: ctx.externalTenantId, funcionario: salvo };
  } catch (e) {
    console.warn('[iZCloud] syncFuncionario:', e.message);
    return null;
  }
}

/** Sincroniza um equipamento (REP iDClass ou iDFace) e os vínculos do REP. */
export async function syncEquipamento(equipamentoId, raizId, { equipamento: equipamentoDado } = {}) {
  if (!iz.configurado()) return null;
  let equip = equipamentoDado;
  try {
    if (!equip) {
      const { rows } = await query('SELECT * FROM equipamentos WHERE id = $1 LIMIT 1', [equipamentoId]);
      equip = rows[0];
    }
    if (!equip || equip.ativo === false) return null;

    const ctx = await garantirTenantEEmpregador(equip.empresa_id, raizId, { provisionar: true });
    if (!ctx) return null;
    const empresaId = equip.empresa_id || ctx.empresaId;

    let salvo;
    if (ehIdface(equip)) {
      const deviceId = digits(equip.device_id || equip.cloud_rep_id || equip.num_serie);
      if (!equip.num_serie || !deviceId) {
        throw new Error('iDFace precisa de Nº de Série e Device ID para sincronizar com o iZCloud');
      }
      salvo = await iz.upsertIdface(ctx.externalTenantId, equip.id, {
        serial: equip.num_serie,
        device_id: deviceId,
        nome: equip.nome,
        portaria: equip.portaria === '595' ? '595' : '671',
        idcloud_code: equip.idcloud_code || undefined,
        external_empregador_id: String(empresaId),
      });
      const pushUrl = salvo?.push_url || salvo?.push_base || null;
      await query(
        `UPDATE equipamentos
            SET izcloud_push_url = COALESCE($2, izcloud_push_url),
                izcloud_sync_at = now(),
                izcloud_sync_error = NULL
          WHERE id = $1`,
        [equip.id, pushUrl]
      );
      return { tipo: 'idface', externalTenantId: ctx.externalTenantId, equipamento: salvo, push_url: pushUrl };
    }

    const serial = String(equip.num_serie || '').trim();
    const serialNum = Number(digits(serial));
    if (!serial || !Number.isInteger(serialNum) || serialNum <= 0) {
      throw new Error('REP iDClass precisa de Nº de Série numérico para sincronizar com o iZCloud');
    }
    const portaria = equip.portaria === '671' ? '671' : '1510';
    salvo = await iz.upsertRep(ctx.externalTenantId, equip.id, {
      serial,
      nome: equip.nome,
      ip: equip.ip || undefined,
      porta: Number(equip.porta) || 443,
      passcode: passcodeDoEquipamento(equip),
      rep_type: portaria,
      modo: equip.tipo_conexao === 'idcloud' ? 'rep_empurra' : 'nuvem_puxa',
      tipo_equipamento: /facial/i.test(String(equip.modelo || '')) ? 'idclass_facial' : 'idclass',
      external_empregador_id: String(empresaId),
    });
    const vinculos = await sincronizarVinculosDosReps(empresaId, ctx.externalTenantId);
    await query(
      `UPDATE equipamentos
          SET izcloud_sync_at = now(), izcloud_sync_error = NULL
        WHERE id = $1`,
      [equip.id]
    );
    return { tipo: 'rep', externalTenantId: ctx.externalTenantId, equipamento: salvo, vinculos };
  } catch (e) {
    console.warn('[iZCloud] syncEquipamento:', e.message);
    if (equipamentoId) {
      await query(
        'UPDATE equipamentos SET izcloud_sync_error = $2, izcloud_sync_at = now() WHERE id = $1',
        [equipamentoId, e.message.slice(0, 500)]
      ).catch(() => {});
    }
    return null;
  }
}

/**
 * Sincroniza todos os cadastros da conta (empresas, funcionários e equipamentos).
 * Usada pelo endpoint manual `POST /api/izcloud/sync` e para backfill.
 */
export async function sincronizarCadastros(raizId) {
  if (!iz.configurado()) {
    return { ok: false, configurado: false, erro: 'Integração iZCloud não configurada no servidor.' };
  }
  const erros = [];
  const sync = { empresas: 0, funcionarios: 0, equipamentos: 0 };

  try {
    const { rows: empresas } = await query(
      'SELECT * FROM empresas WHERE tenant_id = $1 ORDER BY (id = $1) DESC, razao_social ASC',
      [raizId]
    );
    const ctxRaiz = await carregarContexto(raizId, raizId);
    if (!ctxRaiz) throw new Error('Empresa principal não encontrada');
    const provisionamento = await iz.provisionarEmpresa({
      external_tenant_id: ctxRaiz.externalTenantId,
      ...payloadEmpresa(ctxRaiz.raiz),
    });

    for (const emp of empresas) {
      try {
        await iz.upsertEmpregador(ctxRaiz.externalTenantId, emp.id, payloadEmpregador(emp));
        sync.empresas++;
      } catch (e) {
        erros.push({ tipo: 'empresa', id: emp.id, erro: e.message });
      }
    }

    const { rows: funcionarios } = await query(
      `SELECT f.id, f.empresa_id, f.nome, f.cpf, f.pis, f.matricula
         FROM funcionarios f
         JOIN empresas e ON e.id = f.empresa_id
        WHERE e.tenant_id = $1 AND f.ativo = true
        ORDER BY f.nome`,
      [raizId]
    );
    for (const f of funcionarios) {
      try {
        await iz.upsertFuncionario(ctxRaiz.externalTenantId, f.id, payloadFuncionario(f));
        sync.funcionarios++;
      } catch (e) {
        erros.push({ tipo: 'funcionario', id: f.id, erro: e.message });
      }
    }

    const { rows: equipamentos } = await query(
      `SELECT eq.*
         FROM equipamentos eq
         JOIN empresas e ON e.id = eq.empresa_id
        WHERE e.tenant_id = $1 AND eq.ativo = true
        ORDER BY eq.nome`,
      [raizId]
    );
    for (const eq of equipamentos) {
      try {
        if (ehIdface(eq)) {
          const deviceId = digits(eq.device_id || eq.cloud_rep_id || eq.num_serie);
          if (!eq.num_serie || !deviceId) throw new Error('iDFace sem Nº de Série/Device ID');
          const salvo = await iz.upsertIdface(ctxRaiz.externalTenantId, eq.id, {
            serial: eq.num_serie,
            device_id: deviceId,
            nome: eq.nome,
            portaria: eq.portaria === '595' ? '595' : '671',
            idcloud_code: eq.idcloud_code || undefined,
            external_empregador_id: String(eq.empresa_id),
          });
          const pushUrl = salvo?.push_url || salvo?.push_base || null;
          await query(
            `UPDATE equipamentos
                SET izcloud_push_url = COALESCE($2, izcloud_push_url),
                    izcloud_sync_at = now(), izcloud_sync_error = NULL
              WHERE id = $1`,
            [eq.id, pushUrl]
          );
        } else {
          const serial = String(eq.num_serie || '').trim();
          const serialNum = Number(digits(serial));
          if (!serial || !Number.isInteger(serialNum) || serialNum <= 0) {
            throw new Error('Nº de Série numérico ausente');
          }
          await iz.upsertRep(ctxRaiz.externalTenantId, eq.id, {
            serial,
            nome: eq.nome,
            ip: eq.ip || undefined,
            porta: Number(eq.porta) || 443,
            passcode: passcodeDoEquipamento(eq),
            rep_type: eq.portaria === '671' ? '671' : '1510',
            modo: eq.tipo_conexao === 'idcloud' ? 'rep_empurra' : 'nuvem_puxa',
            tipo_equipamento: /facial/i.test(String(eq.modelo || '')) ? 'idclass_facial' : 'idclass',
            external_empregador_id: String(eq.empresa_id),
          });
          await sincronizarVinculosDosReps(eq.empresa_id, ctxRaiz.externalTenantId);
          await query(
            'UPDATE equipamentos SET izcloud_sync_at = now(), izcloud_sync_error = NULL WHERE id = $1',
            [eq.id]
          );
        }
        sync.equipamentos++;
      } catch (e) {
        erros.push({ tipo: 'equipamento', id: eq.id, erro: e.message });
        await query(
          'UPDATE equipamentos SET izcloud_sync_error = $2, izcloud_sync_at = now() WHERE id = $1',
          [eq.id, e.message.slice(0, 500)]
        ).catch(() => {});
      }
    }

    return {
      ok: erros.length === 0,
      configurado: true,
      external_tenant_id: ctxRaiz.externalTenantId,
      tenant: provisionamento?.tenant || null,
      sincronizados: sync,
      erros,
    };
  } catch (e) {
    return { ok: false, configurado: true, erro: e.message, sincronizados: sync, erros };
  }
}

/**
 * Lê marcações incrementais do iZCloud e importa no Multicom Ponto.
 * Retorna quantas foram encontradas/importadas e possíveis avisos.
 */
export async function importarMarcacoes({ raizId, desde, ate, limite = 1000 } = {}) {
  if (!iz.configurado()) {
    return { ok: false, configurado: false, erro: 'Integração iZCloud não configurada no servidor.' };
  }
  try {
    const ctx = await carregarContexto(raizId, raizId);
    if (!ctx) throw new Error('Empresa principal não encontrada');
    const itens = await iz.listarMarcacoes(ctx.externalTenantId, { desde, ate, limite });
    const lista = Array.isArray(itens) ? itens : [];
    let importadas = 0;
    let ignoradas = 0;

    for (const item of lista) {
      const dataHora = String(item.data_hora || item.data_hora_utc || '');
      const data = dataHora.slice(0, 10);
      const hora = dataHora.slice(11, 19);
      const doc = digits(item.documento);
      if (!data || !hora) { ignoradas++; continue; }

      let funcionario = null;
      if (doc) {
        const { rows } = await query(
          `SELECT f.id, f.cpf, f.pis
             FROM funcionarios f
             JOIN empresas e ON e.id = f.empresa_id
            WHERE e.tenant_id = $1 AND (f.cpf = $2 OR f.pis = $2)
            LIMIT 1`,
          [raizId, doc]
        );
        funcionario = rows[0] || null;
      }

      const equipId = item.equipamento_external_id || (item.equipamento_id != null ? String(item.equipamento_id) : null);
      const res = await query(
        `INSERT INTO marcacoes
           (empresa_id, funcionario_id, nsr, cpf, pis, data, hora, equip_id, equip_nome, origem)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [
          raizId,
          funcionario?.id || null,
          item.nsr != null ? Number(item.nsr) : null,
          funcionario?.cpf || (doc.length === 11 ? doc : null),
          funcionario?.pis || (doc.length === 11 && !funcionario ? doc : null),
          data,
          hora,
          equipId,
          item.equipamento_nome || item.origem || 'iZCloud',
          item.origem || 'izcloud',
        ]
      );
      if (res.rows[0]) importadas++;
      else ignoradas++;
    }

    return {
      ok: true,
      configurado: true,
      external_tenant_id: ctx.externalTenantId,
      encontradas: lista.length,
      importadas,
      ignoradas,
    };
  } catch (e) {
    return { ok: false, configurado: true, erro: e.message };
  }
}
