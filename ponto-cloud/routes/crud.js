/**
 * CRUD autenticado (sessão web) para o PostgreSQL.
 * Todas as consultas são isoladas por empresa_id.
 */

import { Router } from 'express';
import { query, withTransaction } from '../db.js';
import { authWeb, hashSenha, somenteDigitos } from '../auth.js';
import { registrar } from '../auditoria.js';
import { criptografar, descriptografar } from '../secret-box.js';
import { periodoFechadoParaData, periodoFechadoNoIntervalo } from './periodos.js';
import * as izcloud from '../izcloud-client.js';
import {
  syncEmpresa,
  syncFuncionario,
  syncEquipamento,
  sincronizarCadastros,
  importarMarcacoes as importarMarcacoesIzcloud,
} from '../izcloud-sync.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

function pick(body, columns) {
  const out = {};
  for (const c of columns) {
    if (body && body[c] !== undefined) out[c] = body[c];
  }
  return out;
}

async function insertRow(table, data, returning = '*') {
  const keys = Object.keys(data);
  if (!keys.length) {
    const err = new Error('Nenhum campo informado');
    err.status = 400;
    throw err;
  }
  const sql = `INSERT INTO ${table} (${keys.join(', ')})
               VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
               RETURNING ${returning}`;
  return query(sql, keys.map((k) => data[k]));
}

async function updateRow(table, id, data, { scopeColumn, scopeValue, scopeWhere, returning = '*' } = {}) {
  const keys = Object.keys(data);
  if (!keys.length) {
    const err = new Error('Nenhum campo informado');
    err.status = 400;
    throw err;
  }
  const params = keys.map((k) => data[k]);
  const setSql = keys.map((k, i) => `${k} = $${i + 1}`).join(', ');
  params.push(id);
  let where = `id = $${params.length}`;
  if (scopeWhere) {
    const clause = scopeWhere(params);
    if (clause) where += ` AND ${clause}`;
  } else if (scopeColumn && scopeValue !== undefined && scopeValue !== null) {
    params.push(scopeValue);
    where += ` AND ${scopeColumn} = $${params.length}`;
  }
  const sql = `UPDATE ${table} SET ${setSql} WHERE ${where} RETURNING ${returning}`;
  return query(sql, params);
}

async function deleteRow(table, id, { scopeColumn, scopeValue, scopeWhere } = {}) {
  const params = [id];
  let where = 'id = $1';
  if (scopeWhere) {
    const clause = scopeWhere(params);
    if (clause) where += ` AND ${clause}`;
  } else if (scopeColumn && scopeValue !== undefined && scopeValue !== null) {
    params.push(scopeValue);
    where += ` AND ${scopeColumn} = $${params.length}`;
  }
  return query(`DELETE FROM ${table} WHERE ${where} RETURNING id`, params);
}

// Empresas visíveis para a conta: a raiz (tenant) e as empresas filhas.
const EMPRESAS_DO_TENANT = (coluna, paramIndex) =>
  `${coluna} IN (SELECT id FROM empresas WHERE tenant_id = $${paramIndex})`;

/**
 * Aceita `empresa_id` do corpo apenas se a empresa pertencer ao tenant.
 * Caso contrário, mantém a empresa raiz.
 */
async function resolverEmpresa(raiz, solicitada) {
  if (!raiz) return null;
  if (!solicitada) return raiz;
  const { rows } = await query(
    'SELECT id FROM empresas WHERE id = $1 AND tenant_id = $2',
    [solicitada, raiz]
  );
  return rows[0]?.id || raiz;
}

function empresaId(req, res) {
  const id = req.usuario?.empresa_id;
  if (!id) {
    res.status(400).json({ error: 'Usuário sem empresa vinculada' });
    return null;
  }
  return id;
}

/**
 * Bloqueia mutações em datas de períodos fechados.
 * Lê `data` do corpo (POST/PUT) ou da query (DELETE por chave).
 */
function bloqueioPeriodo(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const data = req.body?.data || req.query?.data;
  if (!data) return next();

  periodoFechadoParaData(req.usuario?.empresa_id, data)
    .then((periodo) => {
      if (periodo) {
        return res.status(409).json({
          error: `Período fechado (${periodo.data_inicio} a ${periodo.data_fim}). Reabra o período para alterar.`,
        });
      }
      next();
    })
    .catch(next);
}

async function dataDoRegistro(tabela, id, empresa) {
  const { rows } = await query(
    `SELECT to_char(data, 'YYYY-MM-DD') AS data FROM ${tabela}
      WHERE id = $1 AND empresa_id = $2`,
    [id, empresa]
  );
  return rows[0]?.data || null;
}

async function bloqueadoPeloPeriodo(res, empresa, data) {
  const periodo = await periodoFechadoParaData(empresa, data);
  if (periodo) {
    res.status(409).json({
      error: `Período fechado (${periodo.data_inicio} a ${periodo.data_fim}). Reabra o período para alterar.`,
    });
    return true;
  }
  return false;
}

/**
 * O tipo do feriado define o vínculo:
 * nacional (nenhum), estadual (UF), municipal (UF + cidade), empresa (empresa).
 */
function validarFeriado(data) {
  const tipo = data.tipo;
  if (tipo === undefined) return data;

  if (tipo === 'estadual' && !data.uf) {
    const err = new Error('Informe a UF do feriado estadual');
    err.status = 400;
    throw err;
  }
  if (tipo === 'municipal' && (!data.uf || !data.cidade)) {
    const err = new Error('Informe UF e cidade do feriado municipal');
    err.status = 400;
    throw err;
  }
  if (tipo === 'empresa' && !data.alvo_empresa_id) {
    const err = new Error('Informe a empresa do feriado');
    err.status = 400;
    throw err;
  }

  if (tipo === 'nacional') {
    data.uf = null;
    data.cidade = null;
    data.alvo_empresa_id = null;
  } else if (tipo === 'estadual') {
    data.cidade = null;
    data.alvo_empresa_id = null;
  } else if (tipo === 'municipal') {
    data.alvo_empresa_id = null;
  } else if (tipo === 'empresa') {
    data.uf = null;
    data.cidade = null;
  }

  return data;
}

function tratarErro(res, e, contexto) {
  if (e.code === 'DB_NOT_CONFIGURED') {
    return res.status(503).json({ error: 'Banco de dados não configurado' });
  }
  if (e.status) {
    return res.status(e.status).json({ error: e.message });
  }
  if (e.code === '23505') {
    return res.status(409).json({ error: 'Registro duplicado' });
  }
  if (e.code === '23503') {
    return res.status(400).json({ error: 'Referência inválida' });
  }
  if (e.code === '22P02') {
    return res.status(400).json({ error: 'Valor inválido' });
  }
  console.error(`[CRUD] ${contexto}:`, e.message);
  return res.status(500).json({ error: 'Erro interno' });
}

function paginacao(req, max = 2000) {
  const limit = Math.min(parseInt(req.query.limit) || 500, max);
  const offset = Math.max(parseInt(req.query.offset) || 0, 0);
  return { limit, offset };
}

// ── CRUD genérico ───────────────────────────────────────────────────────────

function simpleCrud({
  table,
  columns,
  orderBy = 'created_at DESC',
  scopeColumn = 'empresa_id',
  scopeValue = (req) => req.usuario?.empresa_id ?? null,
  scopeWhere,
  beforeCreate,
  beforeUpdate,
  afterRead,
  afterCreate,
  afterUpdate,
  allowCreate = true,
  allowUpdate = true,
  allowDelete = true,
}) {
  const router = Router();
  // `columns` é a whitelist de escrita, mas a leitura precisa sempre incluir o
  // `id` (o frontend usa o id para editar/excluir e para vincular registros).
  const select = ['id', ...columns, 'created_at'].join(', ');
  const scope = (req) => scopeValue(req);
  const ler = (row) => (row && afterRead ? afterRead(row) : row);

  // Empilha os parâmetros do escopo e devolve a cláusula SQL (ou null).
  const pushScope = (req, params) => {
    if (scopeWhere) return scopeWhere(req, params);
    const sv = scope(req);
    if (sv === null || sv === undefined) return null;
    params.push(sv);
    return `${scopeColumn} = $${params.length}`;
  };

  router.get('/', async (req, res) => {
    try {
      const params = [];
      const where = [];
      const clausulaEscopo = pushScope(req, params);
      if (clausulaEscopo) where.push(clausulaEscopo);
      for (const c of columns) {
        if (req.query[c] !== undefined && req.query[c] !== '') {
          params.push(req.query[c]);
          where.push(`${c} = $${params.length}`);
        }
      }
      const { limit, offset } = paginacao(req);
      const sql = `SELECT ${select} FROM ${table}
                   ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                   ORDER BY ${orderBy}
                   LIMIT ${limit} OFFSET ${offset}`;
      const { rows } = await query(sql, params);
      res.json(rows.map(ler));
    } catch (e) {
      tratarErro(res, e, `${table}.list`);
    }
  });

  router.get('/:id', async (req, res) => {
    try {
      const params = [req.params.id];
      let where = 'id = $1';
      const clausulaEscopo = pushScope(req, params);
      if (clausulaEscopo) where += ` AND ${clausulaEscopo}`;
      const { rows } = await query(`SELECT ${select} FROM ${table} WHERE ${where} LIMIT 1`, params);
      if (!rows[0]) return res.status(404).json({ error: 'Registro não encontrado' });
      res.json(ler(rows[0]));
    } catch (e) {
      tratarErro(res, e, `${table}.get`);
    }
  });

  if (allowCreate) {
    router.post('/', async (req, res) => {
      try {
        let data = pick(req.body, columns);
        if (beforeCreate) data = await beforeCreate(data, req);
        if (scopeColumn === 'empresa_id' && !data.empresa_id) {
          const sv = scope(req);
          if (!sv) return res.status(400).json({ error: 'Usuário sem empresa vinculada' });
          data.empresa_id = sv;
        }
        const { rows } = await insertRow(table, data);
        const criado = ler(rows[0]);
        registrar(req, { acao: 'criar', entidade: table, entidadeId: criado?.id, detalhes: data });
        if (afterCreate) await afterCreate(criado, req);
        res.status(201).json(criado);
      } catch (e) {
        tratarErro(res, e, `${table}.create`);
      }
    });
  }

  if (allowUpdate) {
    router.put('/:id', async (req, res) => {
      try {
        let data = pick(req.body, columns);
        if (beforeUpdate) data = await beforeUpdate(data, req);
        const { rows } = await updateRow(table, req.params.id, data, {
          scopeColumn,
          scopeValue: scope(req),
          scopeWhere: scopeWhere ? (params) => scopeWhere(req, params) : undefined,
        });
        if (!rows[0]) return res.status(404).json({ error: 'Registro não encontrado' });
        registrar(req, { acao: 'atualizar', entidade: table, entidadeId: req.params.id, detalhes: data });
        const atualizado = ler(rows[0]);
        if (afterUpdate) await afterUpdate(atualizado, req);
        res.json(atualizado);
      } catch (e) {
        tratarErro(res, e, `${table}.update`);
      }
    });
  }

  if (allowDelete) {
    router.delete('/:id', async (req, res) => {
      try {
        const { rows } = await deleteRow(table, req.params.id, {
          scopeColumn,
          scopeValue: scope(req),
          scopeWhere: scopeWhere ? (params) => scopeWhere(req, params) : undefined,
        });
        if (!rows[0]) return res.status(404).json({ error: 'Registro não encontrado' });
        registrar(req, { acao: 'excluir', entidade: table, entidadeId: req.params.id });
        res.json({ ok: true });
      } catch (e) {
        tratarErro(res, e, `${table}.delete`);
      }
    });
  }

  return router;
}

// ── Funcionários ────────────────────────────────────────────────────────────

function funcionariosRouter() {
  const router = Router();
  const select = `f.*, d.nome AS departamento_nome, c.nome AS cargo_nome, h.nome AS horario_nome`;
  const joins = `FROM funcionarios f
                 LEFT JOIN departamentos d ON d.id = f.departamento_id
                 LEFT JOIN cargos c ON c.id = f.cargo_id
                 LEFT JOIN horarios h ON h.id = f.horario_id`;

  router.get('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const params = [empresa];
      const where = [EMPRESAS_DO_TENANT('f.empresa_id', 1)];

      if (req.query.ativo !== undefined && req.query.ativo !== '') {
        params.push(req.query.ativo === 'true' || req.query.ativo === '1');
        where.push(`f.ativo = $${params.length}`);
      }
      if (req.query.search) {
        params.push(`%${req.query.search}%`);
        where.push(`(f.nome ILIKE $${params.length} OR f.cpf LIKE $${params.length} OR f.pis LIKE $${params.length})`);
      }
      if (req.query.horario_id) {
        params.push(req.query.horario_id);
        where.push(`f.horario_id = $${params.length}`);
      }
      if (req.query.departamento_id) {
        params.push(req.query.departamento_id);
        where.push(`f.departamento_id = $${params.length}`);
      }

      const { limit, offset } = paginacao(req);
      const { rows } = await query(
        `SELECT ${select} ${joins}
          WHERE ${where.join(' AND ')}
          ORDER BY f.nome
          LIMIT ${limit} OFFSET ${offset}`,
        params
      );
      res.json(rows);
    } catch (e) {
      tratarErro(res, e, 'funcionarios.list');
    }
  });

  // Histórico de horários (antes em localStorage).
  router.get('/:id/hist-horarios', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const { rows } = await query(
        `SELECT id, funcionario_id, horario_id,
                to_char(data_inicio, 'YYYY-MM-DD') AS data_inicio, created_at
           FROM funcionario_hist_horarios
          WHERE empresa_id = $1 AND funcionario_id = $2
          ORDER BY data_inicio ASC`,
        [empresa, req.params.id]
      );
      res.json(rows);
    } catch (e) {
      tratarErro(res, e, 'funcionarios.hist_horarios.list');
    }
  });

  router.put('/:id/hist-horarios', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const lista = Array.isArray(req.body?.historico) ? req.body.historico : [];
      const ehUUID = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v));
      const normalizada = lista
        .filter((h) => h && ehUUID(h.horario_id) && h.data_inicio)
        .slice(0, 500);

      const rows = await withTransaction(async (client) => {
        await client.query(
          'DELETE FROM funcionario_hist_horarios WHERE empresa_id = $1 AND funcionario_id = $2',
          [empresa, req.params.id]
        );
        const inseridos = [];
        for (const h of normalizada) {
          const r = await client.query(
            `INSERT INTO funcionario_hist_horarios
               (empresa_id, funcionario_id, horario_id, data_inicio)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (empresa_id, funcionario_id, horario_id, data_inicio) DO NOTHING
             RETURNING id, funcionario_id, horario_id,
                       to_char(data_inicio, 'YYYY-MM-DD') AS data_inicio`,
            [empresa, req.params.id, h.horario_id, h.data_inicio]
          );
          if (r.rows[0]) inseridos.push(r.rows[0]);
        }
        return inseridos;
      });

      registrar(req, { acao: 'atualizar_hist_horarios', entidade: 'funcionarios', entidadeId: req.params.id, detalhes: { total: rows.length } });
      res.json(rows);
    } catch (e) {
      tratarErro(res, e, 'funcionarios.hist_horarios.replace');
    }
  });

  router.get('/:id', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const { rows } = await query(
        `SELECT ${select} ${joins} WHERE f.id = $1 AND ${EMPRESAS_DO_TENANT('f.empresa_id', 2)} LIMIT 1`,
        [req.params.id, empresa]
      );
      if (!rows[0]) return res.status(404).json({ error: 'Funcionário não encontrado' });
      res.json(rows[0]);
    } catch (e) {
      tratarErro(res, e, 'funcionarios.get');
    }
  });

  router.post('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const body = req.body || {};
      const nome = String(body.nome || '').trim();
      const cpf = somenteDigitos(body.cpf);
      if (!nome || cpf.length !== 11) {
        return res.status(400).json({ error: 'Nome e CPF válido são obrigatórios' });
      }

      const data = {
        empresa_id: await resolverEmpresa(empresa, body.empresa_id),
        nome,
        cpf,
        pis: somenteDigitos(body.pis) || null,
        matricula: body.matricula || null,
        folha: body.folha || null,
        foto: body.foto || null,
        cidade: body.cidade || null,
        uf: body.uf || null,
        cidade_ibge: body.cidade_ibge || null,
        data_admissao: body.data_admissao || null,
        data_demissao: body.data_demissao || null,
        motivo_demissao: body.motivo_demissao || null,
        departamento_id: body.departamento_id || null,
        cargo_id: body.cargo_id || null,
        horario_id: body.horario_id || null,
        data_inicio: body.data_inicio || null,
        ativo: body.ativo !== false,
      };
      if (body.senha) data.senha_hash = await hashSenha(body.senha);

      const { rows } = await insertRow('funcionarios', data, 'id');
      registrar(req, { acao: 'criar', entidade: 'funcionarios', entidadeId: rows[0].id, detalhes: { nome, cpf } });
      const { rows: full } = await query(
        `SELECT ${select} ${joins} WHERE f.id = $1 AND ${EMPRESAS_DO_TENANT('f.empresa_id', 2)}`,
        [rows[0].id, empresa]
      );
      if (full[0]) await syncFuncionario(full[0].id, empresa);
      res.status(201).json(full[0]);
    } catch (e) {
      tratarErro(res, e, 'funcionarios.create');
    }
  });

  router.put('/:id', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const body = req.body || {};
      const data = {};

      const simples = [
        'nome', 'matricula', 'folha', 'foto', 'cidade', 'uf', 'cidade_ibge', 'data_admissao', 'data_demissao',
        'motivo_demissao', 'departamento_id', 'cargo_id', 'horario_id',
        'data_inicio', 'ativo',
      ];
      for (const c of simples) if (body[c] !== undefined) data[c] = body[c];

      if (body.cpf !== undefined) {
        const cpf = somenteDigitos(body.cpf);
        if (cpf.length !== 11) return res.status(400).json({ error: 'CPF inválido' });
        data.cpf = cpf;
      }
      if (body.pis !== undefined) data.pis = somenteDigitos(body.pis) || null;
      if (body.senha !== undefined) data.senha_hash = body.senha ? await hashSenha(body.senha) : null;
      if (body.empresa_id !== undefined) {
        data.empresa_id = await resolverEmpresa(empresa, body.empresa_id);
      }

      const { rows } = await updateRow('funcionarios', req.params.id, data, {
        scopeWhere: (params) => {
          params.push(empresa);
          return EMPRESAS_DO_TENANT('empresa_id', params.length);
        },
        returning: 'id',
      });
      if (!rows[0]) return res.status(404).json({ error: 'Funcionário não encontrado' });

      registrar(req, { acao: 'atualizar', entidade: 'funcionarios', entidadeId: req.params.id, detalhes: data });
      await syncFuncionario(rows[0].id, empresa);
      const { rows: full } = await query(
        `SELECT ${select} ${joins} WHERE f.id = $1 AND ${EMPRESAS_DO_TENANT('f.empresa_id', 2)}`,
        [rows[0].id, empresa]
      );
      res.json(full[0]);
    } catch (e) {
      tratarErro(res, e, 'funcionarios.update');
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const { rows } = await deleteRow('funcionarios', req.params.id, {
        scopeWhere: (params) => {
          params.push(empresa);
          return EMPRESAS_DO_TENANT('empresa_id', params.length);
        },
      });
      if (!rows[0]) return res.status(404).json({ error: 'Funcionário não encontrado' });
      registrar(req, { acao: 'excluir', entidade: 'funcionarios', entidadeId: req.params.id });
      res.json({ ok: true });
    } catch (e) {
      tratarErro(res, e, 'funcionarios.delete');
    }
  });

  return router;
}

// ── Marcações ───────────────────────────────────────────────────────────────

function marcacoesRouter() {
  const router = Router();
  router.use(bloqueioPeriodo);

  router.get('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const params = [empresa];
      const where = ['m.empresa_id = $1'];

      if (req.query.funcionario_id) {
        params.push(req.query.funcionario_id);
        where.push(`m.funcionario_id = $${params.length}`);
      }
      if (req.query.data_inicio) {
        params.push(req.query.data_inicio);
        where.push(`m.data >= $${params.length}`);
      }
      if (req.query.data_fim) {
        params.push(req.query.data_fim);
        where.push(`m.data <= $${params.length}`);
      }
      if (req.query.origem) {
        params.push(req.query.origem);
        where.push(`m.origem = $${params.length}`);
      }

      const { limit, offset } = paginacao(req, 50000);
      const { rows } = await query(
        `SELECT m.id, m.nsr, m.cpf, m.pis,
                to_char(m.data, 'YYYY-MM-DD') AS data,
                to_char(m.hora, 'HH24:MI:SS') AS hora,
                m.equip_id, m.equip_nome, m.origem, m.funcionario_id,
                f.nome AS funcionario_nome, m.created_at
           FROM marcacoes m
           LEFT JOIN funcionarios f ON f.id = m.funcionario_id
          WHERE ${where.join(' AND ')}
          ORDER BY m.data DESC, m.hora DESC
          LIMIT ${limit} OFFSET ${offset}`,
        params
      );
      res.json(rows);
    } catch (e) {
      tratarErro(res, e, 'marcacoes.list');
    }
  });

  router.post('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const b = req.body || {};
      if (!b.data || !b.hora) {
        return res.status(400).json({ error: 'data e hora são obrigatórios' });
      }
      const { rows } = await query(
        `INSERT INTO marcacoes
           (empresa_id, funcionario_id, nsr, cpf, pis, data, hora, equip_id, equip_nome, origem)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT DO NOTHING
         RETURNING id, nsr, to_char(data, 'YYYY-MM-DD') AS data,
                   to_char(hora, 'HH24:MI:SS') AS hora, equip_id, equip_nome, origem`,
        [
          empresa,
          b.funcionario_id || null,
          b.nsr || null,
          somenteDigitos(b.cpf) || null,
          somenteDigitos(b.pis) || null,
          b.data,
          b.hora,
          b.equip_id || null,
          b.equip_nome || null,
          b.origem || 'manual',
        ]
      );
      registrar(req, { acao: 'criar', entidade: 'marcacoes', entidadeId: rows[0]?.id, detalhes: { data: b.data, hora: b.hora, origem: b.origem || 'manual' } });
      res.status(201).json(rows[0] || { ok: true, duplicate: true });
    } catch (e) {
      tratarErro(res, e, 'marcacoes.create');
    }
  });

  router.post('/import', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const lista = Array.isArray(req.body?.marcacoes) ? req.body.marcacoes : [];
      if (!lista.length) return res.status(400).json({ error: 'Lista de marcações vazia' });

      const datas = lista.map((m) => m.data).filter(Boolean).sort();
      if (datas.length) {
        const sobreposto = await periodoFechadoNoIntervalo(empresa, datas[0], datas[datas.length - 1]);
        if (sobreposto) {
          return res.status(409).json({
            error: `Período fechado (${sobreposto.data_inicio} a ${sobreposto.data_fim}). Reabra o período para importar.`,
          });
        }
      }

      const importadas = await withTransaction(async (client) => {
        let count = 0;
        for (const m of lista.slice(0, 50000)) {
          if (!m.data || !m.hora) continue;
          const r = await client.query(
            `INSERT INTO marcacoes
               (empresa_id, funcionario_id, nsr, cpf, pis, data, hora, equip_id, equip_nome, origem)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
             ON CONFLICT DO NOTHING
             RETURNING id`,
            [
              empresa,
              m.funcionario_id || null,
              m.nsr || null,
              somenteDigitos(m.cpf) || null,
              somenteDigitos(m.pis) || null,
              m.data,
              m.hora,
              m.equip_id || null,
              m.equip_nome || null,
              m.origem || 'import',
            ]
          );
          if (r.rowCount) count++;
        }
        return count;
      });

      registrar(req, { acao: 'importar', entidade: 'marcacoes', detalhes: { importadas, total: lista.length } });
      res.json({ importadas, total: lista.length });
    } catch (e) {
      tratarErro(res, e, 'marcacoes.import');
    }
  });

  return router;
}

// ── Correções ───────────────────────────────────────────────────────────────

function correcoesRouter() {
  const router = Router();
  router.use(bloqueioPeriodo);

  router.get('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const params = [empresa];
      const where = ['empresa_id = $1'];
      if (req.query.funcionario_id) {
        params.push(req.query.funcionario_id);
        where.push(`funcionario_id = $${params.length}`);
      }
      if (req.query.data_inicio) {
        params.push(req.query.data_inicio);
        where.push(`data >= $${params.length}`);
      }
      if (req.query.data_fim) {
        params.push(req.query.data_fim);
        where.push(`data <= $${params.length}`);
      }
      const { limit, offset } = paginacao(req, 50000);
      const { rows } = await query(
        `SELECT id, funcionario_id, to_char(data, 'YYYY-MM-DD') AS data,
                batidas_manuais, justificativa, aplicada_em, created_at
           FROM correcoes
          WHERE ${where.join(' AND ')}
          ORDER BY data DESC
          LIMIT ${limit} OFFSET ${offset}`,
        params
      );
      res.json(rows);
    } catch (e) {
      tratarErro(res, e, 'correcoes.list');
    }
  });

  router.post('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const b = req.body || {};
      if (!b.funcionario_id || !b.data) {
        return res.status(400).json({ error: 'funcionario_id e data são obrigatórios' });
      }
      const batidas = Array.isArray(b.batidas_manuais) ? b.batidas_manuais : [];
      const { rows } = await query(
        `INSERT INTO correcoes (empresa_id, funcionario_id, data, batidas_manuais, justificativa, aplicada_em)
         VALUES ($1, $2, $3, $4::time[], $5, now())
         ON CONFLICT (empresa_id, funcionario_id, data)
         DO UPDATE SET batidas_manuais = EXCLUDED.batidas_manuais,
                       justificativa = EXCLUDED.justificativa,
                       aplicada_em = now()
         RETURNING id, funcionario_id, to_char(data, 'YYYY-MM-DD') AS data,
                   batidas_manuais, justificativa, aplicada_em`,
        [empresa, b.funcionario_id, b.data, batidas, b.justificativa || null]
      );
      registrar(req, { acao: 'salvar', entidade: 'correcoes', entidadeId: rows[0]?.id, detalhes: { funcionario_id: b.funcionario_id, data: b.data } });
      res.json(rows[0]);
    } catch (e) {
      tratarErro(res, e, 'correcoes.upsert');
    }
  });

  // Remove pela chave natural (usada pelo frontend ao restaurar um dia).
  router.delete('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const { funcionario_id, data } = req.query;
      if (!funcionario_id || !data) {
        return res.status(400).json({ error: 'funcionario_id e data são obrigatórios' });
      }
      const { rows } = await query(
        `DELETE FROM correcoes
          WHERE empresa_id = $1 AND funcionario_id = $2 AND data = $3
          RETURNING id`,
        [empresa, funcionario_id, data]
      );
      if (!rows[0]) return res.status(404).json({ error: 'Correção não encontrada' });
      registrar(req, { acao: 'excluir', entidade: 'correcoes', entidadeId: rows[0].id, detalhes: { funcionario_id, data } });
      res.json({ ok: true });
    } catch (e) {
      tratarErro(res, e, 'correcoes.deleteByKey');
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const data = await dataDoRegistro('correcoes', req.params.id, empresa);
      if (data && await bloqueadoPeloPeriodo(res, empresa, data)) return;
      const { rows } = await deleteRow('correcoes', req.params.id, {
        scopeColumn: 'empresa_id',
        scopeValue: empresa,
      });
      if (!rows[0]) return res.status(404).json({ error: 'Correção não encontrada' });
      registrar(req, { acao: 'excluir', entidade: 'correcoes', entidadeId: req.params.id });
      res.json({ ok: true });
    } catch (e) {
      tratarErro(res, e, 'correcoes.delete');
    }
  });

  return router;
}

// ── Dias descartados ────────────────────────────────────────────────────────

function diasDescartadosRouter() {
  const router = Router();
  router.use(bloqueioPeriodo);

  router.get('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const params = [empresa];
      const where = ['empresa_id = $1'];
      if (req.query.funcionario_id) {
        params.push(req.query.funcionario_id);
        where.push(`funcionario_id = $${params.length}`);
      }
      const { rows } = await query(
        `SELECT id, funcionario_id, to_char(data, 'YYYY-MM-DD') AS data, motivo, created_at
           FROM dias_descartados
          WHERE ${where.join(' AND ')}
          ORDER BY data DESC`,
        params
      );
      res.json(rows);
    } catch (e) {
      tratarErro(res, e, 'dias_descartados.list');
    }
  });

  router.post('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const b = req.body || {};
      if (!b.funcionario_id || !b.data) {
        return res.status(400).json({ error: 'funcionario_id e data são obrigatórios' });
      }
      const { rows } = await query(
        `INSERT INTO dias_descartados (empresa_id, funcionario_id, data, motivo)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (empresa_id, funcionario_id, data)
         DO UPDATE SET motivo = EXCLUDED.motivo
         RETURNING id, funcionario_id, to_char(data, 'YYYY-MM-DD') AS data, motivo`,
        [empresa, b.funcionario_id, b.data, b.motivo || null]
      );
      registrar(req, { acao: 'salvar', entidade: 'dias_descartados', entidadeId: rows[0]?.id, detalhes: { funcionario_id: b.funcionario_id, data: b.data, motivo: b.motivo } });
      res.json(rows[0]);
    } catch (e) {
      tratarErro(res, e, 'dias_descartados.upsert');
    }
  });

  router.delete('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const { funcionario_id, data } = req.query;
      if (!funcionario_id || !data) {
        return res.status(400).json({ error: 'funcionario_id e data são obrigatórios' });
      }
      const { rows } = await query(
        `DELETE FROM dias_descartados
          WHERE empresa_id = $1 AND funcionario_id = $2 AND data = $3
          RETURNING id`,
        [empresa, funcionario_id, data]
      );
      if (!rows[0]) return res.status(404).json({ error: 'Registro não encontrado' });
      registrar(req, { acao: 'excluir', entidade: 'dias_descartados', entidadeId: rows[0].id, detalhes: { funcionario_id, data } });
      res.json({ ok: true });
    } catch (e) {
      tratarErro(res, e, 'dias_descartados.deleteByKey');
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const data = await dataDoRegistro('dias_descartados', req.params.id, empresa);
      if (data && await bloqueadoPeloPeriodo(res, empresa, data)) return;
      const { rows } = await deleteRow('dias_descartados', req.params.id, {
        scopeColumn: 'empresa_id',
        scopeValue: empresa,
      });
      if (!rows[0]) return res.status(404).json({ error: 'Registro não encontrado' });
      registrar(req, { acao: 'excluir', entidade: 'dias_descartados', entidadeId: req.params.id });
      res.json({ ok: true });
    } catch (e) {
      tratarErro(res, e, 'dias_descartados.delete');
    }
  });

  return router;
}

// ── Marcações descartadas ───────────────────────────────────────────────────

function marcacoesDescartadasRouter() {
  const router = Router();
  router.use(bloqueioPeriodo);

  router.get('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const params = [empresa];
      const where = ['empresa_id = $1'];
      if (req.query.funcionario_id) {
        params.push(req.query.funcionario_id);
        where.push(`funcionario_id = $${params.length}`);
      }
      const { rows } = await query(
        `SELECT id, funcionario_id, to_char(data, 'YYYY-MM-DD') AS data,
                to_char(hora, 'HH24:MI:SS') AS hora, motivo, created_at
           FROM marcacoes_descartadas
          WHERE ${where.join(' AND ')}
          ORDER BY data DESC, hora ASC`,
        params
      );
      res.json(rows);
    } catch (e) {
      tratarErro(res, e, 'marcacoes_descartadas.list');
    }
  });

  router.post('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const b = req.body || {};
      if (!b.funcionario_id || !b.data || !b.hora) {
        return res.status(400).json({ error: 'funcionario_id, data e hora são obrigatórios' });
      }
      const { rows } = await query(
        `INSERT INTO marcacoes_descartadas (empresa_id, funcionario_id, data, hora, motivo)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (empresa_id, funcionario_id, data, hora) DO NOTHING
         RETURNING id, funcionario_id, to_char(data, 'YYYY-MM-DD') AS data,
                   to_char(hora, 'HH24:MI:SS') AS hora, motivo`,
        [empresa, b.funcionario_id, b.data, b.hora, b.motivo || null]
      );
      registrar(req, { acao: 'criar', entidade: 'marcacoes_descartadas', entidadeId: rows[0]?.id, detalhes: { funcionario_id: b.funcionario_id, data: b.data, hora: b.hora } });
      res.status(201).json(rows[0] || { ok: true, duplicate: true });
    } catch (e) {
      tratarErro(res, e, 'marcacoes_descartadas.create');
    }
  });

  router.delete('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const { funcionario_id, data, hora } = req.query;
      if (!funcionario_id || !data || !hora) {
        return res.status(400).json({ error: 'funcionario_id, data e hora são obrigatórios' });
      }
      const { rows } = await query(
        `DELETE FROM marcacoes_descartadas
          WHERE empresa_id = $1 AND funcionario_id = $2 AND data = $3 AND hora = $4
          RETURNING id`,
        [empresa, funcionario_id, data, hora]
      );
      if (!rows[0]) return res.status(404).json({ error: 'Registro não encontrado' });
      registrar(req, { acao: 'excluir', entidade: 'marcacoes_descartadas', entidadeId: rows[0].id, detalhes: { funcionario_id, data, hora } });
      res.json({ ok: true });
    } catch (e) {
      tratarErro(res, e, 'marcacoes_descartadas.deleteByKey');
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const data = await dataDoRegistro('marcacoes_descartadas', req.params.id, empresa);
      if (data && await bloqueadoPeloPeriodo(res, empresa, data)) return;
      const { rows } = await deleteRow('marcacoes_descartadas', req.params.id, {
        scopeColumn: 'empresa_id',
        scopeValue: empresa,
      });
      if (!rows[0]) return res.status(404).json({ error: 'Registro não encontrado' });
      registrar(req, { acao: 'excluir', entidade: 'marcacoes_descartadas', entidadeId: req.params.id });
      res.json({ ok: true });
    } catch (e) {
      tratarErro(res, e, 'marcacoes_descartadas.delete');
    }
  });

  return router;
}

// ── Ajustes de banco de horas ───────────────────────────────────────────────

function bancoAjustesRouter() {
  const router = Router();
  router.use(bloqueioPeriodo);

  router.get('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const params = [empresa];
      const where = ['empresa_id = $1'];
      if (req.query.funcionario_id) {
        params.push(req.query.funcionario_id);
        where.push(`funcionario_id = $${params.length}`);
      }
      const { rows } = await query(
        `SELECT id, funcionario_id, to_char(data, 'YYYY-MM-DD') AS data,
                minutos, motivo, created_at
           FROM banco_horas_ajustes
          WHERE ${where.join(' AND ')}
          ORDER BY data DESC`,
        params
      );
      res.json(rows);
    } catch (e) {
      tratarErro(res, e, 'banco_ajustes.list');
    }
  });

  router.post('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const b = req.body || {};
      if (!b.funcionario_id || !b.data || b.minutos === undefined) {
        return res.status(400).json({ error: 'funcionario_id, data e minutos são obrigatórios' });
      }
      const minutos = parseInt(b.minutos, 10);
      if (!Number.isFinite(minutos)) {
        return res.status(400).json({ error: 'minutos inválido' });
      }
      const { rows } = await query(
        `INSERT INTO banco_horas_ajustes (empresa_id, funcionario_id, data, minutos, motivo)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, funcionario_id, to_char(data, 'YYYY-MM-DD') AS data, minutos, motivo`,
        [empresa, b.funcionario_id, b.data, minutos, b.motivo || null]
      );
      registrar(req, { acao: 'criar', entidade: 'banco_horas_ajustes', entidadeId: rows[0]?.id, detalhes: { funcionario_id: b.funcionario_id, data: b.data, minutos } });
      res.status(201).json(rows[0]);
    } catch (e) {
      tratarErro(res, e, 'banco_ajustes.create');
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const data = await dataDoRegistro('banco_horas_ajustes', req.params.id, empresa);
      if (data && await bloqueadoPeloPeriodo(res, empresa, data)) return;
      const { rows } = await deleteRow('banco_horas_ajustes', req.params.id, {
        scopeColumn: 'empresa_id',
        scopeValue: empresa,
      });
      if (!rows[0]) return res.status(404).json({ error: 'Registro não encontrado' });
      registrar(req, { acao: 'excluir', entidade: 'banco_horas_ajustes', entidadeId: req.params.id });
      res.json({ ok: true });
    } catch (e) {
      tratarErro(res, e, 'banco_ajustes.delete');
    }
  });

  return router;
}

// ── Feriados (com aplicações combináveis) ───────────────────────────────────

function feriadosRouter() {
  const router = Router();

  const TIPOS_FERIADO = ['nacional', 'estadual', 'municipal', 'empresa'];
  const TIPOS_APLICACAO = ['empresa', 'uf', 'cidade', 'departamento', 'horario', 'funcionario'];

  function normalizarAplicacoes(lista) {
    if (!Array.isArray(lista)) return [];
    const vistos = new Set();
    const out = [];
    for (const a of lista) {
      if (!a || !TIPOS_APLICACAO.includes(a.tipo)) continue;
      const valor = String(a.valor || '').trim();
      if (!valor) continue;
      const chave = `${a.tipo}:${valor}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      out.push({ tipo: a.tipo, valor, rotulo: a.rotulo ? String(a.rotulo) : null });
    }
    return out;
  }

  async function substituirAplicacoes(client, feriadoId, aplicacoes) {
    await client.query('DELETE FROM feriado_aplicacoes WHERE feriado_id = $1', [feriadoId]);
    for (const a of aplicacoes) {
      await client.query(
        `INSERT INTO feriado_aplicacoes (feriado_id, tipo, valor, rotulo)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [feriadoId, a.tipo, a.valor, a.rotulo || null]
      );
    }
  }

  router.get('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const { rows } = await query(
        `SELECT f.id, f.nome, to_char(f.data, 'YYYY-MM-DD') AS data, f.tipo,
                f.recorrente, f.uf, f.cidade, f.alvo_empresa_id,
                COALESCE(
                  json_agg(json_build_object('tipo', a.tipo, 'valor', a.valor, 'rotulo', a.rotulo))
                    FILTER (WHERE a.id IS NOT NULL),
                  '[]'
                ) AS aplicacoes
           FROM feriados f
           LEFT JOIN feriado_aplicacoes a ON a.feriado_id = f.id
          WHERE f.empresa_id = $1
          GROUP BY f.id
          ORDER BY f.data ASC`,
        [empresa]
      );
      res.json(rows);
    } catch (e) {
      tratarErro(res, e, 'feriados.list');
    }
  });

  router.post('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const b = req.body || {};
      if (!b.nome || !b.data) {
        return res.status(400).json({ error: 'Nome e data são obrigatórios' });
      }
      const tipo = TIPOS_FERIADO.includes(b.tipo) ? b.tipo : 'municipal';
      const aplicacoes = normalizarAplicacoes(b.aplicacoes);

      const row = await withTransaction(async (client) => {
        const r = await client.query(
          `INSERT INTO feriados (empresa_id, nome, data, tipo, recorrente)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, nome, to_char(data, 'YYYY-MM-DD') AS data, tipo, recorrente`,
          [empresa, b.nome, b.data, tipo, Boolean(b.recorrente)]
        );
        await substituirAplicacoes(client, r.rows[0].id, aplicacoes);
        return { ...r.rows[0], aplicacoes };
      });

      registrar(req, {
        acao: 'criar',
        entidade: 'feriados',
        entidadeId: row.id,
        detalhes: { nome: b.nome, data: b.data, tipo, aplicacoes },
      });
      res.status(201).json(row);
    } catch (e) {
      tratarErro(res, e, 'feriados.create');
    }
  });

  router.put('/:id', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const b = req.body || {};

      const temNome = b.nome !== undefined;
      const temData = b.data !== undefined;
      if ((temNome && !String(b.nome).trim()) || (temData && !b.data)) {
        return res.status(400).json({ error: 'Nome e data não podem ser vazios' });
      }

      const tipo = b.tipo !== undefined
        ? (TIPOS_FERIADO.includes(b.tipo) ? b.tipo : null)
        : null;
      const recorrente = b.recorrente !== undefined ? Boolean(b.recorrente) : null;
      const aplicacoes = Array.isArray(b.aplicacoes) ? normalizarAplicacoes(b.aplicacoes) : null;

      const row = await withTransaction(async (client) => {
        const r = await client.query(
          `UPDATE feriados
              SET nome = COALESCE($1, nome),
                  data = COALESCE($2::date, data),
                  tipo = COALESCE($3, tipo),
                  recorrente = COALESCE($4, recorrente)
            WHERE id = $5 AND empresa_id = $6
            RETURNING id, nome, to_char(data, 'YYYY-MM-DD') AS data, tipo, recorrente`,
          [temNome ? b.nome : null, temData ? b.data : null, tipo, recorrente, req.params.id, empresa]
        );
        if (!r.rows[0]) return null;

        if (aplicacoes !== null) {
          await substituirAplicacoes(client, req.params.id, aplicacoes);
        }

        const { rows: apps } = await client.query(
          'SELECT tipo, valor, rotulo FROM feriado_aplicacoes WHERE feriado_id = $1',
          [req.params.id]
        );
        return { ...r.rows[0], aplicacoes: apps };
      });

      if (!row) return res.status(404).json({ error: 'Feriado não encontrado' });
      registrar(req, {
        acao: 'atualizar',
        entidade: 'feriados',
        entidadeId: req.params.id,
        detalhes: { nome: b.nome, data: b.data, tipo, aplicacoes },
      });
      res.json(row);
    } catch (e) {
      tratarErro(res, e, 'feriados.update');
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const { rows } = await query(
        'DELETE FROM feriados WHERE id = $1 AND empresa_id = $2 RETURNING id',
        [req.params.id, empresa]
      );
      if (!rows[0]) return res.status(404).json({ error: 'Feriado não encontrado' });
      registrar(req, { acao: 'excluir', entidade: 'feriados', entidadeId: req.params.id });
      res.json({ ok: true });
    } catch (e) {
      tratarErro(res, e, 'feriados.delete');
    }
  });

  return router;
}

// ── Justificativas ──────────────────────────────────────────────────────────

function justificativasRouter() {
  const router = Router();
  router.use(bloqueioPeriodo);

  router.get('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const params = [empresa];
      const where = ['j.empresa_id = $1'];

      if (req.query.funcionario_id) {
        params.push(req.query.funcionario_id);
        where.push(`j.funcionario_id = $${params.length}`);
      }
      if (req.query.tipo_id) {
        params.push(req.query.tipo_id);
        where.push(`j.tipo_id = $${params.length}`);
      }
      if (req.query.data_inicio) {
        params.push(req.query.data_inicio);
        where.push(`j.data >= $${params.length}::date`);
      }
      if (req.query.data_fim) {
        params.push(req.query.data_fim);
        where.push(`j.data <= $${params.length}::date`);
      }

      const { rows } = await query(
        `SELECT j.id, j.funcionario_id, j.tipo_id,
                to_char(j.data, 'YYYY-MM-DD') AS data,
                to_char(j.inicio, 'HH24:MI') AS inicio,
                to_char(j.fim, 'HH24:MI') AS fim,
                j.minutos, j.texto, j.cid, j.anexo_url, j.created_at,
                t.nome AS tipo_nome, t.tipo AS tipo_comportamento,
                t.abona_falta, t.abona_horas, t.protege_dsr, t.gera_banco
           FROM justificativas j
           JOIN justificativa_tipos t ON t.id = j.tipo_id
          WHERE ${where.join(' AND ')}
          ORDER BY j.data DESC`,
        params
      );
      res.json(rows);
    } catch (e) {
      tratarErro(res, e, 'justificativas.list');
    }
  });

  router.post('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const b = req.body || {};
      if (!b.funcionario_id || !b.tipo_id || !b.data) {
        return res.status(400).json({ error: 'funcionario_id, tipo_id e data são obrigatórios' });
      }
      const { rows } = await query(
        `INSERT INTO justificativas
           (empresa_id, funcionario_id, tipo_id, data, inicio, fim, minutos, texto, cid, anexo_url, criado_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id, funcionario_id, tipo_id, to_char(data, 'YYYY-MM-DD') AS data,
                   to_char(inicio, 'HH24:MI') AS inicio, to_char(fim, 'HH24:MI') AS fim,
                   minutos, texto, cid, anexo_url`,
        [
          empresa,
          b.funcionario_id,
          b.tipo_id,
          b.data,
          b.inicio || null,
          b.fim || null,
          b.minutos !== undefined && b.minutos !== null && b.minutos !== '' ? parseInt(b.minutos, 10) : null,
          b.texto || null,
          b.cid || null,
          b.anexo_url || null,
          req.usuario.id,
        ]
      );
      registrar(req, {
        acao: 'criar',
        entidade: 'justificativas',
        entidadeId: rows[0].id,
        detalhes: { funcionario_id: b.funcionario_id, data: b.data, tipo_id: b.tipo_id },
      });
      res.status(201).json(rows[0]);
    } catch (e) {
      tratarErro(res, e, 'justificativas.create');
    }
  });

  router.put('/:id', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const b = req.body || {};
      const { rows } = await query(
        `UPDATE justificativas
            SET tipo_id = COALESCE($1, tipo_id),
                data = COALESCE($2::date, data),
                inicio = $3,
                fim = $4,
                minutos = $5,
                texto = $6,
                cid = $7,
                anexo_url = $8
          WHERE id = $9 AND empresa_id = $10
          RETURNING id, funcionario_id, tipo_id, to_char(data, 'YYYY-MM-DD') AS data,
                    to_char(inicio, 'HH24:MI') AS inicio, to_char(fim, 'HH24:MI') AS fim,
                    minutos, texto, cid, anexo_url`,
        [
          b.tipo_id || null,
          b.data || null,
          b.inicio || null,
          b.fim || null,
          b.minutos !== undefined && b.minutos !== null && b.minutos !== '' ? parseInt(b.minutos, 10) : null,
          b.texto || null,
          b.cid || null,
          b.anexo_url || null,
          req.params.id,
          empresa,
        ]
      );
      if (!rows[0]) return res.status(404).json({ error: 'Justificativa não encontrada' });
      registrar(req, { acao: 'atualizar', entidade: 'justificativas', entidadeId: req.params.id });
      res.json(rows[0]);
    } catch (e) {
      tratarErro(res, e, 'justificativas.update');
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const data = await dataDoRegistro('justificativas', req.params.id, empresa);
      if (data && await bloqueadoPeloPeriodo(res, empresa, data)) return;
      const { rows } = await query(
        'DELETE FROM justificativas WHERE id = $1 AND empresa_id = $2 RETURNING id',
        [req.params.id, empresa]
      );
      if (!rows[0]) return res.status(404).json({ error: 'Justificativa não encontrada' });
      registrar(req, { acao: 'excluir', entidade: 'justificativas', entidadeId: req.params.id });
      res.json({ ok: true });
    } catch (e) {
      tratarErro(res, e, 'justificativas.delete');
    }
  });

  return router;
}

// ── Configurações globais da conta ──────────────────────────────────────────

function configuracoesRouter() {
  const router = Router();
  const PADRAO = {
    email_aej: 'desenvolvimento@multicomms.com.br',
    arredondamento_minutos: 0,
    fechamento_horas: 5,
  };

  const normalizar = (body) => {
    const b = body || {};
    const config = {};
    if (b.email_aej !== undefined) {
      const email = String(b.email_aej || '').trim().slice(0, 200);
      config.email_aej = email || PADRAO.email_aej;
    }
    if (b.arredondamento_minutos !== undefined) {
      const n = Number(b.arredondamento_minutos);
      if (!Number.isFinite(n) || n < 0 || n > 60) {
        const err = new Error('Arredondamento deve estar entre 0 e 60 minutos');
        err.status = 400;
        throw err;
      }
      config.arredondamento_minutos = Math.round(n);
    }
    if (b.fechamento_horas !== undefined) {
      const n = Number(b.fechamento_horas);
      if (!Number.isFinite(n) || n < 0 || n > 12) {
        const err = new Error('Fechamento padrão deve estar entre 0 e 12 horas');
        err.status = 400;
        throw err;
      }
      config.fechamento_horas = n;
    }
    return config;
  };

  router.get('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const { rows } = await query(
        'SELECT config FROM configuracoes WHERE empresa_id = $1 LIMIT 1',
        [empresa]
      );
      res.json({ ...PADRAO, ...(rows[0]?.config || {}) });
    } catch (e) {
      tratarErro(res, e, 'configuracoes.get');
    }
  });

  router.put('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const config = normalizar(req.body);
      const { rows } = await query(
        `INSERT INTO configuracoes (empresa_id, config)
         VALUES ($1, $2::jsonb)
         ON CONFLICT (empresa_id)
         DO UPDATE SET config = configuracoes.config || EXCLUDED.config
         RETURNING config`,
        [empresa, JSON.stringify(config)]
      );
      const salvo = { ...PADRAO, ...(rows[0]?.config || {}) };
      registrar(req, {
        acao: 'atualizar',
        entidade: 'configuracoes',
        entidadeId: empresa,
        detalhes: salvo,
      });
      res.json(salvo);
    } catch (e) {
      tratarErro(res, e, 'configuracoes.update');
    }
  });

  return router;
}

// ── Jornada por exceção (horário eventual do dia) ───────────────────────────

function jornadaExcecoesRouter() {
  const router = Router();

  router.get('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const params = [empresa];
      const where = ['j.empresa_id = $1'];

      if (req.query.funcionario_id) {
        params.push(req.query.funcionario_id);
        where.push(`j.funcionario_id = $${params.length}`);
      }
      if (req.query.data_inicio) {
        params.push(req.query.data_inicio);
        where.push(`j.data >= $${params.length}::date`);
      }
      if (req.query.data_fim) {
        params.push(req.query.data_fim);
        where.push(`j.data <= $${params.length}::date`);
      }

      const { rows } = await query(
        `SELECT j.id, j.funcionario_id, to_char(j.data, 'YYYY-MM-DD') AS data,
                j.horario_id, j.motivo, h.nome AS horario_nome
           FROM jornada_excecoes j
           LEFT JOIN horarios h ON h.id = j.horario_id
          WHERE ${where.join(' AND ')}
          ORDER BY j.data DESC`,
        params
      );
      res.json(rows);
    } catch (e) {
      tratarErro(res, e, 'jornada_excecoes.list');
    }
  });

  router.post('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const b = req.body || {};
      if (!b.funcionario_id || !b.data || !b.horario_id) {
        return res.status(400).json({ error: 'funcionario_id, data e horario_id são obrigatórios' });
      }
      if (await bloqueadoPeloPeriodo(res, empresa, b.data)) return;

      const { rows } = await query(
        `INSERT INTO jornada_excecoes (empresa_id, funcionario_id, data, horario_id, motivo, criado_por)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (empresa_id, funcionario_id, data)
         DO UPDATE SET horario_id = EXCLUDED.horario_id,
                       motivo = EXCLUDED.motivo
         RETURNING id, funcionario_id, to_char(data, 'YYYY-MM-DD') AS data, horario_id, motivo`,
        [empresa, b.funcionario_id, b.data, b.horario_id, b.motivo || null, req.usuario.id]
      );

      registrar(req, {
        acao: 'salvar',
        entidade: 'jornada_excecoes',
        entidadeId: rows[0].id,
        detalhes: { funcionario_id: b.funcionario_id, data: b.data, horario_id: b.horario_id },
      });
      res.json(rows[0]);
    } catch (e) {
      tratarErro(res, e, 'jornada_excecoes.upsert');
    }
  });

  router.delete('/', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      const { funcionario_id, data } = req.query;
      if (!funcionario_id || !data) {
        return res.status(400).json({ error: 'funcionario_id e data são obrigatórios' });
      }
      if (await bloqueadoPeloPeriodo(res, empresa, data)) return;

      const { rows } = await query(
        `DELETE FROM jornada_excecoes
          WHERE empresa_id = $1 AND funcionario_id = $2 AND data = $3
          RETURNING id`,
        [empresa, funcionario_id, data]
      );
      if (!rows[0]) return res.status(404).json({ error: 'Exceção não encontrada' });
      registrar(req, { acao: 'excluir', entidade: 'jornada_excecoes', entidadeId: rows[0].id });
      res.json({ ok: true });
    } catch (e) {
      tratarErro(res, e, 'jornada_excecoes.delete');
    }
  });

  return router;
}

// ── Router principal ────────────────────────────────────────────────────────

export function createCadastrosRouter() {
  const router = Router();
  router.use(authWeb);

  // Fase 6: perfil `consulta` só lê. `admin` e `gestor` podem escrever.
  router.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    if (req.usuario?.role === 'consulta') {
      return res.status(403).json({ error: 'Perfil de consulta não pode alterar dados' });
    }
    next();
  });

  router.use('/funcionarios', funcionariosRouter());
  router.use('/empresas', simpleCrud({
    table: 'empresas',
    columns: [
      'razao_social', 'tipo_doc', 'cpf_cnpj', 'endereco', 'bairro', 'cep',
      'cidade', 'estado', 'telefone', 'numero_folha', 'responsavel_nome',
      'responsavel_cpf', 'responsavel_telefone', 'responsavel_email', 'ativo',
    ],
    // A conta (tenant) é a empresa raiz; a listagem mostra a raiz e as filhas.
    scopeColumn: 'tenant_id',
    scopeValue: (req) => req.usuario?.empresa_id ?? null,
    orderBy: 'razao_social ASC',
    // Excluir a raiz quebraria o usuário; filhas são removidas em rota própria.
    allowDelete: false,
    beforeCreate: (data, req) => ({
      ...data,
      cpf_cnpj: somenteDigitos(data.cpf_cnpj),
      tenant_id: req.usuario?.empresa_id ?? null,
    }),
    beforeUpdate: (data) => (
      data.cpf_cnpj !== undefined
        ? { ...data, cpf_cnpj: somenteDigitos(data.cpf_cnpj) }
        : data
    ),
    afterCreate: async (row, req) => {
      await syncEmpresa(row.id, req.usuario?.empresa_id);
    },
    afterUpdate: async (row, req) => {
      await syncEmpresa(row.id, req.usuario?.empresa_id);
    },
  }));

  // Remove uma empresa filha (nunca a raiz da conta).
  router.delete('/empresas/:id', async (req, res) => {
    try {
      const empresa = empresaId(req, res);
      if (!empresa) return;
      if (req.params.id === empresa) {
        return res.status(400).json({ error: 'Não é possível excluir a empresa principal da conta' });
      }
      const { rows: vinculos } = await query(
        'SELECT count(*)::int AS total FROM funcionarios WHERE empresa_id = $1',
        [req.params.id]
      );
      if (vinculos[0]?.total > 0) {
        return res.status(400).json({ error: 'Há funcionários vinculados a esta empresa' });
      }
      const { rows } = await query(
        'DELETE FROM empresas WHERE id = $1 AND tenant_id = $2 RETURNING id',
        [req.params.id, empresa]
      );
      if (!rows[0]) return res.status(404).json({ error: 'Empresa não encontrada' });
      registrar(req, { acao: 'excluir', entidade: 'empresas', entidadeId: req.params.id });
      res.json({ ok: true });
    } catch (e) {
      tratarErro(res, e, 'empresas.delete');
    }
  });

  router.use('/departamentos', simpleCrud({
    table: 'departamentos',
    columns: ['nome'],
    orderBy: 'nome ASC',
  }));
  router.use('/cargos', simpleCrud({
    table: 'cargos',
    columns: ['nome'],
    orderBy: 'nome ASC',
  }));
  router.use('/horarios', simpleCrud({
    table: 'horarios',
    columns: ['nome', 'tipo', 'config', 'ativo', 'parametro_id'],
    orderBy: 'nome ASC',
  }));
  router.use('/parametros', simpleCrud({
    table: 'parametros',
    columns: ['nome', 'config', 'ativo'],
    orderBy: 'nome ASC',
  }));
  router.use('/configuracoes', configuracoesRouter());

  // Integração iZCloud API v1 (status, teste, sincronização e marcações).
  router.get('/izcloud/status', (req, res) => {
    res.json(izcloud.statusConfiguracao());
  });

  router.post('/izcloud/testar', async (req, res) => {
    try {
      const empresas = await izcloud.listarEmpresas();
      res.json({ ok: true, configurado: true, empresas: Array.isArray(empresas) ? empresas.length : 0 });
    } catch (e) {
      res.status(e.status || 502).json({ ok: false, error: e.message });
    }
  });

  router.post('/izcloud/sync', async (req, res) => {
    const raiz = empresaId(req, res);
    if (!raiz) return;
    try {
      res.json(await sincronizarCadastros(raiz));
    } catch (e) {
      tratarErro(res, e, 'izcloud.sync');
    }
  });

  router.post('/izcloud/marcacoes/importar', async (req, res) => {
    const raiz = empresaId(req, res);
    if (!raiz) return;
    try {
      const b = req.body || {};
      res.json(await importarMarcacoesIzcloud({
        raizId: raiz,
        desde: b.data_inicio || b.desde || null,
        ate: b.data_fim || b.ate || null,
        limite: b.limite || 1000,
      }));
    } catch (e) {
      tratarErro(res, e, 'izcloud.marcacoes.importar');
    }
  });

  router.use('/feriados', feriadosRouter());
  router.use('/justificativa-tipos', simpleCrud({
    table: 'justificativa_tipos',
    columns: [
      'nome', 'abreviacao', 'tipo', 'abona_falta', 'abona_horas', 'protege_dsr',
      'gera_banco', 'exige_cid', 'exige_anexo', 'tolerancia_min', 'ativo',
    ],
    orderBy: 'nome ASC',
  }));
  router.use('/motivos-correcao', simpleCrud({
    table: 'motivos_correcao',
    columns: ['descricao', 'ativo'],
    orderBy: 'descricao ASC',
  }));
  router.use('/inconsistencia-tipos', simpleCrud({
    table: 'inconsistencia_tipos',
    columns: ['nome', 'campo', 'valor_min', 'prioridade', 'icone', 'cor', 'ativo'],
    orderBy: 'prioridade ASC, nome ASC',
  }));
  router.use('/equipamentos', simpleCrud({
    table: 'equipamentos',
    columns: [
      'nome', 'modelo', 'num_serie', 'localizacao', 'tipo_conexao', 'ip',
      'porta', 'usuario', 'senha', 'cloud_url', 'api_key', 'cloud_rep_id',
      'observacoes', 'portaria', 'ativo', 'empresa_id', 'device_id', 'idcloud_code',
    ],
    orderBy: 'nome ASC',
    // Equipamentos da conta: raiz + empresas filhas.
    scopeWhere: (req, params) => {
      const raiz = req.usuario?.empresa_id;
      if (!raiz) return null;
      params.push(raiz);
      return EMPRESAS_DO_TENANT('empresa_id', params.length);
    },
    beforeCreate: async (data, req) => ({
      ...data,
      senha: criptografar(data.senha),
      api_key: criptografar(data.api_key),
      empresa_id: await resolverEmpresa(req.usuario?.empresa_id, req.body?.empresa_id),
    }),
    beforeUpdate: async (data, req) => {
      if (data.senha !== undefined) data.senha = criptografar(data.senha);
      if (data.api_key !== undefined) data.api_key = criptografar(data.api_key);
      if (req.body?.empresa_id !== undefined) {
        data.empresa_id = await resolverEmpresa(req.usuario?.empresa_id, req.body.empresa_id);
      }
      return data;
    },
    afterRead: (row) => ({
      ...row,
      senha: descriptografar(row.senha),
      api_key: descriptografar(row.api_key),
    }),
    afterCreate: async (row, req) => {
      await syncEquipamento(row.id, req.usuario?.empresa_id, { equipamento: row });
    },
    afterUpdate: async (row, req) => {
      await syncEquipamento(row.id, req.usuario?.empresa_id, { equipamento: row });
    },
  }));

  // Rotas mais específicas primeiro para evitar conflito de prefixo.
  router.use('/marcacoes-descartadas', marcacoesDescartadasRouter());
  router.use('/marcacoes', marcacoesRouter());
  router.use('/correcoes', correcoesRouter());
  router.use('/dias-descartados', diasDescartadosRouter());
  router.use('/banco-horas/ajustes', bancoAjustesRouter());
  router.use('/justificativas', justificativasRouter());
  router.use('/jornada-excecoes', jornadaExcecoesRouter());

  return router;
}
