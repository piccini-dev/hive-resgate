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
