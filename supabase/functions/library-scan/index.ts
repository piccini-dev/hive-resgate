// Edge function: library-scan — varredura da Biblioteca (estoque vivo, docs/plano/CONTRATO-ESTOQUE.md §3).
//   tick            {}             → cron (service role, sem x-bee-user-id): até 3 lotes no total, documentos mais antigos primeiro
//   scan            { document_id } → próximo lote de 12 trechos daquele documento do usuário
// Toda escrita é por REST com service role e sempre filtrada pelo user_id do dono.
import { checkRateLimit, errorResponse, getUserGeminiKey, internalUserId, isServiceCall, jsonResponse, logUsage, preflight, userIdFromAuth } from '../_shared/security.ts';
import { callGeminiJson, parseJsonLoose, svcHeaders } from '../_shared/gemini.ts';
import { SCAN_BATCH, parseDiscoveries, scanPrompt } from '../_shared/discovery.ts';
import { prepareAuthorial } from '../_shared/authorial.ts';
import { prepareOpportunity, processOpportunity, TERRITORY_MAX_OUTPUT, type TerritoryInput } from '../_shared/territory.ts';

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
interface Result { processed: number; found: number; linked: number; proposed: number }
interface Doc { id: string; user_id: string; brand_id: string | null; title: string; chunk_count: number }

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const CLAIM_TTL_MS = 10 * 60_000;
const TICK_BATCHES = 3;
const DOC_COLS = 'id,user_id,brand_id,title,chunk_count';

async function rest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1${path}`, { ...init, headers: { ...svcHeaders(), ...(init.headers ?? {}) } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path.split('?')[0]} ${res.status}: ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : null) as T;
}
const RETURN_ROWS = { Prefer: 'return=representation' };
const is429 = (e: unknown) => /\b429\b/.test(String((e as Error)?.message ?? e));
// Erro de rede do fetch traz a URL do Gemini com `?key=`: nunca gravar nem devolver a chave.
const safeError = (e: unknown) => String((e as Error)?.message ?? e).replace(/key=[^&\s)]+/g, 'key=***').slice(0, 500);
// Claim ativo = lote em curso há menos de 10 min. `finished_at` preenchido com status running = lote
// terminou e o documento espera o próximo (o check só aceita running/completed/failed).
const claimActive = (r: Row) => r.status === 'running' && !r.finished_at && Date.parse(r.started_at) > Date.now() - CLAIM_TTL_MS;

async function claim(doc: Doc): Promise<Row | null> {
  const token = crypto.randomUUID();
  const base = `document_id=eq.${doc.id}&user_id=eq.${doc.user_id}`;
  const [existing] = await rest<Row[]>(`/knowledge_analysis_runs?${base}&select=*`);
  if (!existing) {
    const [row] = await rest<Row[]>(`/knowledge_analysis_runs?on_conflict=document_id,user_id`, {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify({ document_id: doc.id, user_id: doc.user_id, brand_id: doc.brand_id, status: 'running', claim: token, found: 0, next_chunk: 0 }),
    });
    return row ?? null;
  }
  if (claimActive(existing) || existing.next_chunk >= doc.chunk_count) return null;
  // O filtro no próprio PATCH fecha a corrida entre dois chamadores (só um casa a condição).
  const free = `or=(status.neq.running,finished_at.not.is.null,started_at.lt.${new Date(Date.now() - CLAIM_TTL_MS).toISOString()})`;
  const [row] = await rest<Row[]>(`/knowledge_analysis_runs?${base}&${free}`, {
    method: 'PATCH', headers: RETURN_ROWS,
    body: JSON.stringify({ status: 'running', claim: token, started_at: new Date().toISOString(), finished_at: null, error: null }),
  });
  return row ?? null;
}

async function scanBatch(doc: Doc, apiKey: string): Promise<(Result & { done: boolean }) | null> {
  const run = await claim(doc);
  if (!run) return null;
  const u = doc.user_id;
  const runPath = `/knowledge_analysis_runs?document_id=eq.${doc.id}&user_id=eq.${u}&claim=eq.${run.claim}`;
  try {
    const next = Number(run.next_chunk ?? 0);
    const chunks = await rest<Array<{ id: string; chunk_index: number; content: string }>>(
      `/knowledge_chunks?document_id=eq.${doc.id}&user_id=eq.${u}&chunk_index=gte.${next}&select=id,chunk_index,content&order=chunk_index.asc&limit=${SCAN_BATCH}`,
    );
    let found = 0, linked = 0;
    if (chunks.length) {
      const { sys, usr } = scanPrompt(doc, chunks);
      const ai = await callGeminiJson<unknown>(apiKey, sys, usr, { temperature: 0.2, maxOutputTokens: 4000 });
      await logUsage({ userId: u, provider: 'gemini', product: 'text', model: ai.model_used, tokens_input: ai.usage.input, tokens_output: ai.usage.output, metadata: { fn: 'library-scan', action: 'scan', document_id: doc.id } });
      const items = parseDiscoveries(ai.data, chunks);
      // Conflito (user_id, document_id, title) é ignorado: volta só o que entrou de fato.
      const inserted = items.length ? await rest<Row[]>(`/knowledge_discoveries?on_conflict=user_id,document_id,title&select=id,chunk_id`, {
        method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
        body: JSON.stringify(items.map((d) => ({
          user_id: u, brand_id: doc.brand_id, document_id: doc.id, title: d.title, summary: d.summary, excerpt: d.excerpt,
          kind: d.kind, tags: d.tags, chunk_id: d.chunk_id, status: 'active',
          sources: [{ document_id: doc.id, chunk_id: d.chunk_id, chunk_index: d.chunk_index, title: doc.title }],
        }))),
      }) : [];
      found = inserted.length;
      // O revisor periódico aplica a política de autonomia também a novas descobertas.
    }
    // Lote incompleto = fim do documento (chunk_count pode estar acima do que existe).
    const last = chunks.at(-1)?.chunk_index ?? next - 1;
    const nextChunk = chunks.length < SCAN_BATCH ? Math.max(doc.chunk_count, last + 1) : Math.max(next + SCAN_BATCH, last + 1);
    const done = nextChunk >= doc.chunk_count;
    await rest(runPath, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ next_chunk: nextChunk, found: Number(run.found ?? 0) + found, status: done ? 'completed' : 'running', finished_at: new Date().toISOString(), error: null }),
    });
    return { processed: chunks.length, found, linked, proposed: 0, done };
  } catch (e) {
    await rest(runPath, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', finished_at: new Date().toISOString(), error: safeError(e) }),
    }).catch((err) => console.warn('[library-scan] release', err));
    throw e;
  }
}


// Uma chamada por reserva. Sem retry/fallback pago e sem chave global.
async function synthesisTick(): Promise<number> {
  // O claim administrativo no banco é o gate autoritativo, desativado por padrão.
  // Mantém a opção de desligamento emergencial explícito por ambiente.
  if (Deno.env.get('HIVE_CONCEPTUAL_SYNTHESIS') === 'disabled') return 0;
  const claim = await rest<{run_id:string;user_id:string;input:TerritoryInput}|null>('/rpc/claim_concept_161',{method:'POST',body:'{}'});
  return processOpportunity(claim,async claim=>{
  const model = 'gemini-3.1-flash-lite';
  let inputTokens: number|null = null, outputTokens: number|null = null;
  const finish = (state:string, proposal:unknown=null) => rest<string|null>('/rpc/finish_concept_161',{
    method:'POST',body:JSON.stringify({p_run:claim.run_id,p_state:state,p_model:model,p_input:inputTokens,p_output:outputTokens,p_proposal:proposal})
  });
  try {
    const prompt=('authorial' in claim.input && claim.input.authorial===true) ? prepareAuthorial(claim.input) : prepareOpportunity(claim.input);
    const [setting]=await rest<Row[]>(`/user_settings?user_id=eq.${claim.user_id}&select=gemini_api_key`);
    const key=setting?.gemini_api_key;
    if(!prompt){ await finish('rejected',{reason:'invalid_input'});return 0; }
    if (typeof key !== 'string' || !key.trim()) { await finish('failed'); return 0; }
    const body=JSON.stringify({systemInstruction:{parts:[{text:prompt.sys}]},contents:[{role:'user',parts:[{text:prompt.usr}]}],
      generationConfig:{temperature:0.2,maxOutputTokens:TERRITORY_MAX_OUTPUT,responseMimeType:'application/json',responseSchema:prompt.schema}});
    if(new TextEncoder().encode(body).length>65000){ await finish('rejected',{reason:'request_too_large'}); return 0; }
    const response=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,{
      method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},body,signal:AbortSignal.timeout(45000)
    });
    if(!response.ok)throw Error('Síntese HTTP '+response.status);
    const json=await response.json();
    inputTokens=json.usageMetadata?.promptTokenCount??null;
    // O teto conservador usa também os tokens de raciocínio cobrados.
    const usage=json.usageMetadata;
    const billedTotal=usage?.totalTokenCount;
    outputTokens=typeof billedTotal==='number' && typeof inputTokens==='number' && billedTotal>=inputTokens ? billedTotal-inputTokens : null;
    // Sem medição completa, finish mantém a reserva conservadora do banco.
    await logUsage({userId:claim.user_id,provider:'gemini',product:'text',model,tokens_input:inputTokens??undefined,tokens_output:outputTokens??undefined,metadata:{fn:'library-scan',action:'conceptual_synthesis',run_id:claim.run_id}});
    const text=json.candidates?.[0]?.content?.parts?.filter((p:{thought?:boolean})=>!p.thought).map((p:{text?:string})=>p.text??'').join('')??'';
    if(json.candidates?.[0]?.finishReason==='MAX_TOKENS') { await finish('rejected',{reason:'max_tokens'}); return 0; }
    if(!text.trim()) { await finish('rejected',{reason:'empty_response'}); return 0; }
    let decoded: unknown;
    try { decoded=parseJsonLoose<unknown>(text); } catch { await finish('rejected',{reason:'invalid_json'}); return 0; }
    const {state,proposal,reason}=prompt.classify(decoded);
    // Salva somente o código enumerado quando rejeitado, sem texto bruto ou fontes.
    return (await finish(state,state==='rejected'?{reason}:proposal)) ? 1 : 0;
  } catch(e) {
    console.warn('[library-scan] síntese',safeError(e));
    await finish('failed').catch(()=>undefined);
    return 0;
  }
  });
}

async function tick(): Promise<Result> {
  try { await rest<number>('/rpc/refresh_knowledge_cycle', { method: 'POST', body: '{}' }); }
  catch (err) { console.warn('[library-scan] revisão', safeError(err)); }
  const total: Result = { processed: 0, found: 0, linked: 0, proposed: 0 };
  try { total.proposed = await synthesisTick(); } catch (e) { console.warn('[library-scan] reserva de síntese',safeError(e)); }
  const docs = await rest<Doc[]>(`/knowledge_documents?archived=eq.false&chunk_count=gt.0&user_id=not.is.null&brand_id=not.is.null&select=${DOC_COLS}&order=created_at.asc&limit=1000`);
  const runs = await rest<Row[]>(`/knowledge_analysis_runs?select=document_id,user_id,status,next_chunk,started_at,finished_at&limit=5000`);
  const runOf = new Map(runs.map((r) => [`${r.document_id}:${r.user_id}`, r]));
  const pending = docs.filter((d) => { const r = runOf.get(`${d.id}:${d.user_id}`); return !r || (r.next_chunk < d.chunk_count && !claimActive(r)); });
  // Só varre quem tem chave Gemini própria: o fallback global de getUserGeminiKey
  // faria a plataforma pagar a varredura de todos (inclusive o usuário de teste).
  const owners = [...new Set(pending.map((d) => d.user_id))];
  const settings = owners.length ? await rest<Row[]>(`/user_settings?user_id=in.(${owners.join(',')})&gemini_api_key=not.is.null&select=user_id,gemini_api_key`) : [];
  const keys = new Map<string, string>(settings.map((s) => [s.user_id as string, s.gemini_api_key as string]));
  let batches = 0;
  for (const doc of pending) {
    if (batches >= TICK_BATCHES) break;
    const apiKey = keys.get(doc.user_id);
    if (!apiKey) continue;
    while (batches < TICK_BATCHES) {
      let r;
      try {
        r = await scanBatch(doc, apiKey);
      } catch (e) {
        batches++;
        console.error('[library-scan] tick', doc.id, safeError(e));
        if (is429(e)) return total; // cota da chave: para tudo e espera o próximo cron
        break;
      }
      if (!r) break; // outro chamador pegou o documento
      batches++;
      total.processed += r.processed; total.found += r.found; total.linked += r.linked;
      if (r.done) break;
    }
  }
  return total;
}

Deno.serve(async (req: Request) => {
  const cors = preflight(req);
  if (cors) return cors;
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  try {
    const appUser = userIdFromAuth(req);
    const userId = appUser ?? internalUserId(req);
    const input = (await req.json().catch(() => ({}))) as { action?: string; document_id?: string };

    if (input.action === 'tick') {
      // Só o cron: service role sem usuário. Um JWT de usuário nunca chega aqui.
      if (userId || !isServiceCall(req)) return errorResponse('tick é exclusivo do cron', 403);
      return jsonResponse({ success: true, ...(await tick()) });
    }
    if (!userId) return errorResponse('Nao autenticado', 401);
    if (appUser) {
      const rl = checkRateLimit(userId, 60_000, 10);
      if (!rl.ok) return errorResponse(`Rate limit. Tente em ${Math.ceil(rl.resetIn / 1000)}s`, 429);
    }
    const apiKey = await getUserGeminiKey(userId);
    if (!apiKey) return errorResponse('Chave Gemini nao configurada', 400);

    if (input.action === 'scan') {
      if (!input.document_id || !/^[0-9a-f-]{36}$/i.test(input.document_id)) return errorResponse('document_id obrigatório', 400);
      const [doc] = await rest<Doc[]>(`/knowledge_documents?id=eq.${input.document_id}&user_id=eq.${userId}&archived=eq.false&select=${DOC_COLS}`);
      if (!doc) return errorResponse('Documento não encontrado', 404);
      if (!doc.brand_id) return errorResponse('Documento sem marca', 400);
      const r = await scanBatch(doc, apiKey);
      if (!r) return jsonResponse({ success: true, processed: 0, found: 0, linked: 0, proposed: 0 });
      return jsonResponse({ success: true, processed: r.processed, found: r.found, linked: r.linked, proposed: 0 });
    }
    return errorResponse('action inválida', 400);
  } catch (e) {
    console.error('[library-scan]', safeError(e));
    return errorResponse(is429(e) ? 'Limite da chave Gemini atingido. Tente mais tarde.' : 'Erro na varredura da Biblioteca', is429(e) ? 429 : 500, safeError(e));
  }
});

export {};
