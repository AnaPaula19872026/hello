import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { endOfMonth, format, startOfMonth, subMonths } from 'date-fns';
import { BarChart3, CalendarOff, Check, Eye, FileDown, List, Printer, Rows3, Send, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { ReportView } from '../components/ReportView';
import { ShareModal } from '../components/ShareModal';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, Segmented, Select, Loading} from '../components/ui';
import { cn } from '../lib/cn';
import { successToast } from '../components/Feedback';
import { downloadXlsx } from '../lib/importSheet';
import { useNonSchoolDays } from '../lib/schoolCalendar';
import { groupByMonth, weekdayLetter } from '../lib/schooldays';
import { attendanceTimeline, deleteAttendanceSession, listClasses, listSchools, listStudentsByClass, reportAttendance, reportTerms, reportTermDetails } from '../lib/queries';
import {
  CREDITO_OVERRIDE_KEY,
  MONTHS,
  SCHOOL_YEAR_MONTHS,
  SUBJECT,
  SUBJECT_SHORT,
  TERM_MONTHS,
  collapseCreditoColumns,
  creditoSumFrom,
  isCreditoActivity,
  situacaoFinal,
  termOfDate,
  type AnnualMeta,
  type AnnualRow,
  type ReportPayload,
} from '../lib/types';

type Tipo = 'freq' | 'notas' | 'anual';
const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const termRangeLabel = (t: number) => `${MES_CURTO[TERM_MONTHS[t][0]]}–${MES_CURTO[TERM_MONTHS[t][1]]}`;
const today = new Date();
const iso = (d: Date) => format(d, 'yyyy-MM-dd');
const fmtBR = (s: string) => s.split('-').reverse().join('/');

export function ReportsPage() {
  const [tipo, setTipo] = useState<Tipo>('freq');
  const [classId, setClassId] = useState('');
  const [from, setFrom] = useState(iso(startOfMonth(today)));
  const [to, setTo] = useState(iso(endOfMonth(today)));
  const [year, setYear] = useState(today.getFullYear());
  const [studentId, setStudentId] = useState('all');
  const [minPct, setMinPct] = useState(75);
  const [onlyBelow, setOnlyBelow] = useState(false);
  const [notaTerm, setNotaTerm] = useState(0); // 0 = todos os trimestres
  const [selectedActivities, setSelectedActivities] = useState<string[]>([]);
  const [activePreset, setActivePreset] = useState('mes');
  const [freqLayout, setFreqLayout] = useState<'list' | 'grid'>('grid');
  const [compact, setCompact] = useState(false);
  const [preview, setPreview] = useState(false);
  const [share, setShare] = useState(false);

  // Campos que o professor pode escolher para incluir no relatório
  const [showFields, setShowFields] = useState<Record<string, boolean>>(() => ({
    // notas
    term1: true,
    term2: true,
    term3: true,
    final: true,
    situation: true,
    // frequência
    present: true,
    absent: true,
    pct: true,
    absentDays: false,
    // fechamento anual
    termNotes: true,
    termFreq: true,
  }));

  const location = useLocation();
  useEffect(() => {
    const fromState = (location.state as { classId?: string } | null)?.classId;
    if (fromState) setClassId(fromState);
  }, [location.state]);

  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: listClasses });
  const { data: schools = [] } = useQuery({ queryKey: ['schools'], queryFn: listSchools });
  const { data: students = [] } = useQuery({
    queryKey: ['students-by-class', classId],
    queryFn: () => listStudentsByClass(classId),
    enabled: !!classId,
  });

  const klass = classes.find((c) => c.id === classId);
  const className = klass?.name ?? '';
  const school = schools.find((s) => s.id === klass?.school_id);

  // Dias não letivos (feriados nacionais + calendário da escola: feriados locais e recessos).
  const fromYear = Number(from.slice(0, 4));
  const toYear = Number(to.slice(0, 4));
  const nsYears = tipo === 'freq' ? Array.from({ length: Math.max(1, toYear - fromYear + 1) }, (_, i) => fromYear + i) : [year];
  const nonSchoolQ = useNonSchoolDays(nsYears, !!classId && tipo !== 'notas');
  const nsReady = !nonSchoolQ.isLoading;
  const nsSig = nonSchoolQ.data?.size ?? -1;

  // Início real das chamadas da turma (1ª aula registrada / 1º lançamento).
  const timelineQ = useQuery({ queryKey: ['attendance-timeline', 'reports'], queryFn: attendanceTimeline, enabled: !!classId });
  const classStart = classId ? timelineQ.data?.byClass[classId] : undefined;

  const freq = useQuery({
    queryKey: ['rep-freq', classId, from, to, nsSig],
    queryFn: () => reportAttendance(classId, from, to, nonSchoolQ.data),
    enabled: tipo === 'freq' && !!classId && nsReady,
  });

  // Fechamento anual: frequência do ano inteiro (até hoje) + notas dos 3 trimestres.
  const yearEnd = `${year}-12-31` < iso(today) ? `${year}-12-31` : iso(today);
  const annualFreq = useQuery({
    queryKey: ['rep-anual-freq', classId, year, yearEnd, nsSig],
    queryFn: () => reportAttendance(classId, `${year}-01-01`, yearEnd, nonSchoolQ.data),
    enabled: tipo === 'anual' && !!classId && nsReady,
  });
  const annualNotas = useQuery({
    queryKey: ['rep-notas', classId, year],
    queryFn: () => reportTerms(classId, year),
    enabled: tipo === 'anual' && !!classId,
  });
  const notas = useQuery({
    queryKey: ['rep-notas', classId, year],
    queryFn: () => reportTerms(classId, year),
    enabled: tipo === 'notas' && !!classId,
  });

  const termDetails = useQuery({
    queryKey: ['rep-notas-term-details', classId, year, notaTerm],
    queryFn: () => reportTermDetails(classId, year, notaTerm),
    enabled: tipo === 'notas' && !!classId && notaTerm >= 1,
  });

  // Colunas exibidas: várias atividades de crédito viram UMA coluna "Crédito variável".
  const termDisplayActs = useMemo(() => collapseCreditoColumns(termDetails.data?.activities ?? []), [termDetails.data]);
  // Chaves das colunas do trimestre; inicializa a seleção com TODAS sempre que mudam
  // (turma/ano/trimestre). Assim "Limpar" realmente esvazia e "Todas" remarca.
  const termActKeys = useMemo(() => termDisplayActs.map((a) => a.id ?? a.name), [termDisplayActs]);
  const termActSig = termActKeys.join('|');
  useEffect(() => {
    if (termActKeys.length) setSelectedActivities(termActKeys);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termActSig]);

  const toggleField = (k: string) => setShowFields((s) => ({ ...s, [k]: !s[k] }));

  // "Todas / Limpar" únicos: agem sobre os campos do relatório E as atividades do trimestre.
  const fieldKeys =
    tipo === 'freq'
      ? ['present', 'absent', 'pct', 'absentDays', 'situation']
      : tipo === 'anual'
        ? ['termNotes', 'termFreq', 'situation']
        : notaTerm === 0
        ? ['term1', 'term2', 'term3', 'final', 'situation']
        : ['situation'];
  const showActivities = tipo === 'notas' && notaTerm >= 1 && !!termDetails.data;
  const selectAllFields = () => {
    setShowFields((s) => {
      const n = { ...s };
      fieldKeys.forEach((k) => (n[k] = true));
      return n;
    });
    if (showActivities) setSelectedActivities(termActKeys);
  };
  const clearAllFields = () => {
    setShowFields((s) => {
      const n = { ...s };
      fieldKeys.forEach((k) => (n[k] = false));
      return n;
    });
    if (showActivities) setSelectedActivities([]);
  };

  // Colunas do mapa de chamada: SÓ as aulas com chamada registrada em dia letivo.
  // (Antes eram todos os dias úteis, e dia sem chamada aparecia como "P" — errado.)
  const gridDates = useMemo(() => (freqLayout === 'grid' ? freq.data?.dates ?? [] : []), [freqLayout, freq.data]);

  // Linhas do fechamento anual.
  const annual = useMemo((): { rows: AnnualRow[]; meta: AnnualMeta } | null => {
    if (tipo !== 'anual' || !annualFreq.data || !annualNotas.data) return null;
    const dates = annualFreq.data.dates ?? [];
    const aulasPorTri = [1, 2, 3].map((t) => dates.filter((d) => termOfDate(d) === t).length);
    const notasById = new Map(annualNotas.data.map((n) => [n.student_id, n]));
    const src = studentId === 'all' ? annualFreq.data.rows : annualFreq.data.rows.filter((r) => r.student_id === studentId);
    const rows: AnnualRow[] = src.map((r) => {
      const n = notasById.get(r.student_id);
      const freqT = [1, 2, 3].map((t) => {
        let pres = 0;
        let falt = 0;
        for (const [d, ok] of Object.entries(r.days ?? {})) {
          if (termOfDate(d) !== t) continue;
          if (ok) pres++;
          else falt++;
        }
        const aulas = pres + falt;
        return { aulas, faltas: falt, pct: aulas ? Math.round((pres / aulas) * 1000) / 10 : null };
      });
      const pct = r.total ? r.pct : null;
      const final = n?.final ?? null;
      return {
        name: r.name,
        notas: n?.terms.slice(0, 3) ?? [null, null, null],
        final,
        freq: freqT,
        aulas: r.total,
        faltas: r.absent,
        pct,
        situacao: situacaoFinal(final, pct, minPct),
      };
    });
    return {
      rows,
      meta: {
        year,
        firstDate: classStart?.firstDate ?? dates[0] ?? null,
        firstLaunch: classStart?.firstLaunch ?? null,
        lastDate: dates[dates.length - 1] ?? null,
        aulasPorTri,
        aulasTotal: dates.length,
        termRanges: [1, 2, 3].map(termRangeLabel),
      },
    };
  }, [tipo, annualFreq.data, annualNotas.data, studentId, year, classStart, minPct]);

  // Chamadas feitas em dia não letivo: podem ir para a lixeira daqui mesmo.
  const qc = useQueryClient();
  const ignored = (tipo === 'anual' ? annualFreq.data?.ignored : tipo === 'freq' ? freq.data?.ignored : undefined) ?? [];
  const trashSession = useMutation({
    mutationFn: deleteAttendanceSession,
    onSuccess: () => {
      ['rep-freq', 'rep-anual-freq', 'recent-sessions', 'attendance-timeline', 'attendance-alerts', 'session'].forEach((k) =>
        qc.invalidateQueries({ queryKey: [k] }),
      );
      successToast('Chamada enviada para a lixeira');
    },
  });

  function preset(p: 'mes' | 'mesPassado' | 'ano' | 'tri1' | 'tri2' | 'tri3') {
    setActivePreset(p);
    const y = today.getFullYear();
    if (p === 'mes') {
      setFrom(iso(startOfMonth(today)));
      setTo(iso(endOfMonth(today)));
    } else if (p === 'mesPassado') {
      const d = subMonths(today, 1);
      setFrom(iso(startOfMonth(d)));
      setTo(iso(endOfMonth(d)));
    } else if (p === 'ano') {
      // ano letivo: fev a nov
      setFrom(iso(new Date(y, SCHOOL_YEAR_MONTHS[0], 1)));
      setTo(iso(endOfMonth(new Date(y, SCHOOL_YEAR_MONTHS[1], 1))));
    } else {
      const n = Number(p.slice(3)); // 1..3
      const [a, b] = TERM_MONTHS[n];
      setFrom(iso(new Date(y, a, 1)));
      setTo(iso(endOfMonth(new Date(y, b, 1))));
    }
  }

  const freqRows = useMemo(() => {
    let r = freq.data?.rows ?? [];
    if (studentId !== 'all') r = r.filter((x) => x.student_id === studentId);
    if (onlyBelow) r = r.filter((x) => x.pct < minPct);
    return r;
  }, [freq.data, studentId, onlyBelow, minPct]);

  const notasRows = useMemo(() => {
    let r = notas.data ?? [];
    if (studentId !== 'all') r = r.filter((x) => x.student_id === studentId);
    return r;
  }, [notas.data, studentId]);

  // Relatório pronto (usado na tela, na pré-visualização e no link compartilhado).
  const payload: ReportPayload | null = useMemo(() => {
    if (!classId) return null;
    const reportSchool = school
      ? { name: school.name, logo_url: school.logo_url, address: school.address, city: school.city, phone: school.phone }
      : null;
    const generatedAt = format(today, 'dd/MM/yyyy');
    if (tipo === 'anual') {
      return {
        kind: 'anual',
        school: reportSchool,
        className,
        title: `Fechamento anual — Notas e Frequência`,
        period: `Ano letivo ${year}`,
        generatedAt,
        subject: SUBJECT,
        minPct,
        startDate: classStart?.firstDate ?? null,
        ignoredDates: annualFreq.data?.ignored ?? [],
        annualRows: annual?.rows ?? [],
        annualMeta: annual?.meta,
        show: showFields,
      };
    }
    if (tipo === 'freq') {
      return {
        kind: 'freq',
        school: reportSchool,
        className,
        title: 'Relatório de Frequência',
        period: `${fmtBR(from)} a ${fmtBR(to)}`,
        generatedAt,
        minPct,
        sessions: freq.data?.sessions ?? 0,
        startDate: classStart?.firstDate ?? null,
        ignoredDates: freq.data?.ignored ?? [],
        examDates: freq.data?.examDates ?? [],
        dates: freq.data?.dates ?? [],
        gridDates,
        layout: freqLayout,
        freqRows: freqRows.map((r) => ({ name: r.name, present: r.present, absent: r.absent, total: r.total, pct: r.pct, absentDates: r.absentDates, days: r.days })),
        show: showFields,
      };
    }
    if (notaTerm >= 1) {
      const detail = termDetails.data;
      const rawActivities = detail?.activities ?? [];
      const displayActivities = collapseCreditoColumns(rawActivities);
      const creditActs = rawActivities.filter(isCreditoActivity);
      const rows = (detail?.rows ?? []).filter((r) => (studentId !== 'all' ? r.student_id === studentId : true));
      return {
        kind: 'notas',
        school: reportSchool,
        className,
        title: `Relatório parcial de notas`,
        period: `${notaTerm}º trimestre / ${year}`,
        generatedAt,
        subject: SUBJECT,
        notasRows: rows.map((r) => {
          // Injeta a soma do crédito variável na coluna virtual (0–10). Não altera a média.
          const scores = { ...r.activities } as Record<string, number | null>;
          if (creditActs.length) scores[CREDITO_OVERRIDE_KEY] = creditoSumFrom((a) => r.activities[a.id ?? a.name], creditActs);
          return { name: r.name, terms: [r.termAvg], final: r.termAvg, activityScores: scores };
        }),
        notasTerm: notaTerm,
        termActivities: displayActivities,
        termSelectedActivities: selectedActivities,
        show: showFields,
      };
    }
    return {
      kind: 'notas',
      school: reportSchool,
      className,
      title: `Relatório de Notas`,
      period: String(year),
      generatedAt,
      subject: SUBJECT,
      notasRows: notasRows.map((r) => ({ name: r.name, terms: r.terms, final: r.final })),
      notasTerm: notaTerm,
      show: showFields,
    };
  }, [classId, tipo, school, className, from, to, minPct, freq.data, freqRows, gridDates, freqLayout, year, notasRows, notaTerm, showFields, termDetails.data, selectedActivities, classStart, annual, annualFreq.data]);

  // Nome automático (curto): Atividade - Turma - Trimestre. Ex.: "TESTE - 6º ANO - 2º tri"
  const safeFileName = (s: string) => s.replace(/[\/\\:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
  function reportBaseName(): string {
    const turmaShort = className.split(/\s*[-–]\s*/)[0].trim();
    if (tipo === 'anual') return safeFileName(`Fechamento ${year} - ${SUBJECT_SHORT} - ${turmaShort}`);
    if (tipo === 'freq') {
      const kind = freqLayout === 'grid' ? 'Chamada' : 'Frequência';
      return safeFileName(`${kind} - ${turmaShort} - ${fmtBR(from)} a ${fmtBR(to)}`);
    }
    if (notaTerm >= 1) {
      const acts = termDisplayActs.filter((a) => selectedActivities.includes(a.id ?? a.name)).map((a) => a.name);
      return safeFileName(`${SUBJECT_SHORT} - ${turmaShort} - ${notaTerm}º tri - ${acts.length ? acts.join(', ') : 'Notas'}`);
    }
    return safeFileName(`${SUBJECT_SHORT} - ${turmaShort} - ${year} - Notas`);
  }

  function printPdf() {
    const prev = document.title;
    document.title = reportBaseName();
    const restore = () => {
      document.title = prev;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
  }

  function exportExcel() {
    const titulo = [school?.name ?? 'Escola'];
    const inicio = classStart?.firstDate ? [`Chamadas registradas desde ${fmtBR(classStart.firstDate)}`] : [];
    if (tipo === 'anual' && annual) {
      const { rows, meta } = annual;
      const sn = showFields.termNotes ?? true;
      const sf = showFields.termFreq ?? true;
      const ss = showFields.situation ?? true;
      const head = ['Nº', 'Aluno'];
      [1, 2, 3].forEach((t) => {
        if (sn) head.push(`${t}º tri - Nota`);
        if (sf) head.push(`${t}º tri - Faltas`);
      });
      head.push('Média anual', 'Aulas', 'Faltas', 'Frequência %', ...(ss ? ['Situação'] : []));
      const aoa: (string | number | null)[][] = [
        titulo,
        [`Fechamento anual ${year} — ${SUBJECT} — Turma ${className}`],
        [`Início das chamadas: ${meta.firstDate ? fmtBR(meta.firstDate) : '—'} · Última aula: ${meta.lastDate ? fmtBR(meta.lastDate) : '—'} · Aulas registradas: ${meta.aulasTotal} (${meta.aulasPorTri.map((n, i) => `${i + 1}º tri: ${n}`).join(', ')})`],
        [],
        head,
        ...rows.map((r, i) => {
          const line: (string | number | null)[] = [i + 1, r.name];
          [0, 1, 2].forEach((t) => {
            if (sn) line.push(r.notas[t]);
            if (sf) line.push(r.freq[t]?.aulas ? r.freq[t].faltas : null);
          });
          line.push(r.final, r.aulas, r.faltas, r.pct, ...(ss ? [r.situacao] : []));
          return line;
        }),
        [],
        [`Critérios: aprovação com média anual ≥ 6,0 e frequência ≥ ${minPct}% (LDB 9.394/96, art. 24, VI). Frequência = presenças ÷ aulas registradas em dias letivos.`],
      ];
      if (annualFreq.data?.ignored?.length) {
        aoa.push([`Chamadas desconsideradas (dia não letivo): ${annualFreq.data.ignored.map((d) => `${fmtBR(d.date)} ${d.reason}`).join('; ')}`]);
      }
      downloadXlsx(`${reportBaseName()}.xlsx`, aoa, `Fechamento ${year}`);
      return;
    }
    if (tipo === 'freq' && freqLayout === 'grid' && gridDates.length) {
      // Mapa de chamada: matriz aluno × aula registrada (P/F), um bloco por mês.
      const aoa: (string | number | null)[][] = [titulo, [`Mapa de chamada — Turma ${className} — ${fmtBR(from)} a ${fmtBR(to)}`], inicio, []];
      const incSit = !!showFields.situation;
      for (const m of groupByMonth(gridDates)) {
        aoa.push([`${MONTHS[m.month - 1]} / ${m.year} — ${m.days.length} aula(s)`]);
        aoa.push(['', ...m.days.map((d) => weekdayLetter(d))]);
        aoa.push(['Aluno', ...m.days.map((d) => Number(d.slice(8, 10))), 'Pres.', 'Faltas', '%', ...(incSit ? ['Situação'] : [])]);
        for (const r of freqRows) {
          let faltas = 0;
          let present = 0;
          const cells = m.days.map((d) => {
            const st = r.days?.[d];
            if (st === false) faltas++;
            if (st === true) present++;
            return st === false ? 'F' : st === true ? 'P' : '·';
          });
          const tot = present + faltas;
          const pct = tot ? Math.round((present / tot) * 1000) / 10 : null;
          aoa.push([r.name, ...cells, present, faltas, pct, ...(incSit ? [pct == null ? '—' : pct < minPct ? 'Atenção' : 'Regular'] : [])]);
        }
        aoa.push([]);
      }
      downloadXlsx(`${reportBaseName()}.xlsx`, aoa, 'Mapa de chamada');
    } else if (tipo === 'freq') {
      const aoa: (string | number | null)[][] = [
        titulo,
        [`Frequência — Turma ${className} — ${fmtBR(from)} a ${fmtBR(to)}`],
        inicio,
        [],
        ['Aluno', 'Presenças', 'Faltas', 'Total', '% Presença', 'Dias de falta'],
        ...freqRows.map((r) => [r.name, r.present, r.absent, r.total, r.pct, r.absentDates.map(fmtBR).join(', ')]),
      ];
      downloadXlsx(`${reportBaseName()}.xlsx`, aoa, 'Frequência');
    } else {
      const sit = (m: number | null) => (m == null ? '—' : m >= 6 ? 'Aprovado' : 'Recuperação');
      const includeSituation = !!showFields.situation;
      const aoa: (string | number | null)[][] =
        notaTerm >= 1 && notaTerm <= 3
          ? [
              titulo,
              [`Notas (${SUBJECT}) — Turma ${className} — ${notaTerm}º trimestre / ${year}`],
              [],
              ['Aluno', `${notaTerm}º tri`, ...(includeSituation ? ['Situação'] : [])],
              ...notasRows.map((r) => [r.name, r.terms[notaTerm - 1], ...(includeSituation ? [sit(r.terms[notaTerm - 1])] : [])]),
            ]
          : [
              titulo,
              [`Notas (${SUBJECT}) — Turma ${className} — ${year}`],
              [],
              ['Aluno', ...(showFields.term1 ? ['1º tri'] : []), ...(showFields.term2 ? ['2º tri'] : []), ...(showFields.term3 ? ['3º tri'] : []), ...(showFields.final ? ['Final'] : []), ...(includeSituation ? ['Situação'] : [])],
              ...notasRows.map((r) => [
                r.name,
                ...(showFields.term1 ? [r.terms[0]] : []),
                ...(showFields.term2 ? [r.terms[1]] : []),
                ...(showFields.term3 ? [r.terms[2]] : []),
                ...(showFields.final ? [r.final] : []),
                ...(includeSituation ? [sit(r.final)] : []),
              ]),
            ];
      downloadXlsx(`${reportBaseName()}.xlsx`, aoa, 'Notas');
    }
  }

  const years = [today.getFullYear() - 1, today.getFullYear(), today.getFullYear() + 1];
  const loading =
    tipo === 'freq'
      ? freq.isLoading || nonSchoolQ.isLoading
      : tipo === 'anual'
        ? annualFreq.isLoading || annualNotas.isLoading || nonSchoolQ.isLoading
        : notas.isLoading;

  return (
    <div>
      <div className="no-print">
        <PageHeader
          title="Relatórios"
          subtitle="Frequência e notas, com filtros, compartilhamento e exportação."
        />

        {/* Filtros */}
        <Card className="mb-5">
          <Segmented<Tipo>
            className="mb-4"
            value={tipo}
            onChange={setTipo}
            options={[
              { value: 'freq', label: 'Frequência' },
              { value: 'notas', label: 'Notas' },
              { value: 'anual', label: 'Fechamento anual' },
            ]}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Turma">
              <Select value={classId} onChange={(e) => setClassId(e.target.value)}>
                <option value="">Selecione a turma…</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Aluno">
              <Select value={studentId} onChange={(e) => setStudentId(e.target.value)} disabled={!classId}>
                <option value="all">Todos os alunos</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>{s.full_name}</option>
                ))}
              </Select>
            </Field>

            {tipo === 'freq' ? (
              <>
                <Field label="De">
                  <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
                </Field>
                <Field label="Até">
                  <Input type="date" value={to} min={from} max={iso(today)} onChange={(e) => setTo(e.target.value)} />
                </Field>
              </>
            ) : (
              <Field label="Ano">
                <Select value={year} onChange={(e) => setYear(Number(e.target.value))}>
                  {years.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          {tipo === 'anual' ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <p className="text-xs font-semibold text-muted-foreground">
                Notas dos 3 trimestres + frequência do ano ({termRangeLabel(1)} · {termRangeLabel(2)} · {termRangeLabel(3)}) e situação final por aluno.
              </p>
              <div className="ml-auto flex items-center gap-2">
                <span className="text-xs font-bold text-muted-foreground">Frequência mínima</span>
                <Select value={minPct} onChange={(e) => setMinPct(Number(e.target.value))} className="w-24 py-1.5">
                  {[60, 70, 75, 80, 90].map((p) => (
                    <option key={p} value={p}>{p}%</option>
                  ))}
                </Select>
              </div>
            </div>
          ) : null}

          {tipo === 'freq' ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {([['mes', 'Este mês'], ['mesPassado', 'Mês passado'], ['ano', 'Ano letivo'], ['tri1', '1º trimestre'], ['tri2', '2º trimestre'], ['tri3', '3º trimestre']] as const).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => preset(key)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-xs font-bold transition',
                    activePreset === key ? 'bg-emerald-600 text-white' : 'bg-muted text-muted-foreground hover:bg-muted',
                  )}
                >
                  {label}
                </button>
              ))}
              <div className="ml-auto flex items-center gap-2">
                <label className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                  <input type="checkbox" checked={onlyBelow} onChange={(e) => setOnlyBelow(e.target.checked)} />
                  Só faltosos abaixo de
                </label>
                <Select value={minPct} onChange={(e) => setMinPct(Number(e.target.value))} className="w-24 py-1.5">
                  {[60, 70, 75, 80, 90].map((p) => (
                    <option key={p} value={p}>{p}%</option>
                  ))}
                </Select>
              </div>
            </div>
          ) : null}

          {tipo === 'freq' ? (
            <Segmented<'list' | 'grid'>
              className="mt-3"
              value={freqLayout}
              onChange={setFreqLayout}
              options={[
                { value: 'grid', label: 'Mapa de chamada' },
                { value: 'list', label: 'Lista detalhada' },
              ]}
            />
          ) : null}

          {tipo === 'notas' ? (
            <Segmented<number>
              className="mt-3"
              value={notaTerm}
              onChange={setNotaTerm}
              options={[
                { value: 0, label: 'Todos' },
                { value: 1, label: '1º trimestre' },
                { value: 2, label: '2º trimestre' },
                { value: 3, label: '3º trimestre' },
              ]}
            />
          ) : null}

          {/* Campos selecionáveis pelo professor */}
          <div className="mt-4 space-y-4 rounded-2xl border border-border bg-muted/30 p-4">
            {/* Cabeçalho geral: Todas/Limpar únicos p/ campos + atividades */}
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-black uppercase tracking-wide text-muted-foreground">Campos do relatório</p>
                {showActivities ? (
                  <p className="text-[11px] font-semibold text-muted-foreground">{selectedActivities.length} de {termActKeys.length} atividade(s) selecionada(s)</p>
                ) : null}
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button
                  onClick={selectAllFields}
                  className="rounded-lg bg-card px-2.5 py-1 text-xs font-bold text-muted-foreground shadow-sm transition hover:text-foreground"
                >
                  Todas
                </button>
                <button
                  onClick={clearAllFields}
                  className="rounded-lg bg-card px-2.5 py-1 text-xs font-bold text-muted-foreground shadow-sm transition hover:text-foreground"
                >
                  Limpar
                </button>
              </div>
            </div>

            <div>
              <div className="flex flex-wrap gap-2">
                {tipo === 'anual' ? (
                  <>
                    <Chip on={showFields.termNotes ?? true} onClick={() => toggleField('termNotes')}>Notas por trimestre</Chip>
                    <Chip on={showFields.termFreq ?? true} onClick={() => toggleField('termFreq')}>Faltas por trimestre</Chip>
                    <Chip on={!!showFields.situation} onClick={() => toggleField('situation')}>Situação final</Chip>
                  </>
                ) : tipo === 'notas' ? (
                  <>
                    {notaTerm === 0 ? (
                      <>
                        <Chip on={!!showFields.term1} onClick={() => toggleField('term1')}>1º tri</Chip>
                        <Chip on={!!showFields.term2} onClick={() => toggleField('term2')}>2º tri</Chip>
                        <Chip on={!!showFields.term3} onClick={() => toggleField('term3')}>3º tri</Chip>
                        <Chip on={!!showFields.final} onClick={() => toggleField('final')}>Final</Chip>
                      </>
                    ) : null}
                    <Chip on={!!showFields.situation} onClick={() => toggleField('situation')}>Situação</Chip>
                  </>
                ) : (
                  <>
                    <Chip on={!!showFields.present} onClick={() => toggleField('present')}>Presenças</Chip>
                    <Chip on={!!showFields.absent} onClick={() => toggleField('absent')}>Faltas</Chip>
                    <Chip on={!!showFields.pct} onClick={() => toggleField('pct')}>% Presença</Chip>
                    <Chip on={!!showFields.absentDays} onClick={() => toggleField('absentDays')}>Dias de falta</Chip>
                    <Chip on={!!showFields.situation} onClick={() => toggleField('situation')}>Situação</Chip>
                  </>
                )}
              </div>
            </div>

            {tipo === 'notas' && notaTerm >= 1 && termDisplayActs.length ? (
              <div className="border-t border-border pt-3">
                <p className="mb-2.5 text-xs font-black uppercase tracking-wide text-muted-foreground">Colunas de notas</p>
                <div className="flex flex-wrap gap-2">
                  {termDisplayActs.map((a) => {
                    const k = a.id ?? a.name;
                    const on = selectedActivities.includes(k);
                    return (
                      <Chip key={k} on={on} onClick={() => setSelectedActivities((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))}>
                        {a.name}
                      </Chip>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </Card>

        {/* Barra de ações (responsiva) */}
        {classId ? (
          <div className="mb-5 grid grid-cols-2 gap-2 rounded-2xl border border-border bg-card p-2 shadow-soft sm:flex sm:flex-wrap sm:items-center">
            <Button variant="ghost" onClick={() => setCompact((c) => !c)} className="w-full sm:w-auto" title="Alternar layout">
              {compact ? <Rows3 size={18} /> : <List size={18} />} {compact ? 'Detalhado' : 'Compacto'}
            </Button>
            <Button variant="ghost" onClick={() => setPreview(true)} disabled={!payload} className="w-full sm:w-auto">
              <Eye size={18} /> Visualizar
            </Button>
            <Button variant="ghost" onClick={() => setShare(true)} disabled={!payload} className="w-full sm:w-auto">
              <Send size={18} /> Enviar
            </Button>
            <Button variant="ghost" onClick={printPdf} className="w-full sm:w-auto">
              <Printer size={18} /> PDF
            </Button>
            <Button onClick={exportExcel} className="col-span-2 w-full sm:ml-auto sm:w-auto">
              <FileDown size={18} /> Excel
            </Button>
          </div>
        ) : null}
      </div>

      {/* Chamadas em dia não letivo: não contam; a professora pode mandá-las para a lixeira. */}
      {classId && ignored.length ? (
        <div className="no-print mb-5 rounded-2xl border border-slate-300 bg-slate-50 p-4">
          <p className="mb-1 flex items-center gap-2 text-sm font-black text-slate-800">
            <CalendarOff size={16} /> {ignored.length} chamada(s) em dia não letivo — desconsideradas
          </p>
          <p className="mb-3 text-xs font-semibold text-slate-500">
            Sábado, domingo, feriado ou recesso não têm aula. Essas chamadas não entram na frequência. Se foram lançadas por engano, envie para a lixeira.
          </p>
          <div className="flex flex-wrap gap-2">
            {ignored.map((d) => (
              <span key={d.date} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700">
                {fmtBR(d.date)} · {d.reason}
                {d.id ? (
                  <button
                    onClick={() => confirm(`Enviar a chamada de ${fmtBR(d.date)} para a lixeira?`) && trashSession.mutate(d.id!)}
                    disabled={trashSession.isPending}
                    className="grid h-6 w-6 place-items-center rounded-md bg-rose-50 text-rose-600 hover:bg-rose-100"
                    aria-label="Enviar para a lixeira"
                  >
                    <Trash2 size={13} />
                  </button>
                ) : null}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* Relatório */}
      {!classId ? (
        <EmptyState icon={<BarChart3 size={26} />} title="Escolha uma turma" hint="Selecione a turma para gerar o relatório." />
      ) : loading ? (
        <Loading label="Gerando…" />
      ) : payload ? (
        <ReportView payload={payload} compact={compact} />
      ) : null}

      {/* Pré-visualização */}
      <Modal open={preview} onClose={() => setPreview(false)} title="Pré-visualização" size="xl">
        {payload ? <ReportView payload={payload} compact={compact} /> : null}
      </Modal>

      <ShareModal open={share} onClose={() => setShare(false)} payload={payload} />
    </div>
  );
}

function slug(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'turma';
}

/** Chip selecionável (toggle) — padrão visual compartilhado com o modal de Notas. */
function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-bold transition',
        on
          ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
          : 'border-border bg-card text-muted-foreground hover:border-emerald-300 hover:text-foreground',
      )}
    >
      <span className={cn('grid h-4 w-4 shrink-0 place-items-center rounded-full border', on ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-border')}>
        {on ? <Check size={11} strokeWidth={3} /> : null}
      </span>
      {children}
    </button>
  );
}
