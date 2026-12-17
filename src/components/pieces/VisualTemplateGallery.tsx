import { useEffect, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { visualChoices, type VisualChoice } from '@/lib/hive/templatePreview';

// O que cada modelo entrega, em uma linha (pedido do Marcos, 10/12: o nome sozinho não dizia o resultado).
export const ABOUT:Record<string,string>={
  'M01-A':'Só a frase, em fundo liso e com bastante espaço.',
  'M01-B':'A frase com a virada em destaque e um traço de corte.',
  'M01-C':'Cara de trecho de livro: frase, traço e assinatura.',
  'M01-D':'A frase sobre uma foto de paisagem ou ambiente.',
  'M01-E':'A frase sobre um fundo com textura.',
  'M02-A':'Foto do autor ao lado da frase.',
  'M02-B':'Foto do autor com outras pessoas, e a frase.',
  'M02-C':'Foto do autor em um lugar ou paisagem, e a frase.',
  'M02-D':'A frase em um cartão de papel, como anotação, sobre a foto.',
  'M03-A':'Infográfico que explica uma relação: influência, dependência, troca ou tensão.',
  'M03-B':'Infográfico que explica níveis, profundidade ou hierarquia.',
  'M03-C':'Infográfico que explica uma mudança, um percurso ou um ciclo.',
  'M03-D':'Infográfico que mostra as partes de um sistema e como se organizam.',
  'M05-A':'Metáfora visual de uma diferença que importa.',
  'M05-B':'Metáfora visual do que passa despercebido.',
  'M05-C':'Metáfora visual de duas forças que convivem.',
};

export function VisualTemplateGallery({text,decision,canvas={w:1080,h:1350},disabled,onSelect}:{text:string;decision:Record<string,unknown>|null;canvas?:{w:number;h:number};disabled:boolean;onSelect:(id:string)=>void}) {
  const [choices,setChoices]=useState<VisualChoice[]>([]),[loading,setLoading]=useState(true),[failed,setFailed]=useState(false),[retry,setRetry]=useState(0);
  // Modelo clicado: fica marcado enquanto a proposta é preparada (antes o aviso ficava só no fim da tela).
  const [picked,setPicked]=useState<string|null>(null);
  useEffect(()=>{if(!disabled)setPicked(null);},[disabled]);
  useEffect(()=>{let alive=true;setLoading(true);setChoices([]);setFailed(false);void visualChoices(text,decision,canvas,()=>alive,c=>{if(alive)setChoices(old=>[...old,c]);}).then(c=>{if(alive)setChoices(c);}).catch(()=>{if(alive)setFailed(true);}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};
  // O componente representa uma peça; atualiza quando o texto, modelo ou imagem mudam.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[text,decision?.variant,decision?.image_ref,canvas.w,canvas.h,retry]);
  return <div className="space-y-3" data-testid="template-gallery">
    <p className="text-xs text-muted-foreground">As miniaturas já mostram o seu texto em cada modelo. Infográficos e metáforas não têm desenho pronto: a Hive cria um para o seu texto. Clique em um modelo e compare a proposta com a atual antes de aplicar.</p>
    {loading&&<p role="status" className="flex gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin"/>Preparando formatos…</p>}
    {failed&&<Button variant="outline" onClick={()=>setRetry(n=>n+1)}>Tentar carregar formatos</Button>}
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,200px),1fr))] gap-3">{choices.map(c=>{
      const current=c.id===decision?.variant,waiting=disabled&&picked===c.id;
      return <button key={c.id} disabled={disabled||!(c.url||c.created)||current} aria-busy={waiting} onClick={()=>{setPicked(c.id);onSelect(c.id);}} className={`relative space-y-1.5 rounded-lg border bg-background p-2 text-left text-xs hover:border-accent ${waiting?'border-accent ring-2 ring-accent':'disabled:opacity-60'}`} data-testid="template-option" data-template={c.id}>
        {c.url?<img src={c.url} alt={`Formato ${c.name}`} className="w-full rounded object-contain"/>:c.created?<span className="flex w-full flex-col items-center justify-center gap-2 rounded border border-dashed bg-muted/40 p-4 sm:aspect-[4/5] text-center text-sm"><Sparkles className="h-5 w-5 text-accent" aria-hidden/>Criado a partir do seu texto</span>:<p className="p-3">{c.error}</p>}
        {waiting&&<span role="status" className="absolute inset-x-2 top-2 flex items-center gap-2 rounded bg-background/95 p-2 font-medium shadow"><Loader2 className="h-4 w-4 shrink-0 animate-spin"/>Selecionado. Preparando a proposta…</span>}
        <span className="block text-sm font-semibold">{c.name}{current?' · modelo atual':''}</span>
        {ABOUT[c.id]&&<span className="block">{ABOUT[c.id]}</span>}
        <span className="block text-muted-foreground">{c.kind==='photo'?'Com foto':c.kind==='bg'?'Com fundo':c.kind==='scene'?'Metáfora visual':c.kind==='diagram'?'Infográfico':'Sem foto'}{c.created?'':c.compatible?' · mantém a imagem':' · nova composição de imagem'}</span>
        <span className="block text-[10px] text-muted-foreground">{c.id}</span>
      </button>;
    })}</div>
  </div>;
}
