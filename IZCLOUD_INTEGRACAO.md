# Integração Multicom Ponto ↔ iZCloud (API v1)

O backend do Multicom Ponto (`ponto-cloud`) consome a **API v1 server-to-server**
do iZCloud para provisionar tenants, sincronizar cadastros e importar marcações
dos REPs (iDClass) e iDFaces.

```
┌──────────────────┐   HTTPS (token JWT curto)   ┌──────────────┐   rede local   ┌─────────┐
│  Multicom Ponto  │ ───────────────────────────► │   iZCloud    │ ─────────────► │   REP   │
│ (ponto-cloud)    │  /api/integracoes/v1/...     │  (Railway)   │  iDCloud/push  │ iDClass │
└──────────────────┘                              └──────────────┘                │ iDFace  │
                                                                                  └─────────┘
```

O usuário final não acessa o iZCloud: o Multicom Ponto usa `client_id` +
`client_secret` próprios da integração `multicom_ponto`.

> O contrato completo da API v1 está no projeto do iZCloud:
> `C:\Producao\iZCloud\docs\INTEGRACAO-API.md`.

---

## 1. Variáveis de ambiente (ponto-cloud / Railway)

| Variável | Obrigatória | Descrição |
|---|---|---|
| `IZCLOUD_URL` | Sim | URL base do iZCloud (ex.: `https://izcloud.exemplo.com`) |
| `IZCLOUD_CLIENT_ID` | Sim | `client_id` da integração `multicom_ponto` |
| `IZCLOUD_CLIENT_SECRET` | Sim | `client_secret` da integração (não é recuperável) |
| `IZCLOUD_TIMEOUT_MS` | Não | Timeout das chamadas (padrão `15000`) |
| `IZCLOUD_TOKEN` | Legado | Usado apenas pelo relay antigo `POST /relay` |
| `REP_TIMEOUT_MS` | Não | Timeout do relay/direto legado (padrão `15000`) |

**Nunca commite** `IZCLOUD_CLIENT_ID` / `IZCLOUD_CLIENT_SECRET`. Configure no
Railway em **Variables** (ou no `.env` local, fora do Git).

Para criar/rotacionar a credencial use, no projeto do iZCloud:

```bash
node criar_integracao.mjs https://SEU_HOST login_admin senha_admin
```

Para validar a credencial:

```bash
IZCLOUD_URL=https://SEU_HOST \
IZCLOUD_CLIENT_ID=... \
IZCLOUD_CLIENT_SECRET=... \
node test_integracao.mjs
```

`GET /api/health` do Multicom Ponto mostra `"izcloud_api": true` quando as três
variáveis estão definidas.

---

## 2. Como o Multicom Ponto usa a API

Cliente: `ponto-cloud/izcloud-client.js`
- obtém token em `POST /api/integracoes/v1/token`;
- mantém o JWT em cache em memória e renova perto de expirar ou em `401`;
- expõe `provisionarEmpresa`, `listarEmpresas`, `consultarEmpresa`,
  `upsertEmpregador`, `upsertFuncionario`, `upsertRep`,
  `definirFuncionariosRep`, `upsertIdface`, `listarUsuariosIdface`,
  `sincronizarIdface`, `listarMarcacoes` etc.

Sincronização: `ponto-cloud/izcloud-sync.js`

### Mapeamento

| Multicom Ponto | iZCloud | `external_id` |
|---|---|---|
| Empresa raiz da conta (`empresas.id` do tenant) | tenant (`external_tenant_id`) | id da empresa raiz |
| Cada empresa (`empresas`) | empregador | `empresas.id` |
| Funcionário (`funcionarios`, ativo) | funcionário | `funcionarios.id` |
| Equipamento iDClass (`equipamentos`) | REP | `equipamentos.id` |
| Equipamento iDFace (`equipamentos`) | iDFace | `equipamentos.id` |
| Funcionários ativos da empresa | vínculo funcionário ↔ REP (`equip_pessoa`) | ids dos funcionários |

- O tenant do iZCloud é provisionado de forma **idempotente** usando o id da
  empresa raiz da conta como `external_tenant_id`.
- Cada empresa local vira um **empregador** dentro desse tenant; funcionários e
  equipamentos enviam `external_empregador_id = empresa_id`.
- iDClass: `serial = num_serie` (obrigatório numérico), `ip`, `porta`,
  `passcode = senha` (descriptografada), `rep_type = portaria` (`1510`/`671`),
  `modo = rep_empurra` (tipo_conexao `idcloud`) ou `nuvem_puxa` (`ip_direto`).
- iDFace: `serial = num_serie`, `device_id` (campo `Device ID (iDFace)`),
  `idcloud_code` (opcional), `portaria` (`671`/`595`); a URL de push devolvida
  pelo iZCloud é gravada em `equipamentos.izcloud_push_url`.
- O vínculo funcionário ↔ REP é atualizado a cada sync de funcionário/equipamento
  com todos os funcionários ativos da empresa do equipamento.

### Sincronização automática

Os cadastros disparam sincronização best-effort (falha de iZCloud não bloqueia
o salvamento local; o erro fica em log e, no caso de equipamento, em
`equipamentos.izcloud_sync_error`):
- criar/atualizar **empresa** → provisiona tenant + upsert empregador;
- criar/atualizar **funcionário** → upsert funcionário + vínculos dos REPs;
- criar/atualizar **equipamento** → upsert REP/iDFace + vínculos.

Migration `ponto-cloud/db/migrations/016_izcloud_integracao.sql` adiciona em
`equipamentos`: `device_id`, `idcloud_code`, `izcloud_push_url`,
`izcloud_sync_at`, `izcloud_sync_error`.

### Endpoints do Multicom Ponto

Todos exigem sessão web (`authWeb`); escrita bloqueada para perfil `consulta`.

```text
GET  /api/izcloud/status
     → { configurado, url_definida, client_id_definido, client_secret_definido }

POST /api/izcloud/testar
     → valida credencial/token listando os tenants da integração

POST /api/izcloud/sync
     → sincroniza todas as empresas, funcionários e equipamentos da conta
       (backfill / correção manual)

POST /api/izcloud/marcacoes/importar
     { "data_inicio": "2026-12-01", "data_fim": "2026-12-31", "limite": 1000 }
     → lê marcações unificadas (iDClass + iDFace) e importa em `marcacoes`
       (deduplicação por equipamento/NSR e vínculo do funcionário por CPF/PIS)
```

Esses controles também aparecem em **Configurações → Integração iZCloud (API v1)**.

---

## 3. Marcações

`GET /api/integracoes/v1/empresas/:externalTenantId/marcacoes?desde=&ate=&limite=`
devolve itens unificados:

```json
{
  "origem": "idclass",
  "tipo_equipamento": "idclass",
  "equipamento_external_id": "uuid-do-equipamento",
  "equipamento_nome": "REP Portaria",
  "documento": "12345678901",
  "nsr": 38558,
  "data_hora": "2026-12-20T08:40:00.000Z",
  "tipo_registro": "3",
  "linha": "0000385583..."
}
```

- A importação usa `data_hora` para extrair `data` e `hora` e grava com
  `ON CONFLICT DO NOTHING` (não duplica NSR já existente do mesmo equipamento).
- Use `data_inicio`/`data_fim` como cursor incremental.

---

## 4. Testes e validação

```bash
# Offline (não precisa de rede/credenciais)
cd ponto-cloud
npm run test:izcloud

# Online (precisa das variáveis reais)
IZCLOUD_URL=... IZCLOUD_CLIENT_ID=... IZCLOUD_CLIENT_SECRET=... \
  node C:\Producao\iZCloud\test_integracao.mjs
```

`test:izcloud` cobre cache/renovação de token, caminhos e payloads dos endpoints.

---

## 5. Relay antigo (`POST /relay`)

`ponto-cloud/rep-relay.js` ainda mantém o modo antigo:
- com `IZCLOUD_URL` definido, envia `POST {IZCLOUD_URL}/relay` com Bearer
  `IZCLOUD_TOKEN`;
- sem `IZCLOUD_URL`, conecta direto no IP do REP.

O relay antigo é legado e não substitui a API v1. O fluxo novo de cadastros e
marcações usa `izcloud-client.js` com `client_id`/`client_secret`.

---

## 6. Pendências / próximos passos

- [ ] Configurar `IZCLOUD_URL`, `IZCLOUD_CLIENT_ID` e `IZCLOUD_CLIENT_SECRET`
      no Railway e rodar `test_integracao.mjs` para validar a credencial.
- [ ] Rodar `npm run migrate` no Railway para aplicar a migration 016.
- [ ] Testar o sync real com os equipamentos/arquivos de `teste-idface/`.
- [ ] Expor download de AFD bruto pela API v1 e webhooks de novas marcações
      (evolução no iZCloud).
- [ ] Avaliar credencial por empresa/filial e escopos mais finos.
