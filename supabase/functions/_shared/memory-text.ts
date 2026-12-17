// Funções puras da memória anti-repetição (testáveis fora do Deno).

const clean = (s: string) => s.replace(/#[\p{L}\d_]+/gu, '').replace(/\s+/g, ' ').trim();
const PLACEHOLDER = /^(post importado|post do instagram|post do linkedin)$/i;

// Texto que representa o que o post DISSE: frase + começo da legenda.
export function memoryText(p: { title?: string | null; caption?: string | null; carousel_text?: { quote?: string } | null }): string | null {
  const quote = clean(String(p.carousel_text?.quote ?? p.title ?? ''));
  const caption = clean(String(p.caption ?? ''));
  const parts = [PLACEHOLDER.test(quote) ? '' : quote, caption.startsWith(quote) ? caption.slice(quote.length) : caption].map((x) => x.trim()).filter(Boolean);
  const text = parts.join(' — ').slice(0, 900).trim();
  return text.length >= 20 ? text : null;
}

export function hashText(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + s.length.toString(36);
}


// Estruturas que viraram tique nas frases recentes (≥ 3 ocorrências).
const STRUCTURES: Array<{ re: RegExp; label: string }> = [
  { re: /n[aã]o [eé] [^.?!]{2,60}[.?!]\s*[ÉéE] /i, label: '"X não é Y. É Z." (negação seguida de redefinição)' },
  { re: /(^|\s)[eé] um dado/i, label: '"…é um dado"' },
  { re: /erro de percurso/i, label: '"erro de percurso"' },
  { re: /^se (a sua|o seu|você|sua|seu)\b/i, label: 'abertura condicional "Se você/sua equipe…"' },
  { re: /^existe um (tipo|momento|acordo)/i, label: 'abertura "Existe um tipo de…"' },
  { re: /^por que (insistimos|tratamos|tentamos)/i, label: 'pergunta "Por que insistimos/tratamos/tentamos…"' },
  { re: /planilha paralela|relat[oó]rio oficial/i, label: 'imagem "planilha paralela × relatório oficial"' },
  { re: /senso de dono/i, label: 'tema "senso de dono"' },
  { re: /cansa[cç]o/i, label: 'tema "cansaço"' },
  { re: /sil[eê]ncio/i, label: 'tema "silêncio"' },
];
export function repeatedStructures(texts: string[], min = 3): string[] {
  return STRUCTURES.map((s) => ({ label: s.label, n: texts.filter((t) => s.re.test(t.split(' — ')[0])).length }))
    .filter((x) => x.n >= min).sort((a, b) => b.n - a.n).map((x) => `${x.label} — ${x.n}× nas últimas frases`);
}


// Texto disponível para conferir contribuições (não altera hashes do índice antigo).
// Captura frase, corpo, roteiro e legenda; não inventa transcrição de mídia importada.
export interface ContributionPost {title?:string|null;caption?:string|null;carousel_text?:{quote?:string}|null}
export interface ContributionUnit {title?:string|null;body?:string|null;narration?:string|null;subtitles?:string|null}
export function contributionText(post:ContributionPost,units:readonly ContributionUnit[]=[]):string{
  const parts:string[]=[];
  const add=(value?:string|null)=>{
    const s=clean(String(value??''));
    if(!s||PLACEHOLDER.test(s)||parts.some(p=>p===s))return;
    parts.push(s);
  };
  add(post.carousel_text?.quote??post.title);
  for(const unit of units){add(unit.title);add(unit.body);add(unit.narration);add(unit.subtitles);}
  add(post.caption);
  return parts.join('\n\n');
}
// Limite de prompt sem cortar sempre a conclusão ou as unidades finais.
export function balancedContribution(text:string,max:number):string{
  if(text.length<=max)return text;
  if(max<50)return text.slice(0,max);
  const separator='\n[…]\n';
  const usable=max-separator.length*2;
  const head=Math.floor(usable*.4),middle=Math.floor(usable*.25),end=usable-head-middle;
  const mid=Math.floor((text.length-middle)/2);
  return text.slice(0,head)+separator+text.slice(mid,mid+middle)+separator+text.slice(-end);
}
export interface HistoryAttribution {profile_id?:string|null;campaign_id?:string|null;context_snapshot_id?:string|null}
export function belongsToHistoryBrand(post:HistoryAttribution,brandId:string,profiles:ReadonlyMap<string,string>,campaigns:ReadonlyMap<string,string>,snapshots:ReadonlyMap<string,string>,soleBrand:string|null):boolean{
  const explicit=[
    post.profile_id?profiles.get(post.profile_id):undefined,
    post.context_snapshot_id?snapshots.get(post.context_snapshot_id):undefined,
    post.campaign_id?campaigns.get(post.campaign_id):undefined,
  ].filter((v):v is string=>!!v);
  if(explicit.length)return explicit.every(v=>v===brandId);
  // Perfil/snapshot existente, mas sem identificação verificável, não é evidência do legado.
  if(post.profile_id||post.context_snapshot_id)return false;
  return soleBrand===brandId;
}
