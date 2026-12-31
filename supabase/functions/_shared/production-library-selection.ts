import { editorialTerms, type EditorialSignal } from './editorial-intelligence.ts';

// Seleção de matéria-prima independente; sem I/O nem dependência de conteúdos-mãe.
export type LibrarySource = {id:string;document_id:string;document_title:string;category:string|null;excerpt:string;
  discovery_id:string|null;headline:string|null;summary:string|null;similarity:number};
export type LibraryChunk = {id:string;document_id:string;chunk_index:number;content:string};
export const LIBRARY_CANDIDATE_LIMIT=24;
export const LIBRARY_CONTEXT_RADIUS=5;

export function editorialSource(s:LibrarySource) {
  return !['brand-voice','exemplos-posts'].includes(s.category??'') && !!s.excerpt?.trim();
}

// Intercale rankings independentes. Um documento dominante não exclui outras
// perspectivas; relaxe o teto só quando não houver variedade suficiente.
export function mergeLibraryRankings(rankings:readonly LibrarySource[][],limit=LIBRARY_CANDIDATE_LIMIT) {
  const out:LibrarySource[]=[], ids=new Set<string>(), discoveries=new Set<string>(), docs=new Map<string,number>();
  const max=Math.max(0,...rankings.map(r=>r.length));
  for(const cap of [2,4,Infinity]){
    for(let i=0;i<max;i++) for(const ranking of rankings){
      const s=ranking[i];
      if(!s || !editorialSource(s) || ids.has(s.id) || (s.discovery_id && discoveries.has(s.discovery_id)) || (docs.get(s.document_id)??0)>=cap)continue;
      if(out.length>=limit)return out;
      out.push(s);ids.add(s.id);if(s.discovery_id)discoveries.add(s.discovery_id);
      docs.set(s.document_id,(docs.get(s.document_id)??0)+1);
    }
  }
  return out;
}

// O trecho central não desaparece por truncamento. Vizinhos só pertencem
// ao mesmo documento e vêm na ordem original; contexto nunca é uma nova fonte.
export function contextualWindow(anchor:LibraryChunk,rows:readonly LibraryChunk[]){
  const adjacent=rows.filter(c=>c.document_id===anchor.document_id && c.id!==anchor.id &&
    Math.abs(c.chunk_index-anchor.chunk_index)<=LIBRARY_CONTEXT_RADIUS).sort((a,b)=>a.chunk_index-b.chunk_index);
  const before=adjacent.filter(c=>c.chunk_index<anchor.chunk_index).map(c=>c.content).join('\n').slice(-1200);
  const after=adjacent.filter(c=>c.chunk_index>anchor.chunk_index).map(c=>c.content).join('\n').slice(0,1200);
  return {antes:before,trecho:anchor.content.slice(0,1800),depois:after};
}


// RPC já ordenou por similaridade vetorial; a segunda ordenação é barata e
// consulta apenas os termos de cada fonte, em vez de calcular IDF de todo o
// acervo para centenas de termos de um briefing por perspectiva.
export function librarySignalWeights(signals:readonly EditorialSignal[]){
  const weights=new Map<string,number>();
  for(const s of signals)for(const t of editorialTerms(s.text))weights.set(t,Math.max(weights.get(t)??0,s.weight));
  return weights;
}
export function rankLibrarySources(rows:readonly LibrarySource[],weights:ReadonlyMap<string,number>,limit=48){
  const ranked=rows.filter(editorialSource).map(s=>{
    const terms=editorialTerms([s.headline,s.summary,s.excerpt].filter(Boolean).join(' '));
    let match=0;for(const t of terms)match+=weights.get(t)??0;
    return {s,terms,score:s.similarity+.25*match/Math.max(5,terms.length*5)};
  }).sort((a,b)=>b.score-a.score||a.s.id.localeCompare(b.s.id));
  const seen=new Set<string>(), out:LibrarySource[]=[];
  for(const {s,terms} of ranked){
    const fingerprint=terms.sort().join(' ');
    if(!fingerprint||seen.has(s.id)||seen.has(fingerprint))continue;
    seen.add(s.id);seen.add(fingerprint);out.push(s);
    if(out.length===limit)break;
  }
  return out;
}

// Um índice invertido por execução cobre TODO o histórico textual elegível.
// A busca por fonte só percorre as listas dos seus termos, sem normalizar e
// comparar todo o acervo 24 vezes. Limite os termos da consulta, não os posts.
export function indexEditorialHistory<T extends {id:string;text:string}>(posts:readonly T[]){
  const rows=posts.filter(p=>p.text.trim()), inverted=new Map<string,number[]>(), sizes:number[]=[];
  rows.forEach((p,i)=>{
    const terms=editorialTerms(p.text);sizes.push(Math.max(1,terms.length));
    for(const t of terms){
      const list=inverted.get(t);if(list)list.push(i);else inverted.set(t,[i]);
    }
  });
  return (query:string,relevant:number,recent=0):T[]=>{
    const terms=editorialTerms(query).flatMap(t=>{
      const postings=inverted.get(t);return postings?[{postings,idf:Math.log(1+rows.length/postings.length)}]:[];
    }).sort((a,b)=>b.idf-a.idf).slice(0,120);
    const scores=new Map<number,number>();
    for(const {postings,idf} of terms)for(const i of postings)scores.set(i,(scores.get(i)??0)+idf*idf/Math.sqrt(sizes[i]));
    const selected=[...scores].sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,relevant).map(([i])=>rows[i]);
    const map=new Map([...selected,...rows.slice(0,recent)].map(p=>[p.id,p]));
    return [...map.values()];
  };
}
