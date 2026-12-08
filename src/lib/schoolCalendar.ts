/**
 * Calendário letivo: quais dias NÃO têm aula, além de sábado e domingo.
 *
 * Fontes (somadas):
 *  1. Feriados nacionais (BrasilAPI, com fallback interno) — lib/holidays.
 *  2. Feriados cadastrados pela escola (tabela calendar_holidays: estaduais/municipais).
 *  3. Calendários montados no app (Calendário): eventos da categoria "Feriado",
 *     ou com "feriado / recesso / férias / ponto facultativo" no título, e
 *     intervalos "Início do Recesso" … "Retorno do Recesso".
 *
 * Resultado: Map "YYYY-MM-DD" → motivo (ex.: "Feriado – Aniversário de Itabuna").
 * Fins de semana não entram no mapa: use isSchoolDay / nonSchoolReason (schooldays.ts).
 */
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthProvider';
import { listNationalHolidays } from './holidays';
import { listCalendarHolidays, listCalendarsData } from './queries';
import { isoOf, parseISO } from './schooldays';
import type { CalendarBuilderData } from './types';

const NON_SCHOOL = /\b(feriado|recesso|f[ée]rias|ponto facultativo)\b/i;
// "Retorno do recesso", "Fim das férias"… marcam a VOLTA às aulas: esse dia é letivo.
const END_MARK = /\b(retorno|volta|rein[íi]cio|t[ée]rmino|fim)\b/i;
const RANGE_START = /\bin[íi]cio\b.*\b(recesso|f[ée]rias)\b/i;
const RANGE_KIND = /\b(recesso|f[ée]rias)\b/i;

function addDay(iso: string, n: number): string {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
}

function eachDay(from: string, to: string, fn: (iso: string) => void) {
  // Trava de segurança: um evento mal digitado não gera anos de "feriado".
  let guard = 0;
  for (let cur = from; cur <= to && guard < 120; cur = addDay(cur, 1), guard++) fn(cur);
}

/** Extrai dias não letivos dos eventos de um calendário montado no app. */
export function nonSchoolFromBuilder(data: CalendarBuilderData, out: Map<string, string>) {
  const catLabel = new Map((data.categories ?? []).map((c) => [c.id, c.label ?? '']));
  const events = [...(data.events ?? [])].filter((e) => e?.start).sort((a, b) => a.start.localeCompare(b.start));
  for (const ev of events) {
    const title = ev.title ?? '';
    const cat = catLabel.get(ev.categoryId) ?? '';
    if (END_MARK.test(title)) continue;

    // "Início do Recesso" (um dia só) → vai até a véspera do "Retorno do Recesso".
    if (RANGE_START.test(title) && (!ev.end || ev.end === ev.start)) {
      const back = events.find((e) => e.start > ev.start && END_MARK.test(e.title ?? '') && RANGE_KIND.test(e.title ?? ''));
      const until = back ? addDay(back.start, -1) : ev.start;
      const reason = RANGE_KIND.exec(title)?.[1]?.toLowerCase().startsWith('rec') ? 'Recesso escolar' : 'Férias escolares';
      eachDay(ev.start, until, (d) => out.has(d) || out.set(d, reason));
      continue;
    }

    if (NON_SCHOOL.test(title) || NON_SCHOOL.test(cat)) {
      eachDay(ev.start, ev.end && ev.end > ev.start ? ev.end : ev.start, (d) => out.has(d) || out.set(d, title || cat));
    }
  }
}

/** Dias não letivos (exceto fins de semana) dos anos informados. Nunca lança erro. */
export async function loadNonSchoolDays(years: number[]): Promise<Map<string, string>> {
  const ys = [...new Set(years)].filter((y) => Number.isFinite(y));
  const inYears = (iso: string) => ys.includes(Number(iso.slice(0, 4)));
  const out = new Map<string, string>();

  const [national, custom, calendars] = await Promise.all([
    Promise.all(ys.map((y) => listNationalHolidays(y))).then((l) => l.flat()),
    listCalendarHolidays().catch(() => []),
    listCalendarsData().catch(() => [] as CalendarBuilderData[]),
  ]);

  // Calendário da escola primeiro: o nome dado pela escola tem prioridade.
  const fromCal = new Map<string, string>();
  for (const data of calendars) nonSchoolFromBuilder(data, fromCal);
  for (const [d, r] of fromCal) if (inYears(d)) out.set(d, r);
  for (const h of custom) if (inYears(h.date) && !out.has(h.date)) out.set(h.date, `Feriado – ${h.title}`);
  for (const h of national) if (inYears(h.date) && !out.has(h.date)) out.set(h.date, `Feriado nacional – ${h.title}`);
  return out;
}

/** Hook: dias não letivos (feriados + recessos) dos anos pedidos, com cache. */
export function useNonSchoolDays(years: number[], enabled = true) {
  const { activeOrgId } = useAuth();
  const ys = [...new Set(years)].filter((y) => Number.isFinite(y)).sort();
  return useQuery({
    queryKey: ['non-school-days', activeOrgId, ys.join(',')],
    queryFn: () => loadNonSchoolDays(ys),
    enabled: enabled && ys.length > 0,
    staleTime: 10 * 60 * 1000,
  });
}
