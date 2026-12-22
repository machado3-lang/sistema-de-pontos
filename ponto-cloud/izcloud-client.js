/**
 * Cliente server-to-server da API v1 do iZCloud.
 *
 * Variáveis de ambiente (nunca commitar valores):
 *   IZCLOUD_URL           URL base do iZCloud (ex.: https://izcloud.exemplo.com)
 *   IZCLOUD_CLIENT_ID     client_id da integração multicom_ponto
 *   IZCLOUD_CLIENT_SECRET client_secret da integração
 *   IZCLOUD_TIMEOUT_MS    timeout das chamadas (padrão 15000)
 *
 * O token é um JWT curto (padrão 2h) mantido em cache em memória e renovado
 * automaticamente perto de expirar ou em caso de 401.
 */

const TOKEN_MARGIN_MS = 60 * 1000;
let tokenCache = { token: '', expiresAt: 0 };

function baseUrl() {
  return String(process.env.IZCLOUD_URL || '').replace(/\/+$/, '');
}

function clientId() {
  return String(process.env.IZCLOUD_CLIENT_ID || '').trim();
}

function clientSecret() {
  return String(process.env.IZCLOUD_CLIENT_SECRET || '').trim();
}

function timeoutMs() {
  return Number(process.env.IZCLOUD_TIMEOUT_MS) || 15000;
}

export function configurado() {
  return Boolean(baseUrl() && clientId() && clientSecret());
}

export function statusConfiguracao() {
  return {
    configurado: configurado(),
    url_definida: Boolean(baseUrl()),
    client_id_definido: Boolean(clientId()),
    client_secret_definido: Boolean(clientSecret()),
  };
}

export function limparTokenCache() {
  tokenCache = { token: '', expiresAt: 0 };
}

async function erroDaResposta(res, texto) {
  let dados = null;
  try { dados = texto ? JSON.parse(texto) : null; } catch { /* texto puro */ }
  const msg = dados?.error || texto?.slice(0, 500) || `HTTP ${res.status}`;
  const err = new Error(`${res.status} ${msg}`);
  err.status = res.status;
  err.data = dados;
  return err;
}

async function buscarToken() {
  const base = baseUrl();
  if (!base || !clientId() || !clientSecret()) {
    const err = new Error('Integração iZCloud não configurada (IZCLOUD_URL / IZCLOUD_CLIENT_ID / IZCLOUD_CLIENT_SECRET).');
    err.status = 503;
    throw err;
  }
  const res = await fetch(`${base}/api/integracoes/v1/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: clientId(), client_secret: clientSecret() }),
    signal: AbortSignal.timeout(timeoutMs()),
  });
  const texto = await res.text();
  if (!res.ok) throw await erroDaResposta(res, texto);
  let dados;
  try { dados = JSON.parse(texto); } catch { dados = null; }
  if (!dados?.access_token) {
    const err = new Error('Resposta de token do iZCloud sem access_token');
    err.status = 502;
    throw err;
  }
  const expiresIn = Number(dados.expires_in) || 7200;
  tokenCache = {
    token: dados.access_token,
    expiresAt: Date.now() + Math.max(0, expiresIn * 1000 - TOKEN_MARGIN_MS),
  };
  return tokenCache.token;
}

export async function obterToken({ forcar = false } = {}) {
  if (!forcar && tokenCache.token && Date.now() < tokenCache.expiresAt) {
    return tokenCache.token;
  }
  return buscarToken();
}

async function api(path, { method = 'GET', body, tentarRenovar = true } = {}) {
  const token = await obterToken();
  const base = baseUrl();
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs()),
  });
  const texto = await res.text();
  if (res.status === 401 && tentarRenovar) {
    limparTokenCache();
    return api(path, { method, body, tentarRenovar: false });
  }
  if (!res.ok) throw await erroDaResposta(res, texto);
  if (!texto) return null;
  try { return JSON.parse(texto); } catch { return texto; }
}

function qs(params = {}) {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') search.set(k, String(v));
  }
  const s = search.toString();
  return s ? `?${s}` : '';
}

function tenantPath(externalTenantId, suffix = '') {
  return `/api/integracoes/v1/empresas/${encodeURIComponent(String(externalTenantId || ''))}${suffix}`;
}

// ── Empresas / tenants ──────────────────────────────────────────────────────

export function listarEmpresas() {
  return api('/api/integracoes/v1/empresas');
}

export function provisionarEmpresa(dados = {}) {
  return api('/api/integracoes/v1/empresas', { method: 'POST', body: dados });
}

export function consultarEmpresa(externalTenantId) {
  return api(tenantPath(externalTenantId));
}

// ── Empregadores ────────────────────────────────────────────────────────────

export function listarEmpregadores(externalTenantId) {
  return api(tenantPath(externalTenantId, '/empregadores'));
}

export function upsertEmpregador(externalTenantId, externalId, dados = {}) {
  return api(tenantPath(externalTenantId, '/empregadores'), {
    method: 'POST',
    body: { ...dados, external_id: String(externalId) },
  });
}

// ── Funcionários ────────────────────────────────────────────────────────────

export function listarFuncionarios(externalTenantId) {
  return api(tenantPath(externalTenantId, '/funcionarios'));
}

export function upsertFuncionario(externalTenantId, externalId, dados = {}) {
  return api(tenantPath(externalTenantId, '/funcionarios'), {
    method: 'POST',
    body: { ...dados, external_id: String(externalId) },
  });
}

// ── REPs iDClass ────────────────────────────────────────────────────────────

export function listarReps(externalTenantId) {
  return api(tenantPath(externalTenantId, '/reps'));
}

export function upsertRep(externalTenantId, externalId, dados = {}) {
  return api(tenantPath(externalTenantId, '/reps'), {
    method: 'POST',
    body: { ...dados, external_id: String(externalId) },
  });
}

export function listarFuncionariosRep(externalTenantId, externalRepId) {
  return api(tenantPath(externalTenantId, `/reps/${encodeURIComponent(String(externalRepId))}/funcionarios`));
}

export function definirFuncionariosRep(externalTenantId, externalRepId, funcionariosExternalIds = []) {
  return api(tenantPath(externalTenantId, `/reps/${encodeURIComponent(String(externalRepId))}/funcionarios`), {
    method: 'PUT',
    body: { funcionarios_external_ids: funcionariosExternalIds.map(String) },
  });
}

// ── iDFace ──────────────────────────────────────────────────────────────────

export function listarIdfaces(externalTenantId) {
  return api(tenantPath(externalTenantId, '/idfaces'));
}

export function upsertIdface(externalTenantId, externalId, dados = {}) {
  return api(tenantPath(externalTenantId, '/idfaces'), {
    method: 'POST',
    body: { ...dados, external_id: String(externalId) },
  });
}

export function listarUsuariosIdface(externalTenantId, externalId, { comFoto = false } = {}) {
  const query = comFoto ? qs({ comFoto: 1 }) : '';
  return api(tenantPath(externalTenantId, `/idfaces/${encodeURIComponent(String(externalId))}/usuarios${query}`));
}

export function sincronizarIdface(externalTenantId, externalId) {
  return api(tenantPath(externalTenantId, `/idfaces/${encodeURIComponent(String(externalId))}/sincronizar`), {
    method: 'POST',
    body: {},
  });
}

// ── Marcações ───────────────────────────────────────────────────────────────

export function listarMarcacoes(externalTenantId, { desde, ate, limite } = {}) {
  return api(tenantPath(externalTenantId, `/marcacoes${qs({ desde, ate, limite })}`));
}
