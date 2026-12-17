// Pré-seleção determinística: a IA continua decidindo a pauta no contexto da campanha.
// Não confundir coincidência lexical com aderência semântica comprovada.
const stop = new Set('para como mais menos muito muita sobre entre pela pelas pelo pelos essa esse isso esta este esses essas uma umas uns das dos nos nas com que por sem ser são seu sua seus suas aos não tem ter dos vez quando onde qual quais também deve pode ações ação campanha conteúdo conteúdos posts objetivo ciclo semana formato instagram linkedin proposta estratégia público editoria'.split(' '));
export function editorialTerms(text: string): string[] {
  return [...new Set(text.normalize('NFD').toLowerCase().replace(/\p{M}/gu,'').split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !stop.has(w)).map(w => w.replace(/s$/,'')))];
}
export interface EditorialCandidate {
  id: string;
  title: string;
  text: string;
  material?: readonly string[];
  used?: number;
}
export interface EditorialSignal { text: string; weight: number }

// IDF reduz o peso das palavras comuns no acervo. O melhor recorte conta tanto
// quanto a base; centenas de recortes não tornam um mãe automaticamente superior.
export function rankEditorialCandidates<T extends EditorialCandidate>(
  candidates: readonly T[], signals: readonly EditorialSignal[], limit: number, explore = 0,
): Array<{ candidate: T; relevance: number; exploration: boolean }> {
  const corpus = candidates.map(c => {
    const parts = [new Set(editorialTerms(c.title+' '+c.text)), ...(c.material ?? []).map(m=>new Set(editorialTerms(m)))];
    return { candidate: c, parts };
  });
  const weights = new Map<string, number>();
  for (const signal of signals) for (const term of editorialTerms(signal.text)) {
    weights.set(term, Math.max(weights.get(term) ?? 0, signal.weight));
  }
  for (const [term,weight] of weights) {
    const df = corpus.filter(c=>c.parts.some(p=>p.has(term))).length;
    weights.set(term,weight*Math.log(1+(corpus.length+1)/(df+1)));
  }
  const denominator = [...weights.values()].reduce((a,b)=>a+b,0)||1;
  const match = (words: Set<string>) => [...weights.entries()].reduce((sum,[term,w])=>sum+(words.has(term)?w:0),0)/denominator;
  const ranked = corpus.map(({candidate,parts})=>{
    const [base,...recortes] = parts.map(match);
    return {candidate,relevance:Math.max(base, ...recortes, 0) * .7 + base * .3,exploration:false};
  }).sort((a,b)=>b.relevance-a.relevance||(a.candidate.used??0)-(b.candidate.used??0)||a.candidate.id.localeCompare(b.candidate.id));
  const size=Math.max(0,Math.min(limit,ranked.length));
  if (ranked.length<=size || explore<=0) return ranked.slice(0,size);
  // A exploração é explícita, limitada e nunca retira o primeiro mais aderente.
  const exploration=Math.min(Math.max(0,Math.floor(explore)),Math.max(0,size-1));
  const selected=ranked.slice(0,size-exploration);
  const remaining=ranked.slice(size-exploration).sort((a,b)=>(a.candidate.used??0)-(b.candidate.used??0)||b.relevance-a.relevance||a.candidate.id.localeCompare(b.candidate.id));
  return [...selected,...remaining.slice(0,exploration).map(r=>({...r,exploration:true}))];
}
