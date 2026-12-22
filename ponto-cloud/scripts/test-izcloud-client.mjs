/**
 * Teste offline do cliente iZCloud API v1 (sem rede/credenciais reais).
 * Valida cache/renovação de token, caminhos e payloads.
 *
 * Uso: npm run test:izcloud
 */

import * as iz from '../izcloud-client.js';

let falhas = 0;
function check(nome, cond, extra = '') {
  if (!cond) { falhas++; console.log('FALHOU:', nome, extra); }
  else console.log('OK:', nome);
}

process.env.IZCLOUD_URL = 'https://izcloud.teste';
process.env.IZCLOUD_CLIENT_ID = 'client_teste';
process.env.IZCLOUD_CLIENT_SECRET = 'secret_teste';

const chamadas = [];
let tokenChamadas = 0;
let forcar401 = false;

function resposta(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body ?? {})),
  };
}

globalThis.fetch = async (url, options = {}) => {
  chamadas.push({ url, method: options.method || 'GET', headers: options.headers || {}, body: options.body ? JSON.parse(options.body) : undefined });
  if (String(url).endsWith('/api/integracoes/v1/token')) {
    tokenChamadas++;
    return resposta(200, { access_token: `tok_${tokenChamadas}`, token_type: 'Bearer', expires_in: 7200 });
  }
  if (forcar401) {
    forcar401 = false;
    return resposta(401, { error: 'expirado' });
  }
  if (String(url).includes('/empresas/t1')) {
    return resposta(200, { ok: true, itens: [] });
  }
  if (String(url).endsWith('/api/integracoes/v1/empresas')) {
    return resposta(201, { ok: true, external_tenant_id: 't1', tenant: 'tenant_0001', novo: true });
  }
  return resposta(200, { ok: true });
};

check('configuracao detectada', iz.configurado() === true, iz.statusConfiguracao());

const emp = await iz.provisionarEmpresa({ external_tenant_id: 't1', nome: 'Empresa Teste' });
check('provisionar empresa', emp.tenant === 'tenant_0001');
check('token chamado uma vez', tokenChamadas === 1, tokenChamadas);
check('empresa recebeu bearer', chamadas[1].headers.Authorization === 'Bearer tok_1', chamadas[1]?.headers);

await iz.upsertEmpregador('t1', 'emp-1', { nome: 'Empregador' });
check('empregador usa endpoint do tenant',
  chamadas.at(-1).url === 'https://izcloud.teste/api/integracoes/v1/empresas/t1/empregadores'
  && chamadas.at(-1).body.external_id === 'emp-1');
check('token reaproveitado do cache', tokenChamadas === 1, tokenChamadas);

await iz.upsertFuncionario('t1', 'func-1', { nome: 'Joao', cpf: '12345678901' });
check('funcionario payload',
  chamadas.at(-1).url.endsWith('/empresas/t1/funcionarios')
  && chamadas.at(-1).body.external_id === 'func-1');

await iz.upsertRep('t1', 'rep-1', { serial: '12345', nome: 'REP' });
check('rep payload',
  chamadas.at(-1).url.endsWith('/empresas/t1/reps')
  && chamadas.at(-1).body.external_id === 'rep-1');

await iz.definirFuncionariosRep('t1', 'rep-1', ['func-1', 'func-2']);
check('vinculo rep funcionarios',
  chamadas.at(-1).method === 'PUT'
  && chamadas.at(-1).url.endsWith('/empresas/t1/reps/rep-1/funcionarios')
  && chamadas.at(-1).body.funcionarios_external_ids.length === 2);

await iz.upsertIdface('t1', 'idf-1', { serial: 'SER', device_id: '123', nome: 'iDFace' });
check('idface payload',
  chamadas.at(-1).url.endsWith('/empresas/t1/idfaces')
  && chamadas.at(-1).body.external_id === 'idf-1');

await iz.listarMarcacoes('t1', { desde: '2026-12-01', ate: '2026-12-31', limite: 500 });
check('marcacoes query string',
  chamadas.at(-1).url.includes('/empresas/t1/marcacoes?desde=2026-12-01&ate=2026-12-31&limite=500'),
  chamadas.at(-1).url);

forcar401 = true;
await iz.listarEmpregadores('t1');
check('renova token em 401', tokenChamadas === 2, tokenChamadas);

console.log(falhas === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${falhas} TESTE(S) FALHARAM`);
process.exit(falhas === 0 ? 0 : 1);
