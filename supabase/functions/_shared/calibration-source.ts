// Calibração ligada ao motor editorial da produção: a mesma seleção de conteúdo-mãe e recorte
// e as mesmas ACJs habilitadas. A amostra não reserva nem consome o estoque.
import { fetchRest } from './gemini.ts';
import { motherStock } from './cycle-production.ts';
import { leastUsed, pickCalibrationSource, type CalibrationUse } from './editorial-intelligence.ts';
import { ACJ_IDS, recorteAcjBlock } from './acj.ts';
import { materialBrief, sourceBrief } from './production-novelty.ts';
import { contextBlock, type ResolvedContext } from './context.ts';
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

export interface CalibrationSource extends CalibrationUse { content_title?: string; discovery_title?: string; relevance?: number; exploration?: boolean }
export interface CalibrationPlan {
  refine: boolean;
  // Tudo o que este perfil já testou, em qualquer configuração ou voz: mudar o perfil não apaga o que já foi explorado.
  prior: Array<{ text: string; at: string | null }>;
  source: CalibrationSource | null;
  focus: string;   // o assunto da busca na Biblioteca; instruções e feedbacks nunca entram aqui
  brief: string;
  acjBlock: string;
}

export async function calibrationPlan(
  userId: string, cal: { session_id: string; profile_ref: string; theme?: string; refine_of?: string }, rctx: ResolvedContext, legacyRefine = false,
): Promise<CalibrationPlan> {
  const [s] = await fetchRest<Row[]>(`/setup_sessions?id=eq.${cal.session_id}&user_id=eq.${userId}&select=brand_id,calibrations`);
  const all: Row[] = (Array.isArray(s?.calibrations) ? s.calibrations : []).filter((c: Row) => c?.profile_ref === cal.profile_ref && c.sample);
  const prior = all.map((c) => ({ text: [c.sample.quote, String(c.sample.caption ?? '').slice(0, 500)].filter(Boolean).join(' — '), at: c.at ?? null }));
  const refined = cal.refine_of ? all.find((c) => c.id === cal.refine_of) : null;
  // Refinar mantém a situação: mesma fonte e mesmo movimento da amostra original.
  if (refined || legacyRefine) {
    const source: CalibrationSource | null = refined?.source ?? null;
    return { refine: true, prior, source, brief: '', acjBlock: recorteAcjBlock({ acj_primary: source?.acj }),
      focus: [refined?.theme, source?.discovery_title].filter(Boolean).join('. ') || String(refined?.sample?.quote ?? '') };
  }
  const theme = (cal.theme ?? '').trim().slice(0, 300);
  const used: CalibrationUse[] = all.map((c) => c.source).filter(Boolean);
  const editorial = rctx.calibration?.editorial as Row | undefined;
  const signals = [
    { text: theme, weight: 5 },
    { text: [editorial?.name, editorial?.description].filter(Boolean).join(' '), weight: 3 },
    { text: contextBlock(rctx).slice(0, 6000), weight: 1 },
  ];
  const [stock, settings] = s?.brand_id ? await Promise.all([
    motherStock(userId, '', null, s.brand_id),
    fetchRest<Row[]>(`/brand_intelligence_settings?brand_id=eq.${s.brand_id}&select=acj_enabled_ids`).then((r) => r[0]).catch(() => undefined),
  ]) : [null, undefined];
  const pick = pickCalibrationSource((stock?.mothers ?? []).map((c) => {
    const body = stock!.latest.get(c.id)?.body ?? {};
    return { id: String(c.id), title: String(c.title ?? ''), body, text: [body.frase, body.texto, c.editorial_slug, c.strategic_function].filter(Boolean).join(' '),
      recortes: (stock!.material.get(c.id) ?? []).map((d) => ({ id: String(d.id), title: String(d.title ?? ''), text: [d.summary, d.excerpt].filter(Boolean).join(' '), row: d })) };
  }), signals, used, !!theme);
  // Mesma política da pauta: nunca uma arquitetura desativada na marca.
  const enabled = ACJ_IDS.filter((id) => !settings || (Array.isArray(settings.acj_enabled_ids) && settings.acj_enabled_ids.includes(id)));
  const acj = leastUsed(enabled, used.map((u) => u.acj));
  const source: CalibrationSource | null = pick
    ? { content_id: pick.mother.id, content_title: pick.mother.title, discovery_id: pick.recorte.id, discovery_title: pick.recorte.title, acj, relevance: Number(pick.relevance.toFixed(3)), exploration: pick.exploration }
    : acj ? { acj } : null;
  return {
    refine: false, prior, source, acjBlock: recorteAcjBlock({ acj_primary: acj }),
    focus: pick ? [theme, pick.recorte.title, pick.recorte.row.summary].filter(Boolean).join('. ') : theme,
    brief: pick ? 'FONTE DESTA AMOSTRA, escolhida pela seleção editorial da Hive (desenvolva este recorte; não troque de assunto):\n'
      + sourceBrief({ title: pick.mother.title, frase: pick.mother.body.frase, texto: String(pick.mother.body.texto ?? '').slice(0, 2500) }, materialBrief([pick.recorte.row]), false) : '',
  };
}
