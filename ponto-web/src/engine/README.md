# Motor de Cálculo — Referência Rápida

Fonte única de cálculo do Multicom Ponto. Tudo em JavaScript puro (sem React), reutilizável no navegador e, futuramente, no backend.

## Fluxo

```
AFD/REP → punch.normalizarMarcacoes → emparelharBatidas
        → schedule.resolverJornadaDoDia
        → tolerance.aplicarTolerancia
        → night.calcularNoturno
        → overtime.calcularExtras
        → absence.calcularFaltas
        → justification.aplicarJustificativas
        → inconsistencies.avaliarInconsistencias
        → dsr.calcularDSR
        → bank.calcularBanco
        → calculator.calcularDia / calcularPeriodo
```

## Convenções

- Datas: `YYYY-MM-DD` (horário local).
- Horas: `HH:MM`.
- Minutos: inteiros.
- `params` pode ser parcial; `normalizarParams` faz merge com `DEFAULT_PARAMS`.
- `pares`: `[{ entrada: { time, minutes, ... }, saida: { time, minutes, ... } | null, completo }]`.
- `ocorrencias`: `[{ tipo, mensagem }]`.
- `memoria`: passos do cálculo para auditoria.

## API principal

### `calcularDia(input)`

Calcula um único dia.

```js
import { calcularDia } from './engine/index.js';

const linha = calcularDia({
  data: '2026-10-30',
  funcionario: { id, cpf, pis, data_inicio },
  horario,                 // objeto do cadastro de horários
  params,                  // parâmetros (parcial)
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }],
  correcao: { batidas_manuais: [], justificativa: '' },
  descartadas: [],         // horários desconsiderados
  diaDesconsiderado: null, // { motivo }
  feriados: [],            // ['2026-11-02']
  jornadaOverride: null,   // { periodos, carga_diaria, folga }
  preAssinaladas: [],      // horários pré-assinalados
  justificativas: [],      // lançamentos do dia (com flags do tipo)
});
```

**Saída (principais campos):**

| Campo | Descrição |
|---|---|
| `data`, `diaSemana`, `tipoDia` | identificação |
| `trabalha`, `motivo` | se o dia é previsto e por quê |
| `batidas`, `batidas_originais`, `batidas_manuais`, `batidas_descartadas` | batidas para a UI |
| `pares`, `valido`, `descartado` | emparelhamento e status |
| `previstoMin`, `carga_esperada` | jornada prevista |
| `trabalhadoMin`, `trabalhadoBrutoMin`, `normaisMin` | horas trabalhadas |
| `extraMin`, `debitoMin`, `faltaMin`, `faltaJustificadaMin`, `atrasoMin` | HE e faltas |
| `abonoMin`, `ajusteMin`, `saldoDiaMin`, `protegeDSR` | efeito das justificativas |
| `justificativas` | lançamentos aplicados e efeito de cada um |
| `extraFaixa1`, `extraFaixa2`, `faixa1Pct`, `faixa2Pct`, `percentualHE` | faixas de HE |
| `extraDiurnoMin`, `extraNoturnoMin` | separação de HE (minutos-relógio; `extraDiurno + extraNoturno = extraMin`) |
| `extrasPorPercentual`, `extrasPorTipoDia` | agrupamento por percentual e quebra por tipo de dia real (virada de data) |
| `noturnoMin`, `noturnoNormalMin`, `noturnoExtraReduzidoMin`, `noturnoTotalMin`, `noturnoPorTipoDia`, `adicionalNoturno`, `horasNoturnas` | noturno: normal × extra × total (reduzidos), divisão por tipo de dia real e relógio |
| `toleranciaMin`, `toleranciaAplicada` | tolerância aplicada |
| `intervaloPrevistoMin`, `intervaloRealMin`, `intervaloFaltanteMin`, `extraIntervaloMin`, `atrasoIntervaloMin`, `pulouAlmoco` | intrajornada |
| `interjornadaMin`, `interjornadaFaltanteMin`, `interjornadaDsrAplicavel`, `interjornadaDsrFaltanteMin`, `interjornadaExtraMin`, `interjornadaSaidaAnterior`, `interjornadaEntradaAtual` | interjornada (11h) e bloco semanal (35h) |
| `ocorrencias`, `memoria` | auditoria |
| `dsrMin`, `dsrDescansoMin`, `bancoMin` | preenchidos no período (`dsrDescansoMin` = horas de descanso do dia; `dsrMin` = reflexo de HE) |
| `total_minutos`, `total_formatado` | compatibilidade com a UI antiga |

### `calcularPeriodo(input)`

Calcula um intervalo de datas para um funcionário.

```js
import { calcularPeriodo } from './engine/index.js';

const resultado = calcularPeriodo({
  funcionario,
  doc: '12345678901',
  marcacoes: [...],
  horario,
  params,
  dataInicio: '2026-10-01',
  dataFim: '2026-10-31',
  correcoes,              // { 'doc_data': { batidas_manuais, justificativa } }
  diasDescartados,        // { 'doc_data': { motivo } }
  marcacoesDescartadas,   // { 'doc_data': ['12:00'] }
  feriados: [],
  jornadas: {},           // { '2026-10-15': { periodos, carga_diaria } }
  preAssinaladas: {},     // { '2026-10-15': ['12:00'] }
  justificativas: [],     // lançamentos do período (filtrados por funcionário_id)
  bancoSaldoInicial: 0,
});
```

**Saída:**

```js
{
  funcionario, doc,
  linhas: [/* calcularDia */],
  totais: {
    totalPrevisto, totalTrabalhado, totalNormais, totalExtra,
    totalFalta, totalFaltaJustificada, totalNoturno, totalNoturnoRelogio,
    totalDSR, totalDSRDescanso, totalAtraso, totalTolerancia, totalExtraDiurno,
    totalExtraNoturno, totalIntervaloFaltante, totalAbono, totalAjuste,
    saldo, saldoAjustado, bancoSaldoFinal,
    // compatibilidade:
    totalEsp, totalTrab, totalHE, totalNot
  },
  dsr: {
    dsrMin, porData, detalhes,        // reflexo de HE (1/6 do total semanal)
    dsrDescansoMin, descansoPorData,  // horas de descanso por dia de DSR
    horasPorDia, diasConfigurados,
  },
  banco: { ativo, saldoInicial, creditoMin, debitoMin, ajusteMin, saldoFinal, porData }
}
```

### `calcularTodos(input)`

Atalho para vários funcionários:

```js
calcularTodos({
  funcionarios, marcacoes, horarios, parametrosMap,
  correcoes, diasDescartados, marcacoesDescartadas,
  feriados, justificativas, dataInicio, dataFim,
});
// → [calcularPeriodo(...), ...]
```

### AFD

```js
import { parseAFD, parseAFDLinhas, validarAFD } from './engine/index.js';

parseAFDLinhas(conteudo);
// → { linhas: [{ nsr, documento, data, hora, dataHora, portaria, tipo }],
//     total, funcionarios, eventos, cabecalho, trailer, ordemNsrQuebrada }

parseAFD(conteudo);
// → { dados, linhas, totalBatidas, totalFuncionarios, nomes, cabecalho }

validarAFD(conteudo);
// → { ok, erros, avisos, resumo: { portaria, versao, empregador, periodo,
//     marcacoes, tipo3, tipo7, funcionarios, funcionariosCadastradosNoRep, eventos } }
```

Aceita tipo 3 (REP-C/REP-A, 1510 e 671), tipo 7 (REP-P), cabeçalho (1),
empregados (5), eventos (6) e trailer (9).

### Justificativas

```js
import { aplicarJustificativas } from './engine/index.js';

const efeito = aplicarJustificativas({
  justificativas,          // lançamentos do dia
  faltaMin,                // débito antes das justificativas
  extraMin,                // extra antes das justificativas
  previstoMin,
});
// → { faltaMin, extraMin, abonoFaltaMin, ajusteMin, bancoMin,
//     protegeDSR, abonaDiaInteiro, itens, temJustificativa }
```

### Inconsistências

```js
import { avaliarInconsistencias } from './engine/index.js';

const encontradas = avaliarInconsistencias(linha, tipos);
// → [{ id, nome, campo, valorMin, valor, prioridade, icone, cor }]
// ordenado por prioridade (menor primeiro)
```

### Utilitários

```js
import {
  toMinutes, formatMinutes, formatDecimalHours,
  parseDate, formatDate, addDays, eachDate,
  weekdayKey, weekdayName, isHoliday, dayType,
  normalizarParams, paramsPadrao,
} from './engine/index.js';
```

## Parâmetros principais (`DEFAULT_PARAMS`)

- `geral`: `fechamento_horas` (fallback de fechamento da madrugada quando o dia do horário não tem `fechamento`), `arredondamento_minutos` e `email_aej` são preenchidos pela aba global **Configurações** (mesclados pelo frontend em `geral`) e usados no motor; `trabalha_feriado` (considerar feriado como dia normal) e `ponto_por_excecao` (reservado, ainda não implementado) ficam em Parâmetros.
- `noturno`: adicional, hora reduzida (`hora_reduzida_ativa`), janela. Turno Noturno sempre aplica o adicional (não há como desligar).
- `horas_extras`: faixas por tipo de dia (`dias_uteis`, `sabados`, `domingos`, `feriados`, `trabalho_em_folga`), separação diurna/noturna (`separar_noturno`) e agrupamento por percentual (`agrupar_por_percentual`). `trabalho_em_folga` tem `ativo` + faixas próprias (ex.: 120%); quando desativado usa o tipo do dia. Parâmetros antigos com `domingos_feriados` são migrados para `domingos` + `feriados`. O cálculo é diário; `acumulo: 'mensal'`/`distribuirExtrasAcumuladas` são legado e não são chamados pelo motor.
- `banco_horas`: piso, teto, controle diário/mensal, multiplicador, `creditos_dias` (dias úteis/sábado/domingo/feriado/folga), `extras_para_banco` (todas/1ª/última faixa), `credito_modo` (integral/excedente/a_partir_limite/percentual com `credito_apos_min`/`credito_percentual`) e débitos separados por `incluir_faltas` (dia inteiro) e `incluir_atrasos` (parcial).
- `faltas_atrasos`: `nao_descontar_faltas_de_normais`. O débito é separado em `faltaMin` (dia inteiro) e `atrasoMin` (parcial); `debitoMin` é o total. Tolerâncias ficam em `clt_art58`; desconto de DSR fica em `dsr`.
- `clt_art58`: método, `tolerancia_entrada_minutos`/`tolerancia_saida_minutos` (simples), `limite_por_batida_minutos`, `limite_diario_minutos`, `janela_minutos`. No modo `clt_completo` segue Art. 58 + Súmula 366/TST (exemplos Secullum): desvio >5min por batida conta automaticamente; desvios ≤5min só contam se a soma diária da coluna passar de 10min; ausência de marcação é falta direta; marcações inesperadas são extra direto; dias compensados ficam fora dessa conta.
- `intervalo`: `tolerancia_minutos`, `interjornada_minima` (padrão `11:00`), `interjornada_extra_ativa`, `interjornada_dsr_ativa`, `interjornada_dsr_minima` (padrão `35:00`), `interjornada_dsr_extra_ativa`.
- `dsr`: `dias_semana` (dois dias do DSR), `horas_total` (total semanal; na semana normal é dividido entre os dias, ex.: 07:00 → 03:30 + 03:30), percentual sobre o reflexo de 1/6 das HE, feriados, módulo, `primeiro_dia_semana`, `descontar_faltas`, `maximo_faltas_horas` (horas na semana; `null` = não descontar; `0` = qualquer falta), `descontar_somente_dia_inteiro`, `modo_desconto` (`integral`/`proporcional`) e `desconto_feriados` (`nunca` / `somente_descanso` / `horas_normais`). Ao perder o DSR, o débito é consolidado em **um único dia** com o total semanal (ex.: 07:00) e `dsrPerdido` só marca esse dia; em semana com feriado, `desconto_feriados` define se desconta no feriado o valor do DSR (`somente_descanso`) ou a carga normal do dia (`horas_normais`), sem duplicar feriado que coincide com dia de DSR. Gera `dsrDebitoMin`/`dsrPerdido` por dia e `dsrDebitoFeriadoMin` no resultado.

## Como adicionar uma regra

1. Adicione o parâmetro em `constants.js` (com default).
2. Implemente no módulo responsável (`tolerance.js`, `overtime.js`, etc.).
3. Exponha o resultado em `calculator.js` (`calcularDia`).
4. Adicione um caso em `scripts/test-engine.mjs`.
5. Se a UI precisar, atualize `ApuracaoTab`/`RelatoriosTab`.

## Testes

```bash
cd ponto-web
npm run test:engine
```

Cobrem: dia normal, HE com faixas, domingo e feriado com percentuais próprios, feriado como dia normal, HE diurna/noturna, agrupamento por percentual, trabalho em folga configurável, tolerância CLT e simples, falta de dia inteiro, noturno, escala cíclica, DSR (2 dias, horas divididas e reflexo de HE em 1/6), banco (piso/teto), justificativas (6 tipos), proteção de DSR, inconsistências configuráveis e AFD 1510/671 (tipo 3, tipo 7, cabeçalho, empregado e trailer). São 149 checks (inclui os 21 exemplos oficiais do Secullum do Art. 58).

## Compatibilidade

- `src/PontoEngine.js` reexporta `parseAFD` e `parseMinutosToHHMM`.
- `src/cadastros/parametrosUtils.js` mantém a API antiga (`calcHorasExtras`, `aplicarTolerancia`, etc.) delegando ao motor.
