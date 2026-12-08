import { useState } from 'react';
import { cn } from '../lib/cn';
import { fmtNumber } from '../lib/format';
import { groupByMonth, weekdayLetter } from '../lib/schooldays';
import { FREQ_MINIMA, MONTHS, type AnnualRow, type ReportPayload } from '../lib/types';

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** Lista de datas em chips, com limite e botão "+N" para expandir (evita estourar com muitos dias). */
function DateChips({
  dates,
  cls,
  chip,
  examSet,
  max = 8,
}: {
  dates: string[];
  cls: string;
  chip: string;
  examSet?: Set<string>;
  max?: number;
}) {
  const [open, setOpen] = useState(false);
  if (dates.length === 0) return <span className="text-slate-300">—</span>;
  const shown = open ? dates : dates.slice(0, max);
  return (
    <div className="flex flex-wrap gap-1">
      {shown.map((d) => {
        const exam = examSet?.has(d);
        return (
          <span key={d} className={cn('rounded-lg font-bold', exam ? 'bg-amber-100 text-amber-800' : cls, chip)} title={exam ? 'Semana de provas' : undefined}>
            {d.slice(8, 10)}/{d.slice(5, 7)}{exam ? ' ⚑' : ''}
          </span>
        );
      })}
      {dates.length > max ? (
        <button onClick={() => setOpen((v) => !v)} className={cn('rounded-lg bg-slate-200 font-black text-slate-600 hover:bg-slate-300', chip)}>
          {open ? 'ver menos' : `+${dates.length - max}`}
        </button>
      ) : null}
    </div>
  );
}
function fmtDM(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')} (${wd})`;
}
const fmtBR = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
function situacao(media: number | null) {
  if (media == null) return '—';
  return media >= 6 ? 'Aprovado' : 'Recuperação';
}
/** Cor da situação/nota: verde ≥ 6,0 · vermelho < 6,0. */
function situacaoCls(media: number | null): string {
  if (media == null) return 'text-slate-400';
  return media >= 6 ? 'text-slate-900' : 'text-red-600';
}

export function ReportView({ payload, compact = false }: { payload: ReportPayload; compact?: boolean }) {
  const { school, kind, minPct = 75 } = payload;

  return (
    <div className="report-view">
      {/* Cabeçalho institucional (letterhead) */}
      <header className="mb-5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-card print:border-slate-300 print:shadow-none">
        <div className="h-1.5 bg-emerald-600" style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }} />
        <div className="flex items-start gap-4 p-5">
          {school?.logo_url ? (
            <img src={school.logo_url} alt="" className="h-16 w-16 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-1" />
          ) : (
            <div className="grid h-16 w-16 shrink-0 place-items-center rounded-lg bg-slate-100 text-xl font-black uppercase text-slate-400">
              {school?.name?.slice(0, 1) ?? 'E'}
            </div>
          )}
          <div className="min-w-0 flex-1">
            {school?.name ? <p className="truncate text-sm font-black uppercase tracking-[0.08em] text-slate-800">{school.name}</p> : null}
            {school && (school.address || school.city || school.phone) ? (
              <p className="truncate text-xs text-slate-400">{[school.address, school.city, school.phone].filter(Boolean).join(' • ')}</p>
            ) : null}
            <h2 className="mt-2 text-xl font-black leading-tight text-slate-900">{payload.title}</h2>
            {payload.subject ? <p className="text-sm font-black text-slate-700">Disciplina: {payload.subject}</p> : null}
            <p className="text-sm font-medium text-slate-500">Turma {payload.className} • {payload.period}</p>
            {payload.startDate ? (
              <p className="text-xs font-bold text-slate-500">Chamadas registradas desde {fmtBR(payload.startDate)}</p>
            ) : null}
          </div>
          <div className="ml-auto hidden shrink-0 text-right sm:block">
            <p className="text-[10px] font-black uppercase tracking-wide text-slate-400">Emitido em</p>
            <p className="text-sm font-bold text-slate-700">{payload.generatedAt}</p>
          </div>
        </div>
      </header>

      {kind === 'freq' && payload.examDates?.length ? (
        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-bold text-amber-800 print:bg-transparent">
          🗓 Semana de Provas — chamada com turmas misturadas em: {payload.examDates.map(fmtDM).join(', ')}
        </div>
      ) : null}

      {payload.ignoredDates?.length ? (
        <div className="mb-4 rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs font-bold text-slate-600 print:bg-transparent">
          Desconsideradas (dia não letivo — não contam na frequência): {payload.ignoredDates.map((d) => `${fmtDM(d.date)} ${d.reason}`).join(' · ')}
        </div>
      ) : null}

      <ReportSummary payload={payload} minPct={minPct} compact={compact} />

      {kind === 'anual' ? (
        <AnnualBody payload={payload} compact={compact} minPct={minPct} />
      ) : kind === 'freq' ? (
        <FreqBody payload={payload} compact={compact} minPct={minPct} />
      ) : (
        <NotasBody payload={payload} compact={compact} />
      )}

      <ReportFooter generatedAt={payload.generatedAt} />
    </div>
  );
}

/** Rodapé oficial: nota de emissão eletrônica. */
function ReportFooter({ generatedAt }: { generatedAt: string }) {
  return (
    <footer className="mt-10 break-inside-avoid">
      <p className="border-t border-slate-200 pt-3 text-center text-[11px] text-slate-400">
        Documento gerado eletronicamente por <span className="font-bold text-slate-500">hello</span> — Gestão Escolar em {generatedAt}.
      </p>
    </footer>
  );
}

function SummaryGrid({ stats, compact }: { stats: { label: string; value: React.ReactNode; color?: string; box?: string }[]; compact?: boolean }) {
  if (compact) {
    // Modo compacto: rótulo e valor na mesma linha, cartões baixinhos — economiza espaço vertical.
    return (
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4 print:grid-cols-4">
        {stats.map((s, i) => (
          <div key={i} className={cn('flex items-baseline justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 print:shadow-none', s.box)}>
            <p className="truncate text-[10px] font-bold uppercase tracking-wide text-slate-400">{s.label}</p>
            <p className={cn('shrink-0 text-lg font-black leading-none text-slate-900', s.color)}>{s.value}</p>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4 print:grid-cols-4">
      {stats.map((s, i) => (
        <div key={i} className={cn('rounded-xl border border-slate-200 bg-white px-4 py-3.5 print:shadow-none', s.box)}>
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{s.label}</p>
          <p className={cn('mt-1.5 text-2xl font-black text-slate-900', s.color)}>{s.value}</p>
        </div>
      ))}
    </div>
  );
}

function ReportSummary({ payload, minPct, compact }: { payload: ReportPayload; minPct: number; compact?: boolean }) {
  if (payload.kind === 'anual') {
    const rows = payload.annualRows ?? [];
    if (!rows.length) return null;
    const finals = rows.map((r) => r.final).filter((x): x is number => x != null);
    const pcts = rows.map((r) => r.pct).filter((x): x is number => x != null);
    const media = finals.length ? finals.reduce((a, b) => a + b, 0) / finals.length : null;
    const freq = pcts.length ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : null;
    const count = (pred: (r: AnnualRow) => boolean) => rows.filter(pred).length;
    return (
      <SummaryGrid
        compact={compact}
        stats={[
          { label: 'Alunos', value: rows.length },
          { label: 'Média da turma', value: fmtNumber(media, 1), color: media != null && media < 6 ? 'text-red-600' : undefined },
          { label: 'Frequência média', value: freq != null ? `${fmtNumber(freq, 1)}%` : '—', color: freq != null && freq < minPct ? 'text-red-600' : 'text-emerald-700' },
          { label: 'Aulas registradas', value: payload.annualMeta?.aulasTotal ?? 0 },
          { label: 'Aprovados', value: count((r) => r.situacao === 'Aprovado'), color: 'text-emerald-700', box: 'border-emerald-200 bg-emerald-50' },
          { label: 'Recuperação final', value: count((r) => r.situacao.startsWith('Recuperação')), color: 'text-red-600', box: 'border-red-200 bg-red-50' },
          { label: `Freq. < ${minPct}%`, value: count((r) => r.pct != null && r.pct < minPct), color: 'text-amber-700', box: 'border-amber-200 bg-amber-50' },
          { label: 'Sem média', value: count((r) => r.final == null) },
        ]}
      />
    );
  }
  if (payload.kind === 'freq') {
    const rows = payload.freqRows ?? [];
    if (!rows.length) return null;
    const comAula = rows.filter((r) => r.total > 0);
    const presMed = comAula.length ? Math.round((comAula.reduce((a, r) => a + r.pct, 0) / comAula.length) * 10) / 10 : 0;
    const faltas = rows.reduce((a, r) => a + r.absent, 0);
    const abaixo = comAula.filter((r) => r.pct < minPct).length;
    return (
      <SummaryGrid
        compact={compact}
        stats={[
          { label: 'Aulas registradas', value: payload.sessions ?? (payload.dates ?? []).length },
          { label: 'Presença média', value: `${fmtNumber(presMed, 1)}%`, color: presMed < minPct ? 'text-amber-600' : 'text-emerald-700', box: 'border-emerald-200 bg-emerald-50' },
          { label: 'Total de faltas', value: faltas, color: 'text-red-600', box: 'border-red-200 bg-red-50' },
          { label: `Abaixo de ${minPct}%`, value: abaixo, color: abaixo ? 'text-amber-700' : 'text-slate-900', box: 'border-amber-200 bg-amber-50' },
        ]}
      />
    );
  }
  const rows = payload.notasRows ?? [];
  if (!rows.length) return null;
  const t = payload.notasTerm ?? 0;
  const vals = rows.map((r) => (t >= 1 && t <= 3 ? r.terms[t - 1] : r.final)).filter((x): x is number => x != null);
  const turma = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
  const aprov = vals.filter((v) => v >= 6).length;
  const pct = vals.length ? Math.round((aprov / vals.length) * 100) : 0;
  return (
    <SummaryGrid
      compact={compact}
      stats={
        t >= 1 && t <= 3
          ? [
              { label: 'Alunos', value: rows.length },
              { label: `Aprovados · ${pct}%`, value: aprov, color: 'text-emerald-700', box: 'border-emerald-200 bg-emerald-50' },
              { label: 'Em recuperação', value: vals.length - aprov, color: 'text-red-600', box: 'border-red-200 bg-red-50' },
            ]
          : [
              { label: 'Alunos', value: rows.length },
              { label: 'Média da turma', value: turma != null ? fmtNumber(turma, 1) : '–', color: turma != null && turma >= 6 ? 'text-slate-900' : 'text-red-600' },
              { label: `Aprovados · ${pct}%`, value: aprov, color: 'text-emerald-700', box: 'border-emerald-200 bg-emerald-50' },
              { label: 'Em recuperação', value: vals.length - aprov, color: 'text-red-600', box: 'border-red-200 bg-red-50' },
            ]
      }
    />
  );
}

function FreqBody({ payload, compact, minPct }: { payload: ReportPayload; compact: boolean; minPct: number }) {
  const rows = payload.freqRows ?? [];
  const dates = payload.dates ?? [];
  const examSet = new Set(payload.examDates ?? []);
  const show = payload.show ?? {};
  if (rows.length === 0) return <p className="text-center text-slate-400">Nenhum dado no período.</p>;

  // Mapa de chamada mensal (grade P/F por dia letivo) — igual ao modelo impresso.
  if (payload.layout === 'grid') {
    if (!payload.gridDates?.length) return <p className="text-center text-slate-400">Nenhuma chamada registrada no período.</p>;
    return <FreqGrid payload={payload} minPct={minPct} />;
  }

  if (dates.length === 0) return <p className="text-center text-slate-400">Nenhuma aula registrada no período.</p>;

  const chip = compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-1 text-xs';

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white print:border-slate-300">
      <table className="w-full text-sm">
        <thead className="border-b-2 border-slate-200 bg-slate-50 text-left text-[11px] font-black uppercase tracking-wide text-slate-500">
          <tr>
            <th className="p-3">Aluno</th>
            {show.present ?? true ? <th className="p-3">Presenças</th> : null}
            {show.absent ?? true ? <th className="p-3">Faltas</th> : null}
            {show.pct ?? true ? <th className="p-3 text-center">Frequência</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const presentDates = dates.filter((d) => r.days?.[d] === true);
            const absentDates = dates.filter((d) => r.days?.[d] === false);
            const low = r.pct < minPct;
            return (
              <tr key={r.name} className="border-t border-slate-100 align-top even:bg-slate-50/50">
                <td className="p-3 font-bold text-slate-800">
                  <div className="flex items-baseline gap-2">
                    <span className="w-5 shrink-0 text-right tabular-nums text-slate-400">{i + 1}.</span>
                    <span className="min-w-0 break-words leading-snug">{r.name}</span>
                  </div>
                </td>
                {show.present ?? true ? (
                  <td className="p-3">
                    <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-700">{r.present} presença(s)</div>
                    <DateChips dates={presentDates} cls="border border-emerald-200 bg-emerald-50/70 text-emerald-700" chip={chip} />
                  </td>
                ) : null}
                {show.absent ?? true ? (
                  <td className="p-3">
                    <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-red-600">{r.absent} falta(s)</div>
                    <DateChips dates={absentDates} cls="border border-red-200 bg-red-50/70 text-red-700" chip={chip} examSet={examSet} max={12} />
                  </td>
                ) : null}
                {show.pct ?? true ? (
                  <td className="p-3">
                  <div className="flex flex-col items-center gap-1.5">
                    <span className={cn('text-base font-black tabular-nums', low ? 'text-red-600' : 'text-emerald-700')}>{r.pct}%</span>
                    <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={cn('h-full rounded-full', low ? 'bg-red-500' : 'bg-emerald-500')}
                        style={{ width: `${Math.min(100, Math.max(0, r.pct))}%`, printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
                      />
                    </div>
                  </div>
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Mapa de chamada mensal (padrão diário de classe): matriz aluno × AULA REGISTRADA.
 * Cada coluna é um dia em que a chamada foi feita, em dia letivo. Dia sem chamada
 * não aparece — e NUNCA vira presença. Célula "·" = aluno sem registro naquela aula
 * (ex.: matriculado depois). % do mês = presenças ÷ aulas registradas do aluno.
 */
function FreqGrid({ payload, minPct }: { payload: ReportPayload; minPct: number }) {
  const rows = payload.freqRows ?? [];
  const months = groupByMonth(payload.gridDates ?? []);
  const examSet = new Set(payload.examDates ?? []);
  const show = payload.show ?? {};

  return (
    <div className="space-y-6">
      {months.map((m) => (
        <div key={m.key} className="break-inside-avoid overflow-x-auto rounded-xl border border-slate-200 bg-white print:border-slate-300">
          <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-black uppercase tracking-wide text-slate-600">
            {MONTHS[m.month - 1]} / {m.year} — {m.days.length} aula(s) registrada(s)
          </div>
          <table className="w-full border-collapse text-center text-[11px] tabular-nums">
            <thead>
              {/* Letra do dia da semana */}
              <tr className="bg-slate-50 text-slate-400">
                <th className="sticky left-0 z-10 bg-slate-50 px-2 py-1 text-left shadow-[2px_0_0_0_rgba(226,232,240,1)]">&nbsp;</th>
                {m.days.map((d) => (
                  <th key={d} className="w-6 border-l border-slate-100 px-0 py-1 font-bold">{weekdayLetter(d)}</th>
                ))}
                <th className="border-l-2 border-slate-200 px-1 py-1" colSpan={4} />
              </tr>
              {/* Número do dia + cabeçalhos do resumo */}
              <tr className="border-b-2 border-slate-200 bg-slate-50 text-slate-500">
                <th className="sticky left-0 z-10 bg-slate-50 px-2 py-1 text-left text-[11px] font-black uppercase shadow-[2px_0_0_0_rgba(226,232,240,1)]">Aluno</th>
                {m.days.map((d) => (
                  <th key={d} className={cn('w-6 border-l border-slate-100 px-0 py-1 font-bold', examSet.has(d) && 'text-amber-600')} title={examSet.has(d) ? 'Semana de provas' : undefined}>
                    {d.slice(8, 10)}
                  </th>
                ))}
                {show.present ?? true ? <th className="border-l-2 border-slate-200 px-1 py-1 text-[10px] font-black uppercase">Pres.</th> : null}
                {show.absent ?? true ? <th className="px-1 py-1 text-[10px] font-black uppercase">Faltas</th> : null}
                {show.pct ?? true ? <th className="px-1 py-1 text-[10px] font-black uppercase">%</th> : null}
                {show.situation ?? true ? <th className="px-1 py-1 text-[10px] font-black uppercase">Situação</th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                let faltas = 0;
                let present = 0;
                const cells = m.days.map((d) => {
                  const st = r.days?.[d]; // true = presente, false = falta, undefined = sem registro
                  if (st === false) faltas++;
                  if (st === true) present++;
                  return { d, st };
                });
                const total = present + faltas;
                const pct = total ? Math.round((present / total) * 1000) / 10 : null;
                const reprovado = pct != null && pct < minPct;
                return (
                  <tr key={r.name} className="border-t border-slate-100 bg-white even:bg-slate-50">
                    <td className="sticky left-0 z-10 whitespace-nowrap bg-inherit px-2 py-1 text-left font-bold text-slate-800 shadow-[2px_0_0_0_rgba(226,232,240,1)]">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-5 shrink-0 text-right tabular-nums text-slate-400">{i + 1}</span>
                        {r.name}
                      </span>
                    </td>
                    {cells.map(({ d, st }) => (
                      <td
                        key={d}
                        className={cn(
                          'w-6 border-l border-slate-100 px-0 py-1 font-black',
                          st === false ? 'bg-red-50 text-red-600' : st === true ? 'text-emerald-600' : 'text-slate-300',
                        )}
                        style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
                      >
                        {st === false ? 'F' : st === true ? 'P' : '·'}
                      </td>
                    ))}
                    {show.present ?? true ? <td className="border-l-2 border-slate-200 px-1 py-1 font-black text-emerald-700">{present}</td> : null}
                    {show.absent ?? true ? <td className="px-1 py-1 font-black text-red-600">{faltas}</td> : null}
                    {show.pct ?? true ? <td className={cn('px-1 py-1 font-black', reprovado ? 'text-red-600' : 'text-emerald-700')}>{pct != null ? `${fmtNumber(pct, 1)}%` : '—'}</td> : null}
                    {show.situation ?? true ? (
                      <td className={cn('whitespace-nowrap px-1 py-1 text-[10px] font-black uppercase', reprovado ? 'text-red-600' : 'text-emerald-700')}>
                        {pct == null ? '—' : reprovado ? 'Atenção' : 'Regular'}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3 px-1 text-[11px] text-slate-400">
        <span><span className="font-black text-emerald-600">P</span> Presente</span>
        <span><span className="font-black text-red-600">F</span> Falta</span>
        <span><span className="font-black text-slate-400">·</span> Sem registro</span>
        <span>Situação do mês: frequência ≥ {minPct}% = Regular; abaixo = Atenção.</span>
        <span>Colunas = aulas com chamada registrada em dia letivo (fins de semana, feriados e recessos não contam).</span>
      </div>
    </div>
  );
}

function NotasBody({ payload, compact }: { payload: ReportPayload; compact: boolean }) {
  const rows = payload.notasRows ?? [];
  if (rows.length === 0) return <p className="text-center text-slate-400">Nenhum dado.</p>;
  const pad = compact ? 'p-1.5' : 'p-2';
  const TLABEL = ['1º tri', '2º tri', '3º tri'];
  const show = payload.show ?? {};

  // Filtro por trimestre específico: mostra só a média daquele trimestre.
  const t = payload.notasTerm ?? 0;
  if (t >= 1 && t <= 3) {
    const activities = payload.termActivities ?? [];
    const selected = payload.termSelectedActivities ?? activities.map((a) => a.id ?? a.name);
    return (
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white print:border-slate-300">
        <table className="w-full text-sm">
          <thead className="border-b-2 border-slate-200 bg-slate-50 text-left text-[11px] font-black uppercase tracking-wide text-slate-500">
            <tr>
              <th className={cn('sticky left-0 bg-slate-50', compact ? 'p-2' : 'p-3')}>Aluno</th>
              {selected.map((k) => {
                const act = activities.find((a) => (a.id ?? a.name) === k);
                return act ? <th key={k} className={cn('text-center', pad)}>{act.name}</th> : null;
              })}
              {show.situation ?? true ? <th className={cn('text-center', pad)}>Situação</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const m = r.terms[t - 1];
              return (
                <tr key={r.name} className="border-t border-slate-100">
                  <td className={cn('sticky left-0 bg-white font-bold text-slate-800', compact ? 'p-2' : 'p-3')}>
                    <div className="flex items-baseline gap-2">
                      <span className="w-6 shrink-0 text-right tabular-nums text-slate-400">{i + 1}.</span>
                      <span className="min-w-0 break-words leading-snug">{r.name}</span>
                    </div>
                  </td>
                  {selected.map((k) => {
                    const score = r.activityScores?.[k];
                    const max = activities.find((a) => (a.id ?? a.name) === k)?.max ?? 10;
                    // ≥ 60% do máximo = verde (ex.: 6/10, 3/5, 1,2/2). Abaixo disso, vermelho.
                    const ok = score != null && score >= max * 0.6;
                    return (
                      <td key={k} className={cn('text-center', pad)}>
                        {score != null ? <span className={cn('text-base font-black', ok ? 'text-slate-900' : 'text-red-600')}>{fmtNumber(score, 1)}</span> : '–'}
                      </td>
                    );
                  })}
                  {show.situation ?? true ? <td className={cn('text-center text-xs font-bold', pad, situacaoCls(m))}>{situacao(m)}</td> : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs font-black uppercase text-slate-500">
          <tr>
            <th className={cn('sticky left-0 bg-slate-50', compact ? 'p-2' : 'p-3')}>Aluno</th>
            {TLABEL.map((t, idx) => (
              (show[`term${idx + 1}`] ?? true) ? <th key={t} className={cn('text-center', pad)}>{t}</th> : null
            ))}
            {(show.final ?? true) ? <th className={cn('text-center', pad)}>Final</th> : null}
            {(show.situation ?? true) ? <th className={cn('text-center', pad)}>Situação</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.name} className="border-t border-slate-100">
              <td className={cn('sticky left-0 bg-white font-bold text-slate-800', compact ? 'p-2' : 'p-3')}>
                <span className="mr-2 inline-block w-6 shrink-0 text-right tabular-nums text-slate-400">{i + 1}.</span>{r.name}
              </td>
              {r.terms.map((m, j) => ((show[`term${j + 1}`] ?? true) ? (
                <td key={j} className={cn('text-center', pad)}>
                  {m != null ? <span className={cn('font-bold', m >= 6 ? 'text-slate-900' : 'text-red-600')}>{fmtNumber(m, 1)}</span> : '–'}
                </td>
              ) : null))}
              {(show.final ?? true) ? (
                <td className={cn('text-center', pad)}>
                  {r.final != null ? <span className={cn('font-black', r.final >= 6 ? 'text-slate-900' : 'text-red-600')}>{fmtNumber(r.final, 1)}</span> : '–'}
                </td>
              ) : null}
              {(show.situation ?? true) ? <td className={cn('text-center text-xs font-bold', pad, situacaoCls(r.final))}>{situacao(r.final)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Fechamento anual (padrão ata/diário de fim de ano): por aluno, nota e faltas de
 * cada trimestre, média anual, frequência anual e situação final na disciplina.
 */
function AnnualBody({ payload, compact, minPct }: { payload: ReportPayload; compact: boolean; minPct: number }) {
  const rows = payload.annualRows ?? [];
  const meta = payload.annualMeta;
  const show = payload.show ?? {};
  const showNotas = show.termNotes ?? true;
  const showFreq = show.termFreq ?? true;
  const showSit = show.situation ?? true;
  if (rows.length === 0) return <p className="text-center text-slate-400">Nenhum aluno na turma.</p>;
  const pad = compact ? 'px-1.5 py-1' : 'px-2 py-1.5';
  const perTerm = (showNotas ? 1 : 0) + (showFreq ? 1 : 0);
  const pending = rows.filter((r) => r.situacao !== 'Aprovado');

  return (
    <div className="space-y-5">
      {meta ? (
        <div className="break-inside-avoid rounded-xl border border-slate-200 bg-white p-4 text-sm print:border-slate-300">
          <p className="mb-2 text-[11px] font-black uppercase tracking-wide text-slate-500">Registro das chamadas — {meta.year}</p>
          <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2 print:grid-cols-2">
            <p><span className="text-slate-500">Início das chamadas (1ª aula registrada):</span> <b>{meta.firstDate ? fmtBR(meta.firstDate) : '—'}</b></p>
            <p><span className="text-slate-500">Última aula registrada:</span> <b>{meta.lastDate ? fmtBR(meta.lastDate) : '—'}</b></p>
            <p><span className="text-slate-500">Primeiro lançamento no sistema:</span> <b>{meta.firstLaunch ? fmtBR(meta.firstLaunch) : '—'}</b></p>
            <p><span className="text-slate-500">Aulas registradas no ano:</span> <b>{meta.aulasTotal}</b></p>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {meta.aulasPorTri.map((n, i) => (
              <span key={i} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                {i + 1}º tri ({meta.termRanges[i]}): {n} aula(s)
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white print:border-slate-300">
        <table className="w-full border-collapse text-center text-xs tabular-nums">
          <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wide text-slate-500">
            <tr>
              <th rowSpan={2} className={cn('sticky left-0 z-10 border-b-2 border-slate-200 bg-slate-50 text-left', pad)}>Aluno</th>
              {perTerm
                ? [1, 2, 3].map((t) => (
                    <th key={t} colSpan={perTerm} className={cn('border-l border-slate-200', pad)}>{t}º trimestre</th>
                  ))
                : null}
              <th colSpan={4 + (showSit ? 1 : 0)} className={cn('border-l-2 border-slate-300', pad)}>Resultado anual</th>
            </tr>
            <tr className="border-b-2 border-slate-200">
              {perTerm
                ? [1, 2, 3].map((t) => (
                    <FragmentCells key={t} cls={pad} notas={showNotas} freq={showFreq} />
                  ))
                : null}
              <th className={cn('border-l-2 border-slate-300', pad)}>Média</th>
              <th className={pad}>Aulas</th>
              <th className={pad}>Faltas</th>
              <th className={pad}>Freq.</th>
              {showSit ? <th className={pad}>Situação</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const lowFreq = r.pct != null && r.pct < minPct;
              return (
                <tr key={r.name} className="border-t border-slate-100 bg-white even:bg-slate-50">
                  <td className={cn('sticky left-0 z-10 bg-inherit text-left text-[13px] font-bold text-slate-800', pad)}>
                    <span className="inline-flex items-baseline gap-1.5">
                      <span className="w-5 shrink-0 text-right text-slate-400">{i + 1}</span>
                      <span className="break-words leading-snug">{r.name}</span>
                    </span>
                  </td>
                  {perTerm
                    ? [0, 1, 2].map((t) => (
                        <TermCells key={t} cls={pad} nota={r.notas[t]} faltas={r.freq[t]?.aulas ? r.freq[t].faltas : null} notas={showNotas} freq={showFreq} />
                      ))
                    : null}
                  <td className={cn('border-l-2 border-slate-300 text-sm font-black', pad, r.final != null && r.final < 6 ? 'text-red-600' : 'text-slate-900')}>
                    {fmtNumber(r.final, 1)}
                  </td>
                  <td className={pad}>{r.aulas || '—'}</td>
                  <td className={cn('font-bold text-red-600', pad)}>{r.aulas ? r.faltas : '—'}</td>
                  <td className={cn('font-black', pad, lowFreq ? 'text-red-600' : 'text-emerald-700')}>{r.pct != null ? `${fmtNumber(r.pct, 1)}%` : '—'}</td>
                  {showSit ? (
                    <td className={cn('whitespace-nowrap text-[11px] font-black', pad, r.situacao === 'Aprovado' ? 'text-slate-900' : 'text-red-600')}>{r.situacao}</td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {pending.length ? (
        <div className="break-inside-avoid rounded-xl border border-amber-200 bg-amber-50/60 p-4 print:bg-transparent">
          <p className="mb-2 text-[11px] font-black uppercase tracking-wide text-amber-800">Para o conselho de classe — {pending.length} aluno(s)</p>
          <ul className="space-y-1 text-sm">
            {pending.map((r) => (
              <li key={r.name} className="flex flex-wrap gap-x-2">
                <b className="text-slate-800">{r.name}</b>
                <span className="text-slate-600">
                  {r.situacao} — média {fmtNumber(r.final, 1)} · frequência {r.pct != null ? `${fmtNumber(r.pct, 1)}%` : '—'} ({r.faltas} falta(s) em {r.aulas} aula(s))
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="px-1 text-[11px] leading-relaxed text-slate-500">
        Critérios: média anual = média dos trimestres; aprovação com média ≥ 6,0 e frequência ≥ {minPct}% (LDB 9.394/96, art. 24, VI
        {minPct !== FREQ_MINIMA ? `; mínimo legal ${FREQ_MINIMA}%` : ''}). Frequência = presenças ÷ aulas com chamada registrada em dias
        letivos; sábados, domingos, feriados e recessos do calendário escolar não entram na conta.
      </p>
    </div>
  );
}

function FragmentCells({ cls, notas, freq }: { cls: string; notas: boolean; freq: boolean }) {
  return (
    <>
      {notas ? <th className={cn('border-l border-slate-200', cls)}>Nota</th> : null}
      {freq ? <th className={cn(!notas && 'border-l border-slate-200', cls)}>Faltas</th> : null}
    </>
  );
}

function TermCells({ cls, nota, faltas, notas, freq }: { cls: string; nota: number | null; faltas: number | null; notas: boolean; freq: boolean }) {
  return (
    <>
      {notas ? (
        <td className={cn('border-l border-slate-200 font-bold', cls, nota != null && nota < 6 ? 'text-red-600' : 'text-slate-900')}>{fmtNumber(nota, 1)}</td>
      ) : null}
      {freq ? <td className={cn(!notas && 'border-l border-slate-200', 'text-slate-600', cls)}>{faltas ?? '—'}</td> : null}
    </>
  );
}
