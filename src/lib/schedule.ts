// Distribuição automática da Agenda — funções PURAS e determinísticas (dado o
// `from`), pra serem fáceis de testar e não esconderem regra de negócio na UI.
//
// NADA aqui é fixo/imutável: os DEFAULTS abaixo são só o ponto de partida que o
// usuário sobrescreve em user_settings.distribution_prefs (diálogo de config da
// Agenda). Cor de editoria vem do banco; ritmo vem do frequency_hint da editoria.

import { startOfWeek } from 'date-fns';
import type { DistributionPrefs, Platform } from '@/types';

export type PlatformCadenceMerged = { per_week: number; times: string[]; weekdays?: number[] };

export type MergedPrefs = {
  mirror_accounts: boolean;
  platform_times: Partial<Record<Platform, string>>;
  default_time: string;
  skip_weekends: boolean;
  per_day_limit: number;
  start_offset_days: number;
  platform_cadence: Partial<Record<Platform, PlatformCadenceMerged>>;
};

// Defaults editáveis (seed do diálogo de config). Não são regra fixa: o que
// vale é o que estiver salvo em distribution_prefs.
export const DEFAULT_DISTRIBUTION: MergedPrefs = {
  mirror_accounts: true,
  platform_times: {
    linkedin: '10:00',
    instagram: '18:30',
    facebook: '12:00',
    tiktok: '19:00',
    youtube: '17:00',
  },
  default_time: '12:00',
  skip_weekends: true,
  per_day_limit: 1,
  start_offset_days: 1,
  // Padrão de cadência por plataforma (posts/semana + horários alternados).
  platform_cadence: {
    linkedin: { per_week: 2, times: ['09:00', '15:00'] },
    instagram: { per_week: 3, times: ['12:00', '18:30'] },
    facebook: { per_week: 2, times: ['12:00'] },
    tiktok: { per_week: 3, times: ['19:00'] },
    youtube: { per_week: 1, times: ['17:00'] },
  },
};

export function mergePrefs(prefs?: DistributionPrefs | null): MergedPrefs {
  const cadence: Partial<Record<Platform, PlatformCadenceMerged>> = { ...DEFAULT_DISTRIBUTION.platform_cadence };
  for (const [plat, c] of Object.entries(prefs?.platform_cadence ?? {})) {
    const base = cadence[plat as Platform] ?? { per_week: 0, times: [] };
    cadence[plat as Platform] = {
      per_week: Math.max(0, c?.per_week ?? base.per_week),
      ...(c?.weekdays !== undefined ? { weekdays: [...new Set(c.weekdays.filter(d=>Number.isInteger(d)&&d>=0&&d<=6))] } : {}),
      times: (c?.times ?? base.times).filter(Boolean),
    };
  }
  return {
    mirror_accounts: prefs?.mirror_accounts ?? true,
    platform_times: { ...DEFAULT_DISTRIBUTION.platform_times, ...(prefs?.platform_times ?? {}) },
    default_time: prefs?.default_time ?? DEFAULT_DISTRIBUTION.default_time,
    skip_weekends: prefs?.skip_weekends ?? DEFAULT_DISTRIBUTION.skip_weekends,
    per_day_limit: Math.max(1, prefs?.per_day_limit ?? DEFAULT_DISTRIBUTION.per_day_limit),
    start_offset_days: Math.max(0, prefs?.start_offset_days ?? DEFAULT_DISTRIBUTION.start_offset_days),
    platform_cadence: cadence,
  };
}

// Cadência (posts/semana + horários) de uma plataforma. Cai nos horários
// simples (platform_times/default_time) quando não há cadência definida.
export function cadenceFor(prefs: MergedPrefs, platform: Platform): PlatformCadenceMerged {
  const c = prefs.platform_cadence[platform];
  const times = c?.times ?? [timeForPlatform(prefs, platform)];
  return { per_week: Math.max(0, c?.per_week ?? 0), times, ...(c?.weekdays!==undefined?{weekdays:c.weekdays}:{}) };
}

// Chave da semana (segunda a domingo) pra contar cadência semanal.
export function weekKey(d: Date): string {
  return startOfWeek(d, { weekStartsOn: 1 }).toISOString().slice(0, 10);
}

// 'HH:mm' -> {h, m}. Tolerante a lixo (cai em 12:00).
export function parseTime(hhmm: string): { h: number; m: number } {
  const [h, m] = (hhmm ?? '').split(':').map((x) => parseInt(x, 10));
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return { h: 12, m: 0 };
  }
  return { h, m };
}

export function timeForPlatform(prefs: MergedPrefs, platform: Platform): string {
  return prefs.platform_times[platform] ?? prefs.default_time;
}

// ---------------------------------------------------------------------------
// Conversão de fuso pra inputs datetime-local. ÚNICO ponto de verdade.
// A coluna scheduled_date guarda ISO em UTC; o input datetime-local trabalha em
// hora LOCAL. Antes isso estava inconsistente (input em UTC, legenda em local,
// save gravando string local crua) — daí o bug do "13h vira 10h".
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// FUSO DA OPERAÇÃO (Estabilização · doc 02 §9.3): o banco guarda o INSTANTE (UTC);
// entrada e exibição usam o fuso do produtor (user_settings.timezone, padrão
// America/Sao_Paulo) — não o do navegador. Assim "13h" é 13h em São Paulo mesmo
// abrindo a Hive de outro fuso, e o horário inexistente/ambíguo de troca de
// horário de verão cai num instante bem definido.
// ---------------------------------------------------------------------------
let TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo'; } catch { return 'America/Sao_Paulo'; } })();
export function setScheduleTimeZone(tz?: string | null): void {
  if (!tz) return;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); TZ = tz; } catch { /* fuso inválido: mantém o atual */ }
}
export const scheduleTimeZone = (): string => TZ;
// "Hoje" (yyyy-MM-dd) no fuso da operação — nunca o dia UTC (21h–0h em SP já seria amanhã).
export function todayISO(now: Date = new Date(), tz = TZ): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now);
}

// Diferença (minutos) entre o relógio do fuso e o UTC naquele instante.
export function tzOffsetMinutes(d: Date, tz = TZ): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - Math.floor(d.getTime() / 1000) * 1000) / 60000);
}
// Hora de parede (no fuso) → instante.
export function wallTimeToInstant(y: number, mo: number, d: number, h: number, mi: number, tz = TZ): Date {
  const guess = Date.UTC(y, mo, d, h, mi);
  const off = tzOffsetMinutes(new Date(guess), tz);
  let inst = guess - off * 60000;
  const off2 = tzOffsetMinutes(new Date(inst), tz);
  if (off2 !== off) inst = guess - off2 * 60000;            // perto da troca de horário
  return new Date(inst);
}
// Instante → Date cujos getters locais mostram a hora de parede do fuso (para grade/format).
export function toZoned(d: Date, tz = TZ): Date {
  return new Date(d.getTime() + (tzOffsetMinutes(d, tz) + d.getTimezoneOffset()) * 60000);
}
const pad = (n: number) => String(n).padStart(2, '0');
const wallString = (z: Date) => `${z.getFullYear()}-${pad(z.getMonth() + 1)}-${pad(z.getDate())}T${pad(z.getHours())}:${pad(z.getMinutes())}`;

// ISO (UTC) -> "yyyy-MM-ddTHH:mm" na hora do FUSO (valor do input datetime-local).
export function isoToLocalInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return wallString(toZoned(d));
}

// "yyyy-MM-ddTHH:mm" (hora no FUSO, vinda do input) -> ISO em UTC pra salvar.
export function localInputToIso(value: string): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value ?? '');
  if (!m) return undefined;
  return wallTimeToInstant(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).toISOString();
}

// "Agora" no formato do input datetime-local (no fuso) — pra usar em min= (bloquear passado).
export function nowLocalInput(): string {
  return wallString(toZoned(new Date()));
}

// Aplica o horário 'HH:mm' (no fuso) ao dia do calendário → instante real.
export function atTime(day: Date, hhmm: string): Date {
  const { h, m } = parseTime(hhmm);
  return wallTimeToInstant(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
}

// Data/hora legível no fuso da operação.
export function formatInZone(iso: string | Date, opts: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' }): string {
  return new Date(iso).toLocaleString('pt-BR', { ...opts, timeZone: TZ });
}

// Ritmo mínimo (em dias) entre dois posts da MESMA editoria, lido do texto livre
// `frequency_hint`. Interpretação suave — não força nada, só espaça.
export function editorialGapDays(frequencyHint?: string | null): number {
  const h = (frequencyHint ?? '').toLowerCase();
  if (!h) return 2;
  if (/\bdi[aá]ri|todo dia|todos os dias|1x ?\/ ?dia\b/.test(h)) return 1;
  if (/quinzenal|a cada 15|de 15 em 15/.test(h)) return 14;
  if (/mensal|1x ?\/ ?m[eê]s|por m[eê]s/.test(h)) return 30;
  if (/semana/.test(h)) {
    // "3x por semana" -> ~2 dias; "2x" -> ~3; "1x/1-2" -> ~4
    if (/[3-9]x|3 ?a ?5|v[aá]rias/.test(h)) return 2;
    if (/2x|2 ?a ?3/.test(h)) return 3;
    return 4;
  }
  return 2;
}

// ---------------------------------------------------------------------------
// MODO SEMI-AUTOMÁTICO (guiado) — o assistente pergunta frequência, dias e
// horários por plataforma; estas são as SUGESTÕES de boa prática que ele mostra.
//
// IMPORTANTE (honestidade): os "porquês" são QUALITATIVOS e de boa prática geral
// — NÃO são o dado real de audiência do usuário (que ainda não medimos). Nada de
// "% de acessos" inventado. Fase 2: medir o desempenho real e passar a sugerir
// com base nos dados do próprio usuário.
// ---------------------------------------------------------------------------
export interface DaySuggestion { dow: number; label: string; reason: string; recommended: boolean }
export interface TimeSuggestion { time: string; label: string; reason: string; recommended: boolean }
export interface PlatformGuide { defaultPerWeek: number; weekdays: DaySuggestion[]; times: TimeSuggestion[] }

export const PLATFORM_GUIDE: Partial<Record<Platform, PlatformGuide>> = {
  linkedin: {
    defaultPerWeek: 2,
    weekdays: [
      { dow: 1, label: 'Seg', reason: 'Começo de semana, agenda cheia de intenção', recommended: false },
      { dow: 2, label: 'Ter', reason: 'Público profissional bem atento', recommended: true },
      { dow: 3, label: 'Qua', reason: 'Meio de semana, bom pra pauta de gestão', recommended: true },
      { dow: 4, label: 'Qui', reason: 'Ainda forte, aguenta conteúdo mais denso', recommended: true },
      { dow: 5, label: 'Sex', reason: 'Cai à tarde; de manhã vai bem com algo mais leve', recommended: false },
      { dow: 6, label: 'Sáb', reason: 'Baixa atividade profissional', recommended: false },
      { dow: 0, label: 'Dom', reason: 'Alcance profissional menor no fim de semana', recommended: false },
    ],
    times: [
      { time: '08:00', label: '08h', reason: 'Início do expediente, primeira olhada no feed', recommended: true },
      { time: '12:00', label: '12h', reason: 'Pausa do almoço', recommended: true },
      { time: '17:30', label: '17h30', reason: 'Fim de expediente, um respiro antes de sair', recommended: false },
    ],
  },
  instagram: {
    defaultPerWeek: 3,
    weekdays: [
      { dow: 1, label: 'Seg', reason: 'Retomada da semana', recommended: false },
      { dow: 2, label: 'Ter', reason: 'Dia útil comum', recommended: false },
      { dow: 3, label: 'Qua', reason: 'Meio de semana costuma render bem', recommended: true },
      { dow: 4, label: 'Qui', reason: 'Bom engajamento antes do fim de semana', recommended: true },
      { dow: 5, label: 'Sex', reason: 'Sexta engaja bem com conteúdo mais leve', recommended: true },
      { dow: 6, label: 'Sáb', reason: 'Fim de semana o público tem mais tempo', recommended: false },
      { dow: 0, label: 'Dom', reason: 'Domingo à noite costuma pegar bem', recommended: false },
    ],
    times: [
      { time: '12:00', label: '12h', reason: 'Almoço, rolagem casual', recommended: true },
      { time: '18:30', label: '18h30', reason: 'Fim de tarde, pico de uso pessoal', recommended: true },
      { time: '20:00', label: '20h', reason: 'Noite, tempo livre', recommended: false },
    ],
  },
};

// Guia genérico pra plataformas sem curadoria específica (usa a cadência padrão).
export function cadenceDays(prefs: MergedPrefs, platform: Platform): number[] {
  const cad = cadenceFor(prefs,platform);
  return cad.weekdays ?? (cad.per_week >= 7 || !prefs.skip_weekends ? [0,1,2,3,4,5,6] : [1,2,3,4,5]);
}

export function guideFor(prefs: MergedPrefs, platform: Platform): PlatformGuide {
  const g = PLATFORM_GUIDE[platform], cad = cadenceFor(prefs,platform), days=cadenceDays(prefs,platform);
  const weekdays = g?.weekdays ?? [1,2,3,4,5,6,0].map(dow=>({dow,label:['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'][dow],reason:'Dia escolhido pelo produtor',recommended:false}));
  const times = [...new Set([...cad.times,...(g?.times.map(t=>t.time)??[])])];
  return {
    defaultPerWeek: cad.per_week,
    weekdays: weekdays.map(d=>({...d,recommended:days.includes(d.dow)})),
    times: times.map(time=>({time,label:time,reason:g?.times.find(t=>t.time===time)?.reason??'Horário do seu padrão',recommended:cad.times.includes(time)})),
  };
}

export interface GuidedPlatformCfg { per_week: number; weekdays: number[]; times: string[] }
