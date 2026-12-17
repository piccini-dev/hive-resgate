import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { CanvasStudio } from '@/components/editor/canvas-studio/CanvasStudio';
import { PagePartPanel } from './PagePartPanel';
import { pageElements } from '@/lib/sequence/pageRevision';
import type { EditorSnapshot } from '@/lib/editorSnapshot';
import { editablePage } from '@/lib/sequence/editing';
import { applyUnitCandidate, discardUnitCandidate, proposeCoverImage, proposePageVisual, proposePagePart, proposePagePartWithHive, proposeWholePage, proposeDiagramOrganization, proposeText, renderPending, reviseProposal, savePageCanvas, textOptions, type TextOption, type UnitCandidate } from '@/lib/sequence/service';
import { VisualTemplateGallery } from '@/components/pieces/VisualTemplateGallery';
import { imageKind } from '@/lib/campaign/produce';
import { loadHiveDesign } from '@/lib/hive/loadDesign';
import { composeSequencePage } from '@/lib/hive/composeSequence';
import { directionOf } from '@/lib/sequence/service';
import { renderFabricToDataUrl } from '@/lib/templates/renderPost';
import type { PostUnit, UserPost } from '@/types';

export type PageEditMode = 'canvas'|'text'|'visual'|'part'|'image'|'all';
export function SequencePageEditor({piece,units,unit,initialMode,onClose,onSaved}:{piece:UserPost;units:PostUnit[];unit:PostUnit;initialMode:PageEditMode;onClose:()=>void;onSaved:(p:UserPost)=>Promise<void>}) {
  const [mode,setMode]=useState(initialMode),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
  const [title,setTitle]=useState(unit.title??''),[body,setBody]=useState(unit.body??''),[instruction,setInstruction]=useState('');
  const [candidate,setCandidate]=useState<UnitCandidate|null>(null);
  const [note,setNote]=useState('');
  const [draft,setDraft]=useState<EditorSnapshot|null>(null),[beforePreview,setBeforePreview]=useState<string|null>(null);
  const [manualText,setManualText]=useState(false);
  // Opções de texto da Hive (até 3) e a opção de onde o produtor quer partir no próximo pedido.
  const [options,setOptions]=useState<{asked:string;list:TextOption[]}|null>(null),[base,setBase]=useState<TextOption|null>(null);
  const askRef=useRef<HTMLTextAreaElement>(null);
  const [pickedChoice,setPickedChoice]=useState<string|null>(null);
  const [imageHint,setImageHint]=useState(false);
  const noImage=imageKind(unit.assets?.variant as string|undefined)==='none';
  const [canvasReady,setCanvasReady]=useState(false);
  const capture=useRef<(()=>EditorSnapshot|null)|null>(null);
  const initial=useMemo(()=>editablePage(unit.fabric_json),[unit.fabric_json]);
  const partSnapshot=useMemo(()=>draft??{fabricJson:(unit.fabric_json??initial) as object,dataUrl:unit.rendered_url??''},[draft,initial,unit.rendered_url]);
  const hasDiagram=pageElements(partSnapshot.fabricJson,unit.assets?.variant as string|undefined).some(e=>e.diagram);
  const hasLayerShapes=((partSnapshot.fabricJson as {objects?:Array<{type?:string}>}).objects??[]).some(o=>o.type?.toLowerCase()==='circle');
  const [choices,setChoices]=useState<Array<{id:string;name:string;url:string;theme?:'claro'|'escuro'}>>([]);
  const [loadingChoices,setLoadingChoices]=useState(false);
  const [choiceError,setChoiceError]=useState(false);
  const [retryChoices,setRetryChoices]=useState(0);
  const canvas=piece.format==='story'?{w:1080,h:1920}:{w:1080,h:1350};
  useEffect(()=>{
    if(mode!=='visual'||unit.layout==='cover')return;
    let alive=true;setLoadingChoices(true);setChoiceError(false);
    void (async()=>{
      const d=await loadHiveDesign(),out:typeof choices=[];
      for(const theme of ['claro','escuro'] as const){
        const slide=composeSequencePage({layout:unit.layout,title:unit.title??'',body:unit.body??'',position:unit.position,total:units.length,direction:{...directionOf(piece),theme},colors:d.colors,spiralUrl:d.spiralUrl,canvas});
        const url=await renderFabricToDataUrl(slide,{width:canvas.w,height:canvas.h,multiplier:.2,format:'jpeg'});
        if(url)out.push({id:theme,name:theme==='claro'?'Leitura em fundo claro':'Leitura em fundo escuro',url,theme});
      }
      if(alive)setChoices(out);
    })().catch(()=>{if(alive)setChoiceError(true);}).finally(()=>{if(alive)setLoadingChoices(false);});
    return()=>{alive=false;};
  // A prévia é local e não chama IA nem modifica o post.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[mode,retryChoices]);
  async function run(fn:()=>Promise<void>){setBusy(true);setError(null);try{await fn();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  function changeMode(next:PageEditMode){
    if(mode==='canvas'){
      const snapshot=capture.current?.();
      if(unit.fabric_json&&!snapshot){setError('Aguarde a arte carregar antes de revisar.');return;}
      if(snapshot)setDraft(snapshot);
    }
    setBeforePreview(null);setError(null);setInstruction('');setMode(next);
  }
  async function close(){if(busy)return;if(candidate)await discardUnitCandidate(candidate).catch(()=>{});onClose();}
  async function applyCandidate(c:UnitCandidate){
    const p=await applyUnitCandidate(c);setCandidate(null);
    // Texto canônico muda primeiro pela transação; só a página alterada fica stale.
    if(c.action==='adjust_text'){
      const rendered=await renderPending(p,[],undefined,{draftPreview:true});
      if(rendered.failed){await onSaved(p);throw new Error('O texto foi salvo. Uma imagem ainda precisa de ajuste; as demais páginas estão preservadas.');}
    }
    await onSaved(p);onClose();
  }
  async function apply(){if(candidate)await run(()=>applyCandidate(candidate));}
  // Escolher uma das opções já é a conferência: grava a proposta e aplica. Se a aplicação falhar,
  // a proposta fica na tela de comparação para tentar de novo ou descartar.
  async function pickOption(o:TextOption){await run(async()=>{
    const c=await proposeText(piece,units,{scope:'units',unitIds:[unit.id],instruction:options?.asked||undefined,manual:o});
    setCandidate(c);await applyCandidate(c);
  });}
  const art=mode==='canvas'&&!candidate;
  const back=<Button variant="ghost" size={art?'sm':undefined} className={art?'ml-auto':undefined} disabled={busy} onClick={()=>void close()}>Voltar à revisão</Button>;
  const proposed=candidate?.proposal?.units?.find(u=>u.id===unit.id);
  return <Dialog open onOpenChange={open=>{if(!open)void close();}}>
    <DialogContent className={`data-[state=open]:animate-none data-[state=closed]:animate-none flex flex-col overflow-y-auto ${art?'h-[100dvh] max-h-[100dvh] w-screen max-w-none gap-2 p-3 sm:rounded-none':`max-h-[94vh] w-[96vw] p-4 ${mode==='visual'&&!candidate?'max-w-6xl':'max-w-4xl'}`}`} onEscapeKeyDown={e=>{if(busy||(e.target instanceof HTMLElement&&e.target.matches('textarea[data-fabric="textarea"]')))e.preventDefault();}} onPointerDownOutside={e=>e.preventDefault()}>
      <DialogTitle>Página {unit.position} · ajustar conteúdo</DialogTitle>
      {/* Na arte, cada linha de texto a menos é espaço para o desenho (abria pequeno demais). */}
      <DialogDescription className={art?'sr-only':undefined}>Você altera esta página. As demais páginas e a legenda permanecem preservadas.</DialogDescription>
      <div className="flex flex-wrap items-center gap-2">
        {([['text','Ajustar texto principal'],['image','Trocar imagem'],['part','Revisar diagrama e textos'],['all','Revisar tudo']] as const).map(([k,l])=><Button key={k} size="sm" variant={mode===k?'accent':'outline'} disabled={busy||!!candidate||(k==='part'&&(!unit.fabric_json||!hasDiagram))||(k==='image'&&unit.layout!=='cover')} onClick={()=>{const toGallery=k==='image'&&noImage;setImageHint(toGallery);changeMode(toGallery?'visual':k);}}>{l}</Button>)}
        <Button size="sm" className="md:ml-auto" variant={mode==='visual'?'accent':'ghost'} disabled={busy||!!candidate} onClick={()=>changeMode('visual')}>Trocar formato</Button><Button size="sm" variant="ghost" disabled={busy||!!candidate} onClick={()=>changeMode('canvas')}>Editar na arte</Button>
      </div>
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      {/* No topo e fixo: no fim da tela ninguém via que a Hive estava trabalhando. */}
      {busy&&<p role="status" className="sticky top-0 z-10 flex items-center gap-2 rounded-lg border border-accent/40 bg-card p-2 text-sm font-medium shadow-sm"><Loader2 className="h-4 w-4 shrink-0 animate-spin"/>Salvando ou preparando a proposta. Aguarde…</p>}
      <div className={!candidate&&mode!=='canvas'&&mode!=='visual'?'grid items-start gap-4 md:grid-cols-[180px_1fr]':mode==='canvas'&&!candidate?'flex min-h-0 flex-1 flex-col':''}>
      {!candidate&&mode!=='canvas'&&mode!=='visual'&&<div>{unit.rendered_url&&<img src={unit.rendered_url} alt="Página em revisão" className="mx-auto max-h-64 rounded border object-contain"/>}</div>}<div className={`min-w-0 space-y-3 ${mode==='canvas'&&!candidate?'flex min-h-0 flex-1 flex-col':''}`}>
      {candidate?<section className="space-y-4" data-testid="page-edit-candidate">
        <h3 className="font-semibold">Confira a proposta antes de aplicar</h3>
        <div className="grid gap-4 md:grid-cols-2">
          <div><p className="mb-2 text-sm">Atual</p>{(beforePreview||unit.rendered_url)&&<img src={beforePreview??unit.rendered_url!} className="max-h-96 rounded border" alt="Página atual"/>}<p>{unit.title}</p><p className="whitespace-pre-wrap text-sm">{unit.body}</p></div>
          <div><p className="mb-2 text-sm">Proposta</p>{proposed?.rendered_url&&<img src={proposed.rendered_url} className="max-h-96 rounded border" alt="Visual proposto"/>}<p className="font-semibold">{proposed?.title??unit.title}</p><p className="whitespace-pre-wrap text-sm">{proposed?.body??unit.body}</p></div>
        </div>
        {candidate.impact&&<p className="text-sm text-muted-foreground">{candidate.impact}</p>}
        <div className="flex gap-2"><Button variant="accent" disabled={busy} onClick={()=>void apply()}>{busy?<Loader2 className="h-4 w-4 animate-spin"/>:null}Aplicar nesta página</Button><Button variant="outline" disabled={busy} onClick={()=>void run(async()=>{await discardUnitCandidate(candidate);setCandidate(null);setNote('');})}>Descartar proposta</Button></div>
        {proposed&&<div className="space-y-2 border-t pt-3">
          <label className="block space-y-1 text-sm">Quase isso? Diga o que mudar nesta proposta<Textarea aria-label="Comentário sobre a proposta" rows={2} placeholder="Ex.: gostei do formato, mas deixe o título mais direto." value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>
          <Button variant="outline" disabled={busy||!note.trim()} onClick={()=>void run(async()=>{const next=await reviseProposal(piece,units,unit,candidate,note.trim());await discardUnitCandidate(candidate).catch(()=>{});setCandidate(next);setNote('');})}>Pedir outra proposta</Button>
        </div>}
      </section>:mode==='canvas'?<>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="accent" disabled={busy||!unit.fabric_json||!canvasReady} onClick={()=>void run(async()=>{const s=capture.current?.();if(!s)throw new Error('A arte ainda está carregando. Aguarde antes de salvar.');const p=await savePageCanvas(piece,unit,s);await onSaved(p);onClose();})}>{busy?<Loader2 className="h-4 w-4 animate-spin"/>:null}Salvar esta página</Button>
          <Button size="sm" variant="outline" disabled={busy||!canvasReady} onClick={()=>changeMode('part')}>Revisar elementos selecionados</Button>
          <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Como editar na arte</summary><p className="mt-1 max-w-prose">Clique para selecionar e arraste para mover. Dê dois cliques no texto para editar. Nas linhas, arraste as alças das pontas para mudar a ligação. Para alcançar uma camada sobreposta, use Alt + clique no mesmo ponto. Para a Hive revisar só uma parte, selecione na arte e use “Revisar elementos selecionados”.</p></details>
          {back}
        </div>
        {unit.assets?.variant==='M03-B'&&hasLayerShapes&&['camadas',undefined].includes((unit.assets.decision?.diagram as {form?:string}|undefined)?.form)&&<Button size="sm" variant="outline" disabled={busy||!canvasReady} onClick={()=>void run(async()=>{const snapshot=capture.current?.();if(!snapshot)throw new Error('Aguarde a arte carregar.');setDraft(snapshot);setBeforePreview(snapshot.dataUrl);setCandidate(await proposeDiagramOrganization(piece,unit,snapshot));})}>Organizar diagrama</Button>}
        {unit.fabric_json?<div className="min-h-[55dvh] flex-1 overflow-hidden rounded-xl border" data-testid="sequence-page-canvas" aria-busy={busy} style={{pointerEvents:busy?'none':undefined}}><CanvasStudio embedded sequenceMode snapshotRef={capture} onReadyChange={setCanvasReady} initialFabricJson={draft?.fabricJson??initial} initialPreset={piece.format==='story'?'instagram-story':'instagram-portrait'}/></div>:<p className="text-sm">Esta página ainda não tem arte editável. Ajuste o texto ou produza a imagem primeiro.</p>}
      </>:mode==='part'?null:mode==='image'||mode==='all'?<section className="space-y-3">
        <p className="text-sm text-muted-foreground">{mode==='image'?'A Hive propõe uma nova imagem com o texto e o formato atuais.':'A Hive revisa os textos desta página e seu diagrama, ou propõe uma nova foto quando o formato usa imagem.'}</p>
        <label className="block space-y-2 text-sm">O que você quer diferente?<Textarea aria-label="Pedido de revisão desta página" rows={3} disabled={busy} value={instruction} onChange={e=>setInstruction(e.target.value)}/></label>
        <Button variant="accent" disabled={busy||!instruction.trim()} onClick={()=>void run(async()=>setCandidate(mode==='image'?await proposeCoverImage(piece,units,instruction):await proposeWholePage(piece,units,unit,partSnapshot,instruction)))}>Conferir sugestão da Hive</Button>
      </section>:mode==='text'?<div className="space-y-3" data-testid="sequence-page-text">
        <p className="text-sm text-muted-foreground">Estes campos são o texto principal da página. Para revisar rótulos e explicações dentro da imagem, use “Revisar diagrama e textos”.</p>
        <details open={manualText} onToggle={e=>setManualText(e.currentTarget.open)} className="rounded-lg border p-3"><summary className="cursor-pointer text-sm">Editar manualmente</summary><div className="mt-3 space-y-3">
        <label className="block space-y-1 text-sm">Título<Input aria-label="Título desta página" value={title} disabled={busy} onChange={e=>setTitle(e.target.value)}/></label>
        <label className="block space-y-1 text-sm">Texto<Textarea aria-label="Texto desta página" rows={5} value={body} disabled={busy} onChange={e=>setBody(e.target.value)}/></label>
        <Button disabled={busy||!(title.trim()||body.trim())||(title===(unit.title??'')&&body===(unit.body??''))} onClick={()=>void run(async()=>setCandidate(await proposeText(piece,units,{scope:'units',unitIds:[unit.id],manual:{title,body}})))}>Conferir alteração</Button></div></details>
        <div className="space-y-2 border-t pt-3">
          {base&&<p className="flex flex-wrap items-center gap-2 rounded-lg border border-accent/30 bg-accent/5 p-2 text-sm" data-testid="text-base"><span>Partindo de: <span className="font-medium">{base.title||base.body}</span></span><Button size="sm" variant="ghost" disabled={busy} onClick={()=>setBase(null)}>Voltar ao texto atual</Button></p>}
          <label className="block text-sm">{base?'O que mudar nesta opção?':'O que você quer melhorar?'}<Textarea ref={askRef} aria-label="Pedido de ajuste desta página" placeholder="Ex.: torne este argumento mais claro, mantendo o sentido." value={instruction} onChange={e=>setInstruction(e.target.value)} disabled={busy}/></label>
          <div className="flex flex-wrap items-center gap-2"><Button variant="outline" disabled={busy||!instruction.trim()} onClick={()=>void run(async()=>setOptions({asked:instruction.trim(),list:await textOptions(piece,unit,instruction.trim(),base)}))}><Sparkles className="h-4 w-4"/>Pedir sugestão à Hive</Button><span className="text-xs text-muted-foreground">A Hive traz até 3 opções para você escolher.</span></div>
          {options&&<div className="space-y-2" data-testid="text-options">
            <p className="text-sm font-medium">{options.list.length>1?'Escolha uma das opções':'Proposta da Hive'}</p>
            {options.list.map((o,i)=><article key={i} className="space-y-2 rounded-lg border p-3" data-testid="text-option">
              <p className="font-semibold">{o.title}</p>{o.body&&<p className="whitespace-pre-wrap text-sm">{o.body}</p>}
              <div className="flex flex-wrap gap-2"><Button size="sm" variant="accent" disabled={busy} onClick={()=>void pickOption(o)}>Usar esta</Button><Button size="sm" variant="ghost" disabled={busy} onClick={()=>{setBase(o);setInstruction('');askRef.current?.focus();}}>Pedir outras a partir desta</Button></div>
            </article>)}
          </div>}
        </div>
      </div>:<section className="space-y-3" data-testid="sequence-page-visual">
        {imageHint&&<p role="status" className="rounded-lg border border-accent/30 bg-accent/5 p-3 text-sm" data-testid="image-hint">O modelo atual não usa imagem. Escolha abaixo um modelo com foto ou com fundo: a Hive mostra a proposta antes de aplicar.</p>}
        <p className="text-sm">Refaça o texto e a composição desta página. Escolha um modelo para conferir a proposta completa antes de aplicar. As demais páginas e a legenda permanecem preservadas.</p>
        {hasDiagram&&<Button variant="outline" disabled={busy} onClick={()=>changeMode('part')}>Trocar só o diagrama por texto, blocos ou etapas</Button>}
        <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Revisar também o texto principal</summary><div className="mt-3 space-y-3">
          <label className="block space-y-1 text-sm">Título<Input aria-label="Título da página refeita" value={title} disabled={busy} onChange={e=>setTitle(e.target.value)}/></label>
          <label className="block space-y-1 text-sm">Texto<Textarea aria-label="Texto da página refeita" rows={4} value={body} disabled={busy} onChange={e=>setBody(e.target.value)}/></label>
        </div></details>
        <p className="text-xs text-muted-foreground">As miniaturas mostram os modelos com o texto atual. A comparação final incluirá o texto que você revisou.</p>
        {unit.layout==='cover'?<VisualTemplateGallery text={[title,body].filter(Boolean).join(' — ')} decision={{...unit.assets?.decision as Record<string,unknown>,...unit.assets}} canvas={canvas} disabled={busy} onSelect={id=>void run(async()=>setCandidate(await proposePageVisual(piece,units,unit,{variant:id,text:{title,body}})))}/>:<>
        {loadingChoices&&<p className="flex gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin"/>Preparando opções visuais…</p>}
        {!loadingChoices&&(choiceError||!choices.length)&&<div><p className="text-sm">Não foi possível preparar opções adequadas para este texto. Você pode editar a arte diretamente ou tentar novamente.</p><Button variant="outline" onClick={()=>setRetryChoices(n=>n+1)}>Tentar carregar opções</Button></div>}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{choices.map(c=><button key={c.id} disabled={busy||!(title.trim()||body.trim())} className={`space-y-2 rounded-xl border p-2 text-left hover:border-accent ${busy&&pickedChoice===c.id?'border-accent ring-2 ring-accent':'disabled:opacity-50'}`} onClick={()=>{setPickedChoice(c.id);void run(async()=>setCandidate(await proposePageVisual(piece,units,unit,{...(c.theme?{theme:c.theme}:{variant:c.id}),text:{title,body}})));}}><img src={c.url} alt={c.name} className="w-full rounded"/><p className="text-sm font-medium">{c.name}</p>{c.id===unit.assets?.variant&&<p className="text-xs text-muted-foreground">Modelo atual</p>}</button>)}</div>
        </>}
        {unit.layout==='cover'&&unit.assets?.image_ref&&<Button variant="outline" disabled={busy} onClick={()=>void run(async()=>setCandidate(await proposeCoverImage(piece,units)))}>Propor outra imagem, mantendo o texto</Button>}
      </section>}
      {mode==='part'&&<div hidden={!!candidate}><PagePartPanel snapshot={partSnapshot} variant={unit.assets?.variant as string|undefined} height={canvas.h} busy={busy||!!candidate} onCanvas={()=>changeMode('canvas')} onAskHive={(req,note)=>void run(async()=>{setBeforePreview(partSnapshot.dataUrl||unit.rendered_url);setCandidate(await proposePagePartWithHive(piece,unit,partSnapshot,req,note));})} onPropose={req=>void run(async()=>{setBeforePreview(partSnapshot.dataUrl||unit.rendered_url);setCandidate(await proposePagePart(piece,unit,partSnapshot,req));})}/></div>}
      </div></div>
      {!art&&back}
    </DialogContent>
  </Dialog>;
}
