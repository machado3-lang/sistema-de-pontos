const E = await import('../src/engine/index.js');

let falhas = 0;
function check(nome, cond, extra = '') {
  if (!cond) { falhas++; console.log('FALHOU:', nome, extra); }
  else console.log('OK:', nome);
}

const dias = {
  seg: { ativo: true, periodos: [{ entrada: '08:00', saida: '12:00' }, { entrada: '13:00', saida: '17:00' }] },
  ter: { ativo: true, periodos: [{ entrada: '08:00', saida: '12:00' }, { entrada: '13:00', saida: '17:00' }] },
  qua: { ativo: true, periodos: [{ entrada: '08:00', saida: '12:00' }, { entrada: '13:00', saida: '17:00' }] },
  qui: { ativo: true, periodos: [{ entrada: '08:00', saida: '12:00' }, { entrada: '13:00', saida: '17:00' }] },
  sex: { ativo: true, periodos: [{ entrada: '08:00', saida: '12:00' }, { entrada: '13:00', saida: '17:00' }] },
  sab: { ativo: false, periodos: [] },
  dom: { ativo: false, periodos: [] },
};
const horario = { id: 1, tipo: 'Fixa', ativo: true, dias };
const params = {};

const diaNormal = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario, params,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '17:00' }],
});
check('dia normal previsto 480', diaNormal.previstoMin === 480, diaNormal.previstoMin);
check('dia normal trabalhado 480', diaNormal.trabalhadoMin === 480, diaNormal.trabalhadoMin);
check('dia normal sem extra', diaNormal.extraMin === 0, diaNormal.extraMin);
check('dia normal sem falta', diaNormal.faltaMin === 0, diaNormal.faltaMin);

const diaExtra = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario, params,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '19:00' }],
});
check('extra 120 min', diaExtra.extraMin === 120, diaExtra.extraMin);
check('extra faixa1 120', diaExtra.extraFaixa1 === 120, diaExtra.extraFaixa1);
check('extra 50%', diaExtra.faixa1Pct === 50, diaExtra.faixa1Pct);

const diaTol5 = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario, params,
  marcacoes: [{ hora: '08:05' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '17:00' }],
});
check('tolerancia 5 min sem falta', diaTol5.faltaMin === 0, diaTol5.faltaMin);
check('tolerancia 5 min registrada', diaTol5.toleranciaMin === 5, diaTol5.toleranciaMin);

const diaTol15 = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario, params,
  marcacoes: [{ hora: '08:15' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '17:00' }],
});
check('atraso 15 min gera atraso 15', diaTol15.atrasoMin === 15 && diaTol15.faltaMin === 0 && diaTol15.debitoMin === 15, { atraso: diaTol15.atrasoMin, falta: diaTol15.faltaMin, debito: diaTol15.debitoMin });

// Exemplos oficiais do Secullum (Art. 58 CLT + Súmula 366/TST)
const todosOsDias = (periodos) => Object.fromEntries(
  ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'].map((k) => [k, { ativo: true, periodos }])
);
const horarioSec1 = { id: 31, tipo: 'Fixa', ativo: true, dias: todosOsDias([{ entrada: '08:00', saida: '11:00' }, { entrada: '13:00', saida: '18:00' }]) };
const horarioSec2 = { id: 32, tipo: 'Fixa', ativo: true, dias: todosOsDias([{ entrada: '08:00', saida: '12:00' }, { entrada: '13:00', saida: '17:00' }]) };
const exemplosArt58 = [
  ['Sec1 Ex1', horarioSec1, ['07:55', '11:05', '12:55', '18:05'], 20, 0],
  ['Sec1 Ex2', horarioSec1, ['07:55', '11:05', '13:00', '18:00'], 0, 0],
  ['Sec1 Ex3', horarioSec1, ['07:52', '11:02', '13:09', '18:05'], 15, 9],
  ['Sec1 Ex4', horarioSec1, ['07:56', '10:57', '13:04', '18:02'], 0, 0],
  ['Sec1 Ex5', horarioSec1, ['07:30', '10:57'], 30, 300],
  ['Sec1 Ex6', horarioSec1, ['07:56', '11:04', '20:00', '22:00'], 120, 300],
  ['Sec1 Ex7', horarioSec1, ['06:00', '10:56', '13:03', '17:56'], 120, 11],
  ['Sec1 Ex8', horarioSec1, ['07:54', '11:01', '12:59', '17:59'], 6, 0],
  ['Sec2 07/08', horarioSec2, ['07:55', '12:05', '13:00', '17:00'], 0, 0],
  ['Sec2 08/08', horarioSec2, ['07:55', '12:05', '13:00', '17:05'], 15, 0],
  ['Sec2 09/08', horarioSec2, ['07:50', '12:00', '13:00', '17:00'], 10, 0],
  ['Sec2 10/08', horarioSec2, ['07:55', '12:05', '13:00', '17:01'], 11, 0],
  ['Sec2 11/08', horarioSec2, ['07:58', '12:05', '12:59', '17:02'], 0, 0],
  ['Sec2 12/08', horarioSec2, ['07:51', '12:02', '13:09', '17:00'], 11, 9],
  ['Sec2 13/08', horarioSec2, ['07:51', '11:59', '13:09', '17:00'], 9, 9],
  ['Sec2 14/08', horarioSec2, ['07:52', '11:58', '13:09', '17:05'], 13, 11],
  ['Sec2 15/08', horarioSec2, ['08:04', '11:54'], 0, 246],
  ['Sec2 16/08', horarioSec2, ['08:03', '11:57', '13:03', '17:05'], 0, 0],
  ['Sec2 17/08', horarioSec2, ['08:03', '11:57', '13:03', '17:06', '19:00', '19:04'], 10, 0],
  ['Sec2 18/08', horarioSec2, ['08:04', '18:06'], 366, 240],
  ['Sec2 19/08', horarioSec2, ['06:30', '11:51', '13:02', '18:10'], 160, 11],
];
for (const [nome, h, batidas, expExtra, expFalta] of exemplosArt58) {
  const r = E.calcularDia({ data: '2026-10-30', funcionario: {}, horario: h, params: {}, marcacoes: batidas.map(hora => ({ hora })) });
  check(nome, r.extraMin === expExtra && r.debitoMin === expFalta, { extra: r.extraMin, debito: r.debitoMin });
}

const diaFalta = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario, params, marcacoes: [],
});
check('falta dia inteiro 480', diaFalta.faltaMin === 480, diaFalta.faltaMin);

const diaJustificado = E.calcularDia({
  data: '2026-10-30', funcionario: { id: 'f1' }, horario, params, marcacoes: [],
  justificativas: [{
    id: 1, funcionario_id: 'f1', data: '2026-10-30',
    tipo_comportamento: 'dia_inteiro', abona_falta: true,
  }],
});
check('justificativa dia inteiro abona falta', diaJustificado.faltaMin === 0, diaJustificado.faltaMin);
check('justificativa dia inteiro abono 480', diaJustificado.abonoMin === 480, diaJustificado.abonoMin);
check('justificativa dia inteiro total JUSTIFICADA', diaJustificado.total_formatado === 'JUSTIFICADA', diaJustificado.total_formatado);

const diaPeriodoJust = E.calcularDia({
  data: '2026-10-30', funcionario: { id: 'f1' }, horario, params,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '16:00' }],
  justificativas: [{
    id: 2, funcionario_id: 'f1', data: '2026-10-30',
    tipo_comportamento: 'periodo', inicio: '08:00', fim: '09:00',
  }],
});
check('justificativa periodo abona 60', diaPeriodoJust.abonoMin === 60, diaPeriodoJust.abonoMin);
check('justificativa periodo zera falta', diaPeriodoJust.faltaMin === 0, diaPeriodoJust.faltaMin);

const diaHorasJust = E.calcularDia({
  data: '2026-10-30', funcionario: { id: 'f1' }, horario, params,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '16:00' }],
  justificativas: [{
    id: 3, funcionario_id: 'f1', data: '2026-10-30',
    tipo_comportamento: 'horas', abona_horas: true, minutos: 30,
  }],
});
check('justificativa horas abona 30', diaHorasJust.abonoMin === 30, diaHorasJust.abonoMin);
check('justificativa horas falta 30', diaHorasJust.atrasoMin === 30 && diaHorasJust.debitoMin === 30, { atraso: diaHorasJust.atrasoMin, debito: diaHorasJust.debitoMin });

const diaAjuste = E.calcularDia({
  data: '2026-10-30', funcionario: { id: 'f1' }, horario, params,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '16:00' }],
  justificativas: [{
    id: 4, funcionario_id: 'f1', data: '2026-10-30',
    tipo_comportamento: 'ajuste', minutos: -30,
  }],
});
check('justificativa ajuste -30', diaAjuste.ajusteMin === -30, diaAjuste.ajusteMin);
check('justificativa ajuste saldo -90', diaAjuste.saldoDiaMin === -90, diaAjuste.saldoDiaMin);

const diaBancoJust = E.calcularDia({
  data: '2026-10-30', funcionario: { id: 'f1' }, horario, params,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '19:00' }],
  justificativas: [{
    id: 5, funcionario_id: 'f1', data: '2026-10-30',
    tipo_comportamento: 'banco', gera_banco: true,
  }],
});
check('justificativa banco reloca extra', diaBancoJust.extraMin === 0, diaBancoJust.extraMin);
check('justificativa banco credita 120', diaBancoJust.bancoAjusteMin === 120, diaBancoJust.bancoAjusteMin);

const linhasDSRBase = [
  { data: '2026-10-26', tipoDia: 'dias_uteis', extraMin: 0, faltaMin: 0 },
  { data: '2026-10-27', tipoDia: 'dias_uteis', extraMin: 0, faltaMin: 0 },
  { data: '2026-10-28', tipoDia: 'dias_uteis', extraMin: 0, faltaMin: 0 },
  { data: '2026-10-29', tipoDia: 'dias_uteis', extraMin: 0, faltaMin: 0 },
  { data: '2026-10-30', tipoDia: 'dias_uteis', extraMin: 0, faltaMin: 480, protegeDSR: true },
  { data: '2026-11-01', tipoDia: 'domingos_feriados', extraMin: 120, faltaMin: 0 },
];
const dsrSemProtecao = E.calcularDSR({
  linhas: linhasDSRBase.map((l) => ({ ...l, protegeDSR: false })),
  params: { dsr: { descontar_faltas: true, faltas_para_perder_dsr: 1 } },
});
const dsrComProtecao = E.calcularDSR({
  linhas: linhasDSRBase,
  params: { dsr: { descontar_faltas: true, faltas_para_perder_dsr: 1 } },
});
check('dsr desconta falta sem protecao', dsrSemProtecao.detalhes[0].diasComFalta === 1, dsrSemProtecao.detalhes[0].diasComFalta);
check('dsr protegido ignora falta', dsrComProtecao.detalhes[0].diasComFalta === 0, dsrComProtecao.detalhes[0].diasComFalta);

const incTipos = [
  { id: 'i1', nome: 'Batida ímpar', campo: 'batida', prioridade: 1, ativo: true },
  { id: 'i2', nome: 'Atraso 10', campo: 'atraso', valor_min: 10, prioridade: 3, ativo: true },
  { id: 'i3', nome: 'Extra 120', campo: 'extra', valor_min: 120, prioridade: 4, ativo: true },
];
const incDia = E.avaliarInconsistencias({ valido: false, atrasoMin: 15, extraMin: 0 }, incTipos);
check('inconsistencia batida impar', incDia.some((i) => i.campo === 'batida'), incDia);
check('inconsistencia atraso', incDia.some((i) => i.campo === 'atraso' && i.valor === 15), incDia);
check('inconsistencia extra nao dispara', !incDia.some((i) => i.campo === 'extra'), incDia);
check('inconsistencia prioridade', incDia[0]?.campo === 'batida', incDia);
const incExtra = E.avaliarInconsistencias({ valido: true, atrasoMin: 0, extraMin: 130 }, incTipos);
check('inconsistencia extra dispara', incExtra.some((i) => i.campo === 'extra' && i.valor === 130), incExtra);

const diaTiers = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario, params,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '21:00' }],
});
check('extra 240 min', diaTiers.extraMin === 240, diaTiers.extraMin);
check('faixa1 120', diaTiers.extraFaixa1 === 120, diaTiers.extraFaixa1);
check('faixa2 120', diaTiers.extraFaixa2 === 120, diaTiers.extraFaixa2);
check('percentual medio 75', diaTiers.percentualHE === 75, diaTiers.percentualHE);

const diaFeriado = E.calcularDia({
  data: '2026-11-02', funcionario: {}, horario, params,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }],
});
check('feriado nao previsto', diaFeriado.previstoMin === 0, diaFeriado.previstoMin);
check('feriado trabalhado vira extra 240', diaFeriado.extraMin === 240, diaFeriado.extraMin);
check('feriado extra 100%', diaFeriado.percentualHE === 100, diaFeriado.percentualHE);

const horarioDomingo = {
  id: 6, tipo: 'Fixa', ativo: true,
  dias: { ...dias, dom: { ativo: true, periodos: [{ entrada: '08:00', saida: '12:00' }, { entrada: '13:00', saida: '17:00' }] } },
};
const diaDomingoExtra = E.calcularDia({
  data: '2026-11-01', funcionario: {}, horario: horarioDomingo,
  params: { horas_extras: { domingos: { faixa1_limite: 0, faixa1_pct: 60, faixa2_pct: 60 } } },
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '19:00' }],
});
check('domingo usa percentual proprio', diaDomingoExtra.percentualHE === 60, diaDomingoExtra.percentualHE);

const diaFeriadoPct = E.calcularDia({
  data: '2026-11-02', funcionario: {}, horario, params: { horas_extras: { feriados: { faixa1_limite: 0, faixa1_pct: 70, faixa2_pct: 70 } } },
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '17:00' }],
});
check('feriado usa percentual proprio', diaFeriadoPct.percentualHE === 70 && diaFeriadoPct.previstoMin === 0, { pct: diaFeriadoPct.percentualHE, prev: diaFeriadoPct.previstoMin });

const diaFeriadoNormal = E.calcularDia({
  data: '2026-11-02', funcionario: {}, horario,
  params: {
    geral: { trabalha_feriado: true },
    horas_extras: {
      dias_uteis: { faixa1_limite: 120, faixa1_pct: 50, faixa2_pct: 100 },
      feriados: { faixa1_limite: 0, faixa1_pct: 70, faixa2_pct: 70 },
    },
  },
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '19:00' }],
});
check('feriado como normal tem previsto', diaFeriadoNormal.previstoMin === 480, diaFeriadoNormal.previstoMin);
check('feriado como normal usa percentual de dia util', diaFeriadoNormal.extraMin === 120 && diaFeriadoNormal.percentualHE === 50, { extra: diaFeriadoNormal.extraMin, pct: diaFeriadoNormal.percentualHE });

const paramsLegado = E.normalizarParams({ horas_extras: { domingos_feriados: { faixa1_limite: 0, faixa1_pct: 85, faixa2_pct: 85 } } });
check('legado domingos_feriados migra para domingos', paramsLegado.horas_extras.domingos.faixa1_pct === 85, paramsLegado.horas_extras.domingos);
check('legado domingos_feriados migra para feriados', paramsLegado.horas_extras.feriados.faixa1_pct === 85, paramsLegado.horas_extras.feriados);

const horarioNoturno = {
  id: 2, tipo: 'Turno Noturno', ativo: true, adicional_noturno: 20,
  dias: { ...dias, seg: { ativo: true, periodos: [{ entrada: '22:00', saida: '05:00' }] } },
};
const periodoNoturno = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario: horarioNoturno, params,
  dataInicio: '2026-10-26', dataFim: '2026-10-27',
  marcacoes: [
    { data: '2026-10-26', hora: '22:00' },
    { data: '2026-10-27', hora: '05:00' },
  ],
});
const linhaNoturna = periodoNoturno.linhas.find((l) => l.data === '2026-10-26');
check('noturno trabalhado 420', linhaNoturna.trabalhadoMin === 420, linhaNoturna.trabalhadoMin);
check('noturno reduzido 480', Math.round(linhaNoturna.noturnoMin) === 480, linhaNoturna.noturnoMin);
check('noturno normal e total', linhaNoturna.noturnoNormalMin === 480 && linhaNoturna.noturnoExtraReduzidoMin === 0 && linhaNoturna.noturnoTotalMin === 480, { n: linhaNoturna.noturnoNormalMin, e: linhaNoturna.noturnoExtraReduzidoMin, t: linhaNoturna.noturnoTotalMin });

const paramsJanelaLonga = { clt_art58: { janela_minutos: 600 } };
const diaExtraNoturno = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario, params: paramsJanelaLonga,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '23:00' }],
});
check('extra diurna e noturna separadas', diaExtraNoturno.extraMin === 360 && diaExtraNoturno.extraNoturnoMin === 60 && diaExtraNoturno.extraDiurnoMin === 300, { total: diaExtraNoturno.extraMin, d: diaExtraNoturno.extraDiurnoMin, n: diaExtraNoturno.extraNoturnoMin });
check('noturno no extra reduzido separado', diaExtraNoturno.noturnoNormalMin === 0 && diaExtraNoturno.noturnoExtraReduzidoMin === 69 && diaExtraNoturno.noturnoTotalMin === 69, { n: diaExtraNoturno.noturnoNormalMin, e: diaExtraNoturno.noturnoExtraReduzidoMin, t: diaExtraNoturno.noturnoTotalMin });

const paramsNoturnoExtra = { geral: { fechamento_horas: 7 } };
const periodoNoturnoExtra = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario: horarioNoturno, params: paramsNoturnoExtra,
  dataInicio: '2026-10-26', dataFim: '2026-10-26',
  marcacoes: [{ data: '2026-10-26', hora: '22:00' }, { data: '2026-10-27', hora: '06:00' }],
});
const linhaNoturnaExtra = periodoNoturnoExtra.linhas[0];
check('extra apos janela noturna e diurna', linhaNoturnaExtra.extraMin === 60 && linhaNoturnaExtra.extraNoturnoMin === 0 && linhaNoturnaExtra.extraDiurnoMin === 60, { total: linhaNoturnaExtra.extraMin, d: linhaNoturnaExtra.extraDiurnoMin, n: linhaNoturnaExtra.extraNoturnoMin });
check('noturno normal sem extra noturno', linhaNoturnaExtra.noturnoNormalMin === 480 && linhaNoturnaExtra.noturnoExtraReduzidoMin === 0 && linhaNoturnaExtra.noturnoTotalMin === 480, { n: linhaNoturnaExtra.noturnoNormalMin, e: linhaNoturnaExtra.noturnoExtraReduzidoMin, t: linhaNoturnaExtra.noturnoTotalMin });

const diaDiaUtilPct100 = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario, params,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '21:00' }],
});
const diaDomingo100 = E.calcularDia({
  data: '2026-11-01', funcionario: {}, horario: horarioDomingo, params,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '19:00' }],
});
const agrupado = E.agruparExtrasPorPercentual([diaDiaUtilPct100, diaDomingo100]);
const grupo100 = agrupado.find(g => g.pct === 100);
check('agrupa extras de mesmo percentual', grupo100 && grupo100.minutos === 240, agrupado);

const diaFolga120 = E.calcularDia({
  data: '2026-10-31', funcionario: {}, horario,
  params: { horas_extras: { trabalho_em_folga: { ativo: true, faixa1_limite: 0, faixa1_pct: 120, faixa2_pct: 120 } } },
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }],
});
check('trabalho em folga percentual configuravel', diaFolga120.percentualHE === 120, diaFolga120.percentualHE);

const diaFolgaNormal = E.calcularDia({
  data: '2026-10-31', funcionario: {}, horario,
  params: { horas_extras: { trabalho_em_folga: { ativo: false } } },
  marcacoes: [{ hora: '08:00' }, { hora: '10:00' }],
});
check('trabalho em folga desativado usa tipo do dia', diaFolgaNormal.percentualHE === 50 && diaFolgaNormal.extraMin === 120, { pct: diaFolgaNormal.percentualHE, extra: diaFolgaNormal.extraMin });

const horarioSextaNoturno = {
  id: 7, tipo: 'Turno Noturno', ativo: true, adicional_noturno: 20,
  dias: { ...dias, sex: { ativo: true, periodos: [{ entrada: '22:00', saida: '03:00' }] } },
};
const diaNormalParaFeriado = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario: horarioSextaNoturno,
  feriados: ['2026-10-31'],
  params: {
    horas_extras: {
      dias_uteis: { faixa1_limite: 0, faixa1_pct: 50, faixa2_pct: 50 },
      feriados: { faixa1_limite: 0, faixa1_pct: 70, faixa2_pct: 70 },
    },
  },
  marcacoes: [{ hora: '22:00' }, { hora: '04:00', __minutosAbs: 1680 }],
});
check('virada normal para feriado usa percentual do feriado', diaNormalParaFeriado.extraMin === 60 && diaNormalParaFeriado.percentualHE === 70, { extra: diaNormalParaFeriado.extraMin, pct: diaNormalParaFeriado.percentualHE });
check('virada normal para feriado divide noturno por dia', diaNormalParaFeriado.noturnoPorTipoDia.dias_uteis.relogioMin === 120 && diaNormalParaFeriado.noturnoPorTipoDia.feriados.relogioMin === 240, diaNormalParaFeriado.noturnoPorTipoDia);
check('virada normal para feriado separa tipo no extra', diaNormalParaFeriado.extrasPorTipoDia.feriados?.minutos === 60, diaNormalParaFeriado.extrasPorTipoDia);

const horarioSegundaNoturno = {
  id: 8, tipo: 'Turno Noturno', ativo: true, adicional_noturno: 20,
  dias: { ...dias, seg: { ativo: true, periodos: [{ entrada: '22:00', saida: '03:00' }] } },
};
const diaFeriadoParaNormal = E.calcularDia({
  data: '2026-11-02', funcionario: {}, horario: horarioSegundaNoturno,
  feriados: ['2026-11-02'],
  params: {
    horas_extras: {
      dias_uteis: { faixa1_limite: 0, faixa1_pct: 50, faixa2_pct: 50 },
      feriados: { faixa1_limite: 0, faixa1_pct: 70, faixa2_pct: 70 },
    },
  },
  marcacoes: [{ hora: '22:00' }, { hora: '04:00', __minutosAbs: 1680 }],
});
const pct50 = diaFeriadoParaNormal.extrasPorPercentual.find(g => g.pct === 50);
const pct70 = diaFeriadoParaNormal.extrasPorPercentual.find(g => g.pct === 70);
check('virada feriado para normal separa percentuais', diaFeriadoParaNormal.extraMin === 360 && pct70?.minutos === 120 && pct50?.minutos === 240, diaFeriadoParaNormal.extrasPorPercentual);
check('virada feriado para normal divide noturno por dia', diaFeriadoParaNormal.noturnoPorTipoDia.feriados.relogioMin === 120 && diaFeriadoParaNormal.noturnoPorTipoDia.dias_uteis.relogioMin === 240, diaFeriadoParaNormal.noturnoPorTipoDia);

const periodoViradaImpar = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario,
  params: { clt_art58: { janela_minutos: 600 } },
  dataInicio: '2026-10-30', dataFim: '2026-10-30',
  marcacoes: [
    { data: '2026-10-30', hora: '08:00' },
    { data: '2026-10-30', hora: '12:00' },
    { data: '2026-10-30', hora: '13:00' },
    { data: '2026-10-31', hora: '01:00' },
  ],
});
const linhaViradaImpar = periodoViradaImpar.linhas[0];
check('virada por batida impar puxa dia seguinte', linhaViradaImpar.extraMin === 480 && linhaViradaImpar.noturnoPorTipoDia.sabados.relogioMin === 60, { extra: linhaViradaImpar.extraMin, not: linhaViradaImpar.noturnoPorTipoDia });

const horarioFixaStale = {
  ...horario,
  dias: { ...dias, sex: { ativo: true, carga_diaria: '06:00', periodos: [{ entrada: '08:00', saida: '12:00' }, { entrada: '13:00', saida: '17:00' }] } },
};
const diaFixaStale = E.calcularDia({ data: '2026-10-30', funcionario: {}, horario: horarioFixaStale, params, marcacoes: [] });
check('fixa usa periodos e ignora carga diaria antiga', diaFixaStale.previstoMin === 480, diaFixaStale.previstoMin);

const horarioCompensacao = {
  ...horario,
  compensacao_semanal: true,
  dias: { ...dias, sex: { ativo: true, carga_diaria: '07:00', periodos: [{ entrada: '08:00', saida: '12:00' }, { entrada: '13:00', saida: '17:00' }] } },
};
const diaCompensacao = E.calcularDia({ data: '2026-10-30', funcionario: {}, horario: horarioCompensacao, params, marcacoes: [] });
check('compensacao semanal usa carga diaria', diaCompensacao.previstoMin === 420, diaCompensacao.previstoMin);

const horarioEscalaPeriodos = {
  id: 10, tipo: 'Escala Flexível', ativo: true, data_inicio_escala: '2026-10-26',
  dias_escala: [{ nome: 'Dia 1', tipo: 'Trabalho', carga_diaria: '06:00', modo_periodos: true, periodos: [{ entrada: '08:00', saida: '12:00' }] }],
};
const diaEscalaPeriodos = E.calcularDia({ data: '2026-10-26', funcionario: {}, horario: horarioEscalaPeriodos, params, marcacoes: [] });
check('escala flexivel modo periodos usa soma dos periodos', diaEscalaPeriodos.previstoMin === 240, diaEscalaPeriodos.previstoMin);

const horarioEscalaCarga = {
  ...horarioEscalaPeriodos,
  dias_escala: [{ nome: 'Dia 1', tipo: 'Trabalho', carga_diaria: '06:00', modo_periodos: false, periodos: [{ entrada: '08:00', saida: '12:00' }] }],
};
const diaEscalaCarga = E.calcularDia({ data: '2026-10-26', funcionario: {}, horario: horarioEscalaCarga, params, marcacoes: [] });
check('escala flexivel modo carga usa carga diaria', diaEscalaCarga.previstoMin === 360, diaEscalaCarga.previstoMin);

const horarioEventualPeriodos = {
  id: 11, tipo: 'Eventual', ativo: true,
  eventual: { carga_diaria: '08:00', modo_periodos: true, periodos: [{ entrada: '08:00', saida: '12:00' }] },
};
const diaEventualPeriodos = E.calcularDia({ data: '2026-10-26', funcionario: {}, horario: horarioEventualPeriodos, params, marcacoes: [] });
check('eventual modo periodos usa soma dos periodos', diaEventualPeriodos.previstoMin === 240, diaEventualPeriodos.previstoMin);

const horarioEventualCarga = {
  ...horarioEventualPeriodos,
  eventual: { carga_diaria: '06:00', modo_periodos: false, periodos: [{ entrada: '08:00', saida: '12:00' }] },
};
const diaEventualCarga = E.calcularDia({ data: '2026-10-26', funcionario: {}, horario: horarioEventualCarga, params, marcacoes: [] });
check('eventual modo carga usa carga diaria', diaEventualCarga.previstoMin === 360, diaEventualCarga.previstoMin);

const diaTurnoReduzido = E.calcularDia({
  data: '2026-10-26', funcionario: {}, horario: { ...horarioNoturno, hora_reduzida: true }, params,
  marcacoes: [{ hora: '22:00' }, { hora: '05:00', __minutosAbs: 1740 }],
});
const diaTurnoSemReducao = E.calcularDia({
  data: '2026-10-26', funcionario: {}, horario: { ...horarioNoturno, hora_reduzida: false }, params,
  marcacoes: [{ hora: '22:00' }, { hora: '05:00', __minutosAbs: 1740 }],
});
check('turno noturno hora reduzida ativa', Math.round(diaTurnoReduzido.noturnoMin) === 480, diaTurnoReduzido.noturnoMin);
check('turno noturno hora reduzida desativada', Math.round(diaTurnoSemReducao.noturnoMin) === 420, diaTurnoSemReducao.noturnoMin);

const horarioComFechamento = { ...horarioNoturno, fechamento: '07:00' };
const periodoNoturnoFechamento = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario: horarioComFechamento, params: {},
  dataInicio: '2026-10-26', dataFim: '2026-10-26',
  marcacoes: [{ data: '2026-10-26', hora: '22:00' }, { data: '2026-10-27', hora: '06:00' }],
});
const linhaNoturnaFechamento = periodoNoturnoFechamento.linhas[0];
check('fechamento do horario puxa madrugada', linhaNoturnaFechamento.extraMin === 60 && linhaNoturnaFechamento.trabalhadoMin === 480, { extra: linhaNoturnaFechamento.extraMin, trab: linhaNoturnaFechamento.trabalhadoMin });

const horarioComFechamentoDia = {
  ...horarioNoturno,
  dias: { ...horarioNoturno.dias, seg: { ...horarioNoturno.dias.seg, fechamento: '07:00' } },
};
const periodoNoturnoFechamentoDia = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario: horarioComFechamentoDia, params: {},
  dataInicio: '2026-10-26', dataFim: '2026-10-26',
  marcacoes: [{ data: '2026-10-26', hora: '22:00' }, { data: '2026-10-27', hora: '06:00' }],
});
const linhaNoturnaFechamentoDia = periodoNoturnoFechamentoDia.linhas[0];
check('fechamento por dia da semana puxa madrugada', linhaNoturnaFechamentoDia.extraMin === 60 && linhaNoturnaFechamentoDia.trabalhadoMin === 480, { extra: linhaNoturnaFechamentoDia.extraMin, trab: linhaNoturnaFechamentoDia.trabalhadoMin });

const horarioFixaNoturna = {
  id: 12, tipo: 'Fixa', ativo: true, adicional_noturno: 25,
  noturno_inicio: '22:00', noturno_fim: '05:00',
  dias: { ...dias, seg: { ativo: true, periodos: [{ entrada: '22:00', saida: '05:00' }] } },
};
const diaFixaNoturna = E.calcularDia({
  data: '2026-10-26', funcionario: {}, horario: horarioFixaNoturna, params,
  marcacoes: [{ hora: '22:00' }, { hora: '05:00', __minutosAbs: 1740 }],
});
check('fixa aceita configuracao noturna propria', diaFixaNoturna.adicionalNoturno === 25 && Math.round(diaFixaNoturna.noturnoMin) === 480, { pct: diaFixaNoturna.adicionalNoturno, noturno: diaFixaNoturna.noturnoMin });

const horarioDiaFlex = {
  ...horario,
  dias: { ...dias, sex: { ativo: true, comp: true, periodos: [{ entrada: '08:00', saida: '12:00' }, { entrada: '13:00', saida: '17:00' }] } },
};
const diaFixoDeslocado = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario,
  marcacoes: [{ hora: '09:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '18:00' }],
});
check('dia fixo gera atraso e extra fora do horario', diaFixoDeslocado.atrasoMin === 60 && diaFixoDeslocado.extraMin === 60, { atraso: diaFixoDeslocado.atrasoMin, extra: diaFixoDeslocado.extraMin });
const diaFlexDeslocado = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario: horarioDiaFlex,
  marcacoes: [{ hora: '09:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '18:00' }],
});
check('dia flex compensa pela carga total', diaFlexDeslocado.compensado === true && diaFlexDeslocado.faltaMin === 0 && diaFlexDeslocado.extraMin === 0, { compensado: diaFlexDeslocado.compensado, falta: diaFlexDeslocado.faltaMin, extra: diaFlexDeslocado.extraMin });

const diaFlexTol8 = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario: horarioDiaFlex,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '17:08' }],
});
check('dia flex respeita tolerancia 10 min', diaFlexTol8.extraMin === 0, diaFlexTol8.extraMin);

const diaFlexTol20 = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario: horarioDiaFlex,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '17:20' }],
});
check('dia flex aplica tolerancia e gera extra excedente', diaFlexTol20.extraMin === 10, diaFlexTol20.extraMin);

const diaIntraExtra = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario, params,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '12:30' }, { hora: '17:00' }],
});
check('intrajornada extra e intervalo real',
  diaIntraExtra.intervaloPrevistoMin === 60 && diaIntraExtra.intervaloRealMin === 30 && diaIntraExtra.extraIntervaloMin === 30 && diaIntraExtra.atrasoIntervaloMin === 0,
  { prev: diaIntraExtra.intervaloPrevistoMin, real: diaIntraExtra.intervaloRealMin, extra: diaIntraExtra.extraIntervaloMin, atraso: diaIntraExtra.atrasoIntervaloMin });

const diaIntraAtraso = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario, params,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }, { hora: '14:00' }, { hora: '17:00' }],
});
check('intrajornada atraso no intervalo', diaIntraAtraso.atrasoIntervaloMin === 60 && diaIntraAtraso.extraIntervaloMin === 0, { atraso: diaIntraAtraso.atrasoIntervaloMin, extra: diaIntraAtraso.extraIntervaloMin });

const diaPulouAlmoco = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario, params,
  marcacoes: [{ hora: '08:00' }, { hora: '17:00' }],
});
check('pulou almoco', diaPulouAlmoco.pulouAlmoco === true && diaPulouAlmoco.intervaloRealMin === 0 && diaPulouAlmoco.extraIntervaloMin === 60, { pulou: diaPulouAlmoco.pulouAlmoco, real: diaPulouAlmoco.intervaloRealMin, extra: diaPulouAlmoco.extraIntervaloMin });

const periodoInter11 = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario,
  params: { intervalo: { interjornada_minima: '11:00' } },
  dataInicio: '2026-10-26', dataFim: '2026-10-27',
  marcacoes: [
    { data: '2026-10-26', hora: '08:00' }, { data: '2026-10-26', hora: '12:00' }, { data: '2026-10-26', hora: '13:00' }, { data: '2026-10-26', hora: '23:00' },
    { data: '2026-10-27', hora: '08:00' }, { data: '2026-10-27', hora: '12:00' }, { data: '2026-10-27', hora: '13:00' }, { data: '2026-10-27', hora: '17:00' },
  ],
});
const linhaInter11 = periodoInter11.linhas.find((l) => l.data === '2026-10-27');
check('interjornada 11h falta 02:00',
  linhaInter11.interjornadaMin === 540 && linhaInter11.interjornadaFaltanteMin === 120 && linhaInter11.interjornadaExtraMin === 0,
  { desc: linhaInter11.interjornadaMin, falta: linhaInter11.interjornadaFaltanteMin, extra: linhaInter11.interjornadaExtraMin });
check('interjornada identifica marcacoes',
  linhaInter11.interjornadaSaidaAnterior?.data === '2026-10-26' && linhaInter11.interjornadaSaidaAnterior?.hora === '23:00'
  && linhaInter11.interjornadaEntradaAtual?.data === '2026-10-27' && linhaInter11.interjornadaEntradaAtual?.hora === '08:00',
  { saida: linhaInter11.interjornadaSaidaAnterior, entrada: linhaInter11.interjornadaEntradaAtual });

const periodoInter11Extra = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario,
  params: { intervalo: { interjornada_minima: '11:00', interjornada_extra_ativa: true } },
  dataInicio: '2026-10-26', dataFim: '2026-10-27',
  marcacoes: [
    { data: '2026-10-26', hora: '08:00' }, { data: '2026-10-26', hora: '12:00' }, { data: '2026-10-26', hora: '13:00' }, { data: '2026-10-26', hora: '23:00' },
    { data: '2026-10-27', hora: '08:00' }, { data: '2026-10-27', hora: '12:00' }, { data: '2026-10-27', hora: '13:00' }, { data: '2026-10-27', hora: '17:00' },
  ],
});
const linhaInter11Extra = periodoInter11Extra.linhas.find((l) => l.data === '2026-10-27');
check('interjornada nao cumprida vira extra', linhaInter11Extra.interjornadaExtraMin === 120 && linhaInter11Extra.extraMin === 120, { inter: linhaInter11Extra.interjornadaExtraMin, extra: linhaInter11Extra.extraMin });

const horarioComSabado = {
  ...horario,
  dias: { ...dias, sab: { ativo: true, periodos: [{ entrada: '08:00', saida: '12:00' }, { entrada: '13:00', saida: '17:00' }] } },
};
const periodoInter35 = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario: horarioComSabado,
  params: { intervalo: { interjornada_minima: '11:00', interjornada_dsr_ativa: true, interjornada_dsr_minima: '35:00', interjornada_dsr_extra_ativa: true } },
  dataInicio: '2026-10-24', dataFim: '2026-10-26',
  marcacoes: [
    { data: '2026-10-24', hora: '08:00' }, { data: '2026-10-24', hora: '12:00' }, { data: '2026-10-24', hora: '13:00' }, { data: '2026-10-24', hora: '23:00' },
    { data: '2026-10-26', hora: '08:00' }, { data: '2026-10-26', hora: '12:00' }, { data: '2026-10-26', hora: '13:00' }, { data: '2026-10-26', hora: '17:00' },
  ],
});
const linhaInter35 = periodoInter35.linhas.find((l) => l.data === '2026-10-26');
check('interjornada DSR 35h falta 02:00',
  linhaInter35.interjornadaDsrAplicavel === true && linhaInter35.interjornadaMin === 1980
  && linhaInter35.interjornadaDsrFaltanteMin === 120 && linhaInter35.interjornadaExtraMin === 120 && linhaInter35.extraMin === 120,
  { aplicavel: linhaInter35.interjornadaDsrAplicavel, desc: linhaInter35.interjornadaMin, falta: linhaInter35.interjornadaDsrFaltanteMin, extra: linhaInter35.interjornadaExtraMin, extraMin: linhaInter35.extraMin });

const periodoDSR = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario, params,
  dataInicio: '2026-10-26', dataFim: '2026-11-01',
  marcacoes: ['2026-10-26','2026-10-27','2026-10-28','2026-10-29','2026-10-30'].flatMap((data) => [
    { data, hora: '08:00' }, { data, hora: '12:00' }, { data, hora: '13:00' }, { data, hora: '19:00' },
  ]),
});
check('DSR HE 1/6 do total semanal', Math.round(periodoDSR.totais.totalDSR) === 100, periodoDSR.totais.totalDSR);
check('DSR HE distribuido no sabado', Math.round(periodoDSR.dsr.porData['2026-10-31']) === 50, periodoDSR.dsr.porData['2026-10-31']);
check('DSR HE distribuido no domingo', Math.round(periodoDSR.dsr.porData['2026-11-01']) === 50, periodoDSR.dsr.porData['2026-11-01']);

const paramsDsr5x2 = { dsr: { dias_semana: ['dom', 'sab'], horas_total: '07:00' } };
const periodoDsr5x2 = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario, params: paramsDsr5x2,
  dataInicio: '2026-12-21', dataFim: '2026-12-27',
  marcacoes: [],
});
const linhaDsrSab = periodoDsr5x2.linhas.find((l) => l.data === '2026-12-26');
const linhaDsrDom = periodoDsr5x2.linhas.find((l) => l.data === '2026-12-27');
check('DSR 5x2 sabado 03:30', linhaDsrSab.dsrDescansoMin === 210, linhaDsrSab.dsrDescansoMin);
check('DSR 5x2 domingo 03:30', linhaDsrDom.dsrDescansoMin === 210, linhaDsrDom.dsrDescansoMin);
check('DSR 5x2 total semanal 07:00', periodoDsr5x2.totais.totalDSRDescanso === 420, periodoDsr5x2.totais.totalDSRDescanso);

const dsrSplitResto = E.calcularHorasDSRPorDia({ dias_semana: ['dom', 'sab'], horas_total: '07:01' });
check('DSR divisao resto no primeiro dia', dsrSplitResto.valores[0].minutos === 211 && dsrSplitResto.valores[1].minutos === 210, dsrSplitResto.valores);

const semana5x2 = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'];
const marcacoesSemana = (diaParcial = null) => semana5x2.flatMap((data) => {
  if (data === diaParcial) {
    return [{ data, hora: '08:00' }, { data, hora: '12:00' }, { data, hora: '13:00' }, { data, hora: '15:00' }];
  }
  return [{ data, hora: '08:00' }, { data, hora: '12:00' }, { data, hora: '13:00' }, { data, hora: '17:00' }];
});
const paramsDsrSemanal = {
  dsr: {
    dias_semana: ['dom', 'sab'], horas_total: '07:00',
    descontar_faltas: true, maximo_faltas_horas: 1, modo_desconto: 'integral',
  },
};
const dsrPerdeParcial = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario, params: paramsDsrSemanal,
  dataInicio: '2026-12-21', dataFim: '2026-12-27',
  marcacoes: marcacoesSemana('2026-12-22'),
});
check('DSR perde por atraso semanal acima do limite',
  dsrPerdeParcial.totais.totalDSRDescanso === 0 && dsrPerdeParcial.totais.totalDSRDebito === 420 && dsrPerdeParcial.dsr.detalhes[0].horasFaltaMin === 120,
  { desc: dsrPerdeParcial.totais.totalDSRDescanso, deb: dsrPerdeParcial.totais.totalDSRDebito, horas: dsrPerdeParcial.dsr.detalhes[0].horasFaltaMin });

const dsrSoDiaInteiro = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario,
  params: { dsr: { ...paramsDsrSemanal.dsr, descontar_somente_dia_inteiro: true } },
  dataInicio: '2026-12-21', dataFim: '2026-12-27',
  marcacoes: marcacoesSemana('2026-12-22'),
});
check('DSR so dia inteiro ignora atraso parcial',
  dsrSoDiaInteiro.totais.totalDSRDescanso === 420 && dsrSoDiaInteiro.totais.totalDSRDebito === 0,
  { desc: dsrSoDiaInteiro.totais.totalDSRDescanso, deb: dsrSoDiaInteiro.totais.totalDSRDebito });

const dsrAbaixoLimite = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario,
  params: { dsr: { ...paramsDsrSemanal.dsr, maximo_faltas_horas: 3 } },
  dataInicio: '2026-12-21', dataFim: '2026-12-27',
  marcacoes: marcacoesSemana('2026-12-22'),
});
check('DSR nao perde abaixo do limite de horas',
  dsrAbaixoLimite.totais.totalDSRDescanso === 420 && dsrAbaixoLimite.totais.totalDSRDebito === 0,
  { desc: dsrAbaixoLimite.totais.totalDSRDescanso, deb: dsrAbaixoLimite.totais.totalDSRDebito });

const dsrPerdeDiaInteiro = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario,
  params: { dsr: { ...paramsDsrSemanal.dsr, descontar_somente_dia_inteiro: true, maximo_faltas_horas: 1 } },
  dataInicio: '2026-12-21', dataFim: '2026-12-27',
  marcacoes: marcacoesSemana('2026-12-22').filter((m) => m.data !== '2026-12-22'),
});
check('DSR perde por falta de dia inteiro',
  dsrPerdeDiaInteiro.totais.totalDSRDescanso === 0 && dsrPerdeDiaInteiro.totais.totalDSRDebito === 420,
  { desc: dsrPerdeDiaInteiro.totais.totalDSRDescanso, deb: dsrPerdeDiaInteiro.totais.totalDSRDebito });

const linhasPerdaDsr = dsrPerdeDiaInteiro.linhas.filter((l) => l.dsrPerdido);
check('DSR perda consolidada em um unico dia 07:00',
  linhasPerdaDsr.length === 1 && linhasPerdaDsr[0].dsrDebitoMin === 420
  && dsrPerdeDiaInteiro.linhas.filter((l) => l.dsrDescansoMin > 0).length === 0,
  { perdidos: linhasPerdaDsr.map((l) => ({ data: l.data, deb: l.dsrDebitoMin })), desc: dsrPerdeDiaInteiro.totais.totalDSRDescanso });

const semanaDsrFeriado = ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30'];
const gerarMarcacoesSemana = ({ faltaInteira = null, feriado = null } = {}) => semanaDsrFeriado
  .filter((data) => data !== faltaInteira && data !== feriado)
  .flatMap((data) => [
    { data, hora: '08:00' }, { data, hora: '12:00' }, { data, hora: '13:00' }, { data, hora: '17:00' },
  ]);
const paramsDsrFeriadoBase = {
  ...paramsDsrSemanal,
  dsr: { ...paramsDsrSemanal.dsr, desconto_feriados: 'nunca' },
};
const dsrFeriadoNunca = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario, params: paramsDsrFeriadoBase,
  dataInicio: '2026-10-26', dataFim: '2026-11-01',
  feriados: ['2026-10-28'],
  marcacoes: gerarMarcacoesSemana({ faltaInteira: '2026-10-27', feriado: '2026-10-28' }),
});
const linhaFeriadoNunca = dsrFeriadoNunca.linhas.find((l) => l.data === '2026-10-28');
check('DSR desconto em feriado nunca',
  dsrFeriadoNunca.totais.totalDSRDebito === 420 && linhaFeriadoNunca.cargaNormalDiaMin === 480
  && linhaFeriadoNunca.dsrDebitoMin === 0 && dsrFeriadoNunca.dsr.dsrDebitoFeriadoMin === 0,
  { deb: dsrFeriadoNunca.totais.totalDSRDebito, carga: linhaFeriadoNunca.cargaNormalDiaMin, ferDeb: linhaFeriadoNunca.dsrDebitoMin });

const dsrFeriadoDescanso = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario,
  params: { ...paramsDsrFeriadoBase, dsr: { ...paramsDsrFeriadoBase.dsr, desconto_feriados: 'somente_descanso' } },
  dataInicio: '2026-10-26', dataFim: '2026-11-01',
  feriados: ['2026-10-28'],
  marcacoes: gerarMarcacoesSemana({ faltaInteira: '2026-10-27', feriado: '2026-10-28' }),
});
const linhaFeriadoDescanso = dsrFeriadoDescanso.linhas.find((l) => l.data === '2026-10-28');
check('DSR desconto em feriado somente descanso',
  dsrFeriadoDescanso.totais.totalDSRDebito === 840 && linhaFeriadoDescanso.dsrDebitoMin === 420
  && dsrFeriadoDescanso.dsr.dsrDebitoFeriadoMin === 420,
  { deb: dsrFeriadoDescanso.totais.totalDSRDebito, ferDeb: linhaFeriadoDescanso.dsrDebitoMin });

const dsrFeriadoNormais = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario,
  params: { ...paramsDsrFeriadoBase, dsr: { ...paramsDsrFeriadoBase.dsr, desconto_feriados: 'horas_normais' } },
  dataInicio: '2026-10-26', dataFim: '2026-11-01',
  feriados: ['2026-10-28'],
  marcacoes: gerarMarcacoesSemana({ faltaInteira: '2026-10-27', feriado: '2026-10-28' }),
});
const linhaFeriadoNormais = dsrFeriadoNormais.linhas.find((l) => l.data === '2026-10-28');
check('DSR desconto em feriado horas normais',
  dsrFeriadoNormais.totais.totalDSRDebito === 900 && linhaFeriadoNormais.dsrDebitoMin === 480
  && dsrFeriadoNormais.dsr.dsrDebitoFeriadoMin === 480,
  { deb: dsrFeriadoNormais.totais.totalDSRDebito, ferDeb: linhaFeriadoNormais.dsrDebitoMin });

const dsrFeriadoNoDsr = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario,
  params: { ...paramsDsrFeriadoBase, dsr: { ...paramsDsrFeriadoBase.dsr, desconto_feriados: 'horas_normais' } },
  dataInicio: '2026-10-26', dataFim: '2026-11-01',
  feriados: ['2026-10-31'],
  marcacoes: gerarMarcacoesSemana({ faltaInteira: '2026-10-27' }),
});
check('DSR feriado que coincide com dia de DSR nao desconta duas vezes',
  dsrFeriadoNoDsr.totais.totalDSRDebito === 420 && dsrFeriadoNoDsr.dsr.dsrDebitoFeriadoMin === 0,
  { deb: dsrFeriadoNoDsr.totais.totalDSRDebito, ferDeb: dsrFeriadoNoDsr.dsr.dsrDebitoFeriadoMin });

const dsrProporcionalUmDia = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario,
  params: { dsr: { dias_semana: ['dom', 'sab'], horas_total: '07:00', descontar_faltas: true, maximo_faltas_horas: 4, modo_desconto: 'proporcional' } },
  dataInicio: '2026-10-26', dataFim: '2026-11-01',
  marcacoes: semanaDsrFeriado.flatMap((data) => [
    { data, hora: '08:00' }, { data, hora: '12:00' }, { data, hora: '13:00' },
    { data, hora: data === '2026-10-27' ? '15:00' : '17:00' },
  ]),
});
const linhasProporcional = dsrProporcionalUmDia.linhas.filter((l) => l.dsrPerdido);
check('DSR proporcional consolidado em um dia',
  linhasProporcional.length === 1 && linhasProporcional[0].dsrDebitoMin === 210
  && dsrProporcionalUmDia.totais.totalDSRDebito === 210 && dsrProporcionalUmDia.totais.totalDSRDescanso === 210,
  { perdidos: linhasProporcional.map((l) => ({ data: l.data, deb: l.dsrDebitoMin })), deb: dsrProporcionalUmDia.totais.totalDSRDebito, desc: dsrProporcionalUmDia.totais.totalDSRDescanso });

const paramsPadraoDsr = E.normalizarParams({});
check('DSR desconto feriado padrao nunca', paramsPadraoDsr.dsr.desconto_feriados === 'nunca', paramsPadraoDsr.dsr.desconto_feriados);
check('AEJ email padrao desenvolvimento@multicomms.com.br',
  paramsPadraoDsr.geral.email_aej === 'desenvolvimento@multicomms.com.br', paramsPadraoDsr.geral.email_aej);

const periodoBanco = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario,
  params: { banco_horas: { ativo: true, limite_positivo: 40, limite_negativo: 10 } },
  dataInicio: '2026-10-26', dataFim: '2026-11-01',
  marcacoes: ['2026-10-26','2026-10-27','2026-10-28','2026-10-29','2026-10-30'].flatMap((data) => [
    { data, hora: '08:00' }, { data, hora: '12:00' }, { data, hora: '13:00' }, { data, hora: '19:00' },
  ]),
});
check('banco saldo 600', Math.round(periodoBanco.banco.saldoFinal) === 600, periodoBanco.banco.saldoFinal);

const afd1510 = '000000001' + '3' + '30' + '10' + '2026' + '08' + '00' + '000123456789';
const afd671 = '000000002' + '3' + '2026-10-30T08:00:00-0300' + '012345678901';
const afdRepP = '000000003' + '7' + '2026-10-30T09:00:00-0300' + '012345678901' + '2026-10-30T09:00:01-0300' + '04' + '0' + 'a'.repeat(64);
const p1510 = E.parseAFD(afd1510);
const p671 = E.parseAFD(afd671);
const pRepP = E.parseAFD(afdRepP);
check('AFD 1510 documento', Object.keys(p1510.dados)[0] === '00123456789', Object.keys(p1510.dados));
check('AFD 671 documento', Object.keys(p671.dados)[0] === '12345678901', Object.keys(p671.dados));
check('AFD REP-P tipo 7 documento', Object.keys(pRepP.dados)[0] === '12345678901', Object.keys(pRepP.dados));
check('AFD total batidas', p1510.totalBatidas === 1 && p671.totalBatidas === 1, `${p1510.totalBatidas}/${p671.totalBatidas}`);

const pad = (s, n) => String(s ?? '').padEnd(n, ' ');
const h1510 = '000000001' + '1' + '1' + '11111111000199'.padEnd(14)
  + '0'.repeat(12) + pad('EMPRESA 1510', 150) + '01102026' + '30102026' + '04112026';
const emp1510 = '000000002' + '5' + '30102026' + '0800' + 'I' + '000123456789'
  + pad('FUNCIONARIO TESTE', 52);
const m1510 = '000000003' + '3' + '30102026' + '0800' + '000123456789';
const t1510 = '999999999' + '000000000' + '000000001' + '000000000' + '000000000' + '9';
const v1510 = E.validarAFD([h1510, emp1510, m1510, t1510].join('\r\n'));
check('AFD 1510 portaria', v1510.resumo.portaria === '1510', v1510.resumo.portaria);
check('AFD 1510 trailer reconhecido', v1510.resumo.marcacoes === 1, v1510.resumo.marcacoes);
check('AFD 1510 sem avisos', v1510.avisos.length === 0, v1510.avisos);
check('AFD 1510 empregado 1510', v1510.resumo.funcionariosCadastradosNoRep === 1, v1510.resumo.funcionariosCadastradosNoRep);
const info1510 = E.parseAFDLinhas([h1510, emp1510, m1510, t1510].join('\r\n'));
check('AFD 1510 nome do empregado', info1510.funcionarios[0]?.nome === 'FUNCIONARIO TESTE', info1510.funcionarios[0]?.nome);

const h671 = '000000001' + '1' + '1' + pad('11111111000199', 14) + pad('', 14)
  + pad('EMPRESA 671', 150) + pad('', 17) + '2026-10-01' + '2026-10-31'
  + pad('2026-11-04T10:00:00-0300', 24) + '004' + '1' + pad('11111111000199', 14)
  + pad('MODELO', 30) + '0000';
const m671 = '000000002' + '3' + '2026-10-30T08:00:00-0300' + '012345678901' + '0000';
const t671 = '999999999' + '000000000' + '000000001' + '000000000' + '000000000'
  + '000000000' + '000000000' + '9';
const v671 = E.validarAFD([h671, m671, t671].join('\r\n'));
check('AFD 671 portaria no cabecalho', v671.resumo.portaria === '671', v671.resumo.portaria);
check('AFD 671 trailer reconhecido', v671.resumo.marcacoes === 1, v671.resumo.marcacoes);
check('AFD 671 sem avisos', v671.avisos.length === 0, v671.avisos);

const diaSabadoFolga = E.calcularDia({
  data: '2026-10-31', funcionario: {}, horario, params,
  marcacoes: [{ hora: '08:00' }, { hora: '12:00' }],
});
check('trabalho em folga vira 100%', diaSabadoFolga.percentualHE === 100, diaSabadoFolga.percentualHE);
check('trabalho em folga extra 240', diaSabadoFolga.extraMin === 240, diaSabadoFolga.extraMin);

const horarioEscala = {
  id: 3, tipo: 'Escala Flexível', ativo: true, data_inicio_escala: '2026-10-26',
  dias_escala: [
    { tipo: 'Trabalho', periodos: [{ entrada: '08:00', saida: '17:00' }] },
    { tipo: 'Folga', periodos: [] },
  ],
};
const escalaDia0 = E.calcularDia({ data: '2026-10-26', funcionario: {}, horario: horarioEscala, params, marcacoes: [] });
const escalaDia1 = E.calcularDia({ data: '2026-10-27', funcionario: {}, horario: horarioEscala, params, marcacoes: [] });
const escalaDia2 = E.calcularDia({ data: '2026-10-28', funcionario: {}, horario: horarioEscala, params, marcacoes: [] });
check('escala dia 0 trabalha', escalaDia0.trabalha && escalaDia0.previstoMin === 540, escalaDia0.previstoMin);
check('escala dia 1 folga', !escalaDia1.trabalha, escalaDia1.motivo);
check('escala dia 2 trabalha (ciclo)', escalaDia2.trabalha, escalaDia2.motivo);

const diaTolSimples = E.calcularDia({
  data: '2026-10-30', funcionario: {}, horario,
  params: { clt_art58: { metodo: 'simples', tolerancia_entrada_minutos: 10, tolerancia_saida_minutos: 10 } },
  marcacoes: [{ hora: '08:15' }, { hora: '12:00' }, { hora: '13:00' }, { hora: '17:00' }],
});
check('tolerancia simples 10 min', diaTolSimples.toleranciaMin === 10, diaTolSimples.toleranciaMin);
check('tolerancia simples falta 5', diaTolSimples.atrasoMin === 5 && diaTolSimples.debitoMin === 5, { atraso: diaTolSimples.atrasoMin, debito: diaTolSimples.debitoMin });

const periodoBancoTeto = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario,
  params: { banco_horas: { ativo: true, limite_positivo: 1, limite_negativo: 0 } },
  dataInicio: '2026-10-30', dataFim: '2026-10-30',
  marcacoes: [{ data: '2026-10-30', hora: '08:00' }, { data: '2026-10-30', hora: '12:00' }, { data: '2026-10-30', hora: '13:00' }, { data: '2026-10-30', hora: '19:00' }],
});
check('banco respeita teto 1h', Math.round(periodoBancoTeto.banco.saldoFinal) === 60, periodoBancoTeto.banco.saldoFinal);

const periodoBancoPiso = E.calcularPeriodo({
  funcionario: {}, doc: '12345678901', horario,
  params: { banco_horas: { ativo: true, limite_positivo: 40, limite_negativo: 0 } },
  dataInicio: '2026-10-30', dataFim: '2026-10-30',
  marcacoes: [],
});
check('banco respeita piso 0', Math.round(periodoBancoPiso.banco.saldoFinal) === 0, periodoBancoPiso.banco.saldoFinal);

const horarioComParametro = { ...horario, id: 99, parametro_id: 'p1' };
const todosComParametroNoHorario = E.calcularTodos({
  funcionarios: [{ id: 'f1', cpf: '12345678901', horario_id: 99 }],
  horarios: [horarioComParametro],
  parametrosMap: { p1: { clt_art58: { metodo: 'simples', tolerancia_entrada_minutos: 10, tolerancia_saida_minutos: 10 } } },
  marcacoes: [
    { data: '2026-10-30', hora: '08:15' },
    { data: '2026-10-30', hora: '12:00' },
    { data: '2026-10-30', hora: '13:00' },
    { data: '2026-10-30', hora: '17:00' },
  ],
  dataInicio: '2026-10-30',
  dataFim: '2026-10-30',
});
check('parametro resolvido pelo horario', todosComParametroNoHorario[0].linhas[0].toleranciaMin === 10, todosComParametroNoHorario[0].linhas[0].toleranciaMin);

const bancoBaseCfg = {
  ativo: true, limite_positivo: 40, limite_negativo: 10,
  controle_saldo: 'diario', multiplicador: 1, incluir_extras: true,
  creditos_dias: { dias_uteis: true, sabados: true, domingos: true, feriados: true, trabalho_em_folga: true },
  extras_para_banco: 'todas', credito_modo: 'integral', credito_apos_min: 0, credito_percentual: 100,
  incluir_faltas: true, incluir_atrasos: true,
};
const linhaBancoTipos = {
  data: '2026-10-30', extraMin: 240, extraFaixa1: 120, extraFaixa2: 120,
  extrasPorTipoDia: { dias_uteis: { minutos: 120 }, feriados: { minutos: 120 } },
  faltaMin: 0, atrasoMin: 0, bancoAjusteMin: 0,
};
const bancoSoUtil = E.calcularBanco({
  linhas: [{ ...linhaBancoTipos }],
  params: { banco_horas: { ...bancoBaseCfg, creditos_dias: { dias_uteis: true, sabados: false, domingos: false, feriados: false, trabalho_em_folga: false } } },
});
check('banco credita somente tipos de dia selecionados', bancoSoUtil.creditoMin === 120, bancoSoUtil.creditoMin);

const bancoExcedente = E.calcularBanco({
  linhas: [{ ...linhaBancoTipos }],
  params: { banco_horas: { ...bancoBaseCfg, credito_modo: 'excedente', credito_apos_min: 60 } },
});
check('banco credita apenas excedente acima de X min', bancoExcedente.creditoMin === 180, bancoExcedente.creditoMin);

const bancoApartirLimite = E.calcularBanco({
  linhas: [{ ...linhaBancoTipos }],
  params: { banco_horas: { ...bancoBaseCfg, credito_modo: 'a_partir_limite', credito_apos_min: 240 } },
});
const bancoAbaixoLimite = E.calcularBanco({
  linhas: [{ ...linhaBancoTipos }],
  params: { banco_horas: { ...bancoBaseCfg, credito_modo: 'a_partir_limite', credito_apos_min: 300 } },
});
check('banco credita tudo ao atingir limite e nada abaixo', bancoApartirLimite.creditoMin === 240 && bancoAbaixoLimite.creditoMin === 0, { acima: bancoApartirLimite.creditoMin, abaixo: bancoAbaixoLimite.creditoMin });

const bancoPercentual = E.calcularBanco({
  linhas: [{ ...linhaBancoTipos }],
  params: { banco_horas: { ...bancoBaseCfg, credito_modo: 'percentual', credito_percentual: 50 } },
});
check('banco credita percentual do extra', bancoPercentual.creditoMin === 120, bancoPercentual.creditoMin);

const bancoPrimeiraFaixa = E.calcularBanco({
  linhas: [{ ...linhaBancoTipos }],
  params: { banco_horas: { ...bancoBaseCfg, extras_para_banco: 'primeira_faixa' } },
});
check('banco credita somente primeira faixa', bancoPrimeiraFaixa.creditoMin === 120, bancoPrimeiraFaixa.creditoMin);

const bancoDebitos = E.calcularBanco({
  linhas: [{ data: '2026-10-30', extraMin: 0, faltaMin: 480, atrasoMin: 60, bancoAjusteMin: 0 }],
  params: { banco_horas: { ...bancoBaseCfg, incluir_faltas: false, incluir_atrasos: true } },
});
check('banco debita apenas atrasos quando faltas desativadas', bancoDebitos.debitoMin === 60 && bancoDebitos.saldoFinal === -60, { deb: bancoDebitos.debitoMin, saldo: bancoDebitos.saldoFinal });

console.log(falhas === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${falhas} TESTE(S) FALHARAM`);
process.exit(falhas === 0 ? 0 : 1);

