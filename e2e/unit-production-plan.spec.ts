import { contextualWindow, mergeLibraryRankings, indexEditorialHistory, librarySignalWeights, rankLibrarySources, type LibrarySource } from '../supabase/functions/_shared/production-library-selection';
import { expect,test } from '@playwright/test';
import { canReviewProduction,destinationPieces,editorialPieces,pendingProduction,productionProblems,needsEditorialRebrief,isEmptyProductionShell,writeWithFreshMaterial,type ProductionItem } from '../src/lib/campaign/production-plan';
import { appPublicAssetUrl } from '../src/lib/hive/publicAsset';
import type { Content,FormatCapability,PiecePlan,PostUnit,UserPost } from '../src/types';
import { needsSequenceRender, sequenceReviewSnapshot, sequenceVisualTodo } from '../src/lib/sequence/visual-state';
import { NarrativeOverlapError, productionCandidateText, validateNoveltyConflicts, withNovelContribution, withoutNoveltyConflicts, usableProductionProposals, scopedPostHistoryQuery, verifiedRepeatEvidence, withMemoryNeighbors, publishedByBase, weekObjective, approachBrief, sourceBrief, sameMaterial, distinctMaterial } from '../supabase/functions/_shared/production-novelty';
import { finalizeStrategy, weeklyFocus } from '../src/lib/campaign/strategy';
const bases=[{id:'base',status:'validated'}] as Content[];
const caps=[{platform:'instagram',format:'image'},{platform:'instagram',format:'carousel'},{platform:'instagram',format:'story'},{platform:'linkedin',format:'carousel'}] as FormatCapability[];
const item=(p:Partial<ProductionItem>={}):ProductionItem=>({content_id:'base',platform:'instagram',format:'carousel',approach:'Investigar o padrão',purpose:'Dar progressão à leitura',architecture:'conceito',template_family:'M03',editorial_slug:'sistemica',discovery_ids:[],...p});
const check=(items:ProductionItem[],b=bases)=>productionProblems(items,b,caps,['M01','M02','M03'],['sistemica']);
test('espiral cadastrada com caminho antigo funciona no Github Pages e mantém URLs externas',()=>{
  expect(appPublicAssetUrl('/bee-spiral.png','/hive-resgate/')).toBe('/hive-resgate/bee-spiral.png');
  expect(appPublicAssetUrl('/hive-resgate/bee-spiral.png','/hive-resgate/')).toBe('/hive-resgate/bee-spiral.png');
  expect(appPublicAssetUrl('/bee-spiral.png','/')).toBe('/bee-spiral.png');
  expect(appPublicAssetUrl('https://cdn.example.test/simbolo.png','/hive-resgate/')).toBe('https://cdn.example.test/simbolo.png');
  expect(appPublicAssetUrl('//cdn.example.test/simbolo.png','/hive-resgate/')).toBe('//cdn.example.test/simbolo.png');
  expect(appPublicAssetUrl('data:image/png;base64,a','/hive-resgate/')).toBe('data:image/png;base64,a');
});
test('repetição comprovada pede reformulação; falha visual e limite transitório podem retomar',()=>{
  const confirmed={generation_error:'Este texto retomou um argumento já publicado nesta marca: repetição da mesma conclusão.'} as PiecePlan;
  const render={generation_error:'Falha ao renderizar a imagem da Hive: falha ao carregar: /bee-spiral.png'} as PiecePlan;
  const worker={generation_error:'{"code":"WORKER_RESOURCE_LIMIT"}'} as PiecePlan;
  expect(needsEditorialRebrief(confirmed)).toBe(true);
  expect(needsEditorialRebrief(render)).toBe(false);
  expect(needsEditorialRebrief(worker)).toBe(false);
  expect(needsEditorialRebrief({generation_error:null} as PiecePlan)).toBe(false);
});
test('roteiro produzido com imagens pendentes continua na fila visual, sem regenerar a base',()=>{
  const p={id:'post',plan_id:'plan',format:'carousel',status:'pending_approval',metadata:{production_batch_id:'batch'}} as UserPost;
  const plan={id:'plan',production_batch_id:'batch',status:'produced'} as PiecePlan;
  const unit={id:'page',post_id:'post',visual_status:'pending',rendered_url:null,text_version:1,rendered_text_version:null} as PostUnit;
  expect(sequenceVisualTodo([p],[plan],[unit],'batch').map(p=>p.id)).toEqual(['post']);
  expect(sequenceVisualTodo([p],[plan],[{...unit,visual_status:'ready',rendered_url:'https://example.test/1.jpg',rendered_text_version:1}],'batch')).toEqual([]);
  expect(sequenceVisualTodo([{...p,status:'approved'}],[plan],[unit],'batch')).toEqual([]);
  expect(sequenceVisualTodo([p],[plan],[unit],'outro')).toEqual([]);
});
test('imagem desatualizada exige render, imagem pronta da versão atual é preservada',()=>{
  const u={rendered_url:'https://example.test/1.jpg',visual_status:'ready',text_version:2,rendered_text_version:1} as PostUnit;
  expect(needsSequenceRender(u)).toBe(true);
  expect(needsSequenceRender({...u,rendered_text_version:2})).toBe(false);
});
test('snapshot da revisão compara texto, legenda, imagens e ordem sem depender do estado de aprovação',()=>{
  const p={format:'carousel',version:2,caption:'Legenda'} as UserPost;
  const pages=[{id:'b',position:2,title:'B',body:'Texto',layout:'text',text_version:1,rendered_url:'b.jpg',rendered_text_version:1},{id:'a',position:1,title:'A',body:null,layout:'cover',text_version:1,rendered_url:'a.jpg',rendered_text_version:1}] as PostUnit[];
  const s=sequenceReviewSnapshot(p,pages);
  expect(s.units.map(p=>p.id)).toEqual(['a','b']);
  expect(s.units[0].body).toBe('');
  expect(sequenceReviewSnapshot(p,pages.map(u=>({...u,review_status:'approved'})))).toEqual(s);
  expect(sequenceReviewSnapshot({...p,caption:'Nova legenda'},pages)).not.toEqual(s);
  expect(sequenceReviewSnapshot(p,pages.map(u=>({...u,rendered_url:'nova.jpg'})))).not.toEqual(s);
});
test('reserva sem produção não aparece como post pronto para revisão',()=>{
  const piece={id:'post',plan_id:'plan',status:'pending_approval'} as UserPost;
  const plan={id:'plan',production_batch_id:'batch',status:'planned'} as PiecePlan;
  expect(canReviewProduction(piece,[plan],'batch')).toBe(false);
  expect(canReviewProduction(piece,[{...plan,status:'produced'}],'batch')).toBe(true);
  expect(canReviewProduction(piece,[{...plan,status:'produced'}],'outro')).toBe(false);
  expect(canReviewProduction(piece,[])).toBe(true);
});
test('propostas preliminares usam bases/formats/editorias reais e descartam só inválidas, sem julgar repetição histórica',()=>{
  const options = {
    baseIds: ['base-1','base-2'],
    formats: [{platform:'instagram',format:'carousel'},{platform:'instagram',format:'image'},{platform:'linkedin',format:'image'}],
    families: ['M01','M03'],
    editorialSlugs: ['diagnostico','praticas'],
  };
  const card=(patch:Record<string,unknown>={})=>({
    content_id:'base-1',platform:'instagram',format:'carousel',
    approach:'Leitura das relações',purpose:'Abrir uma perspectiva',editorial_slug:'diagnostico',template_family:'M03',
    architecture:'perspectiva',...patch,
  });
  const proposal=usableProductionProposals([
    card(),
    card({approach:' Leitura das relações '}), // sem repetir a mesma proposta por estética
    card({approach:'Aplicação no cotidiano',purpose:'Exercício prático'}),
    card({content_id:'base-2',approach:'Leitura das relações'}), // mesma tese em outra base é legítima
    card({format:'image',architecture:'historia'}), // formato próprio
    card({content_id:'base-estranha'}), card({format:'reel'}), card({editorial_slug:'outra'}),
    card({template_family:'M02'}), card({purpose:'   '}), null, {}, 'inválido',
  ],options);
  expect(proposal).toHaveLength(4);
  expect(proposal.map(x=>x.content_id)).toEqual(['base-1','base-1','base-2','base-1']);
  expect(proposal[3].architecture).toBeNull();
  expect(proposal[0].approach).toBe('Leitura das relações');
  expect(proposal[1].approach).toBe('Aplicação no cotidiano');
});
test('proposta do estoque aceita só 1 ou 2 materiais livres do próprio mãe, sem repetir no lote',()=>{
  const options={
    baseIds:['mae-1','mae-2'],formats:[{platform:'instagram',format:'carousel'}],families:['M03'],editorialSlugs:['diagnostico'],
    material:new Map([['mae-1',['d1','d2','d3']],['mae-2',['d4']]]),
  };
  const card=(approach:string,patch:Record<string,unknown>={})=>({content_id:'mae-1',platform:'instagram',format:'carousel',
    approach,purpose:'Abrir uma perspectiva',editorial_slug:'diagnostico',template_family:'M03',...patch});
  const out=usableProductionProposals([
    card('três materiais',{discovery_ids:['d1','d2','d3']}), // recusado sem reservar d1
    card('um material',{discovery_ids:['d1']}),
    card('dois materiais',{discovery_ids:['d2','d3']}),
    card('material de outro mãe',{discovery_ids:['d4']}),
    card('material que não está livre',{discovery_ids:['usado']}),
    card('sem material',{discovery_ids:[]}),
    card('sem campo'),
    card('repete material aceito antes',{discovery_ids:['d1']}),
    card('repete dentro do item',{content_id:'mae-2',discovery_ids:['d4','d4']}),
    card('mãe 2 válido',{content_id:'mae-2',discovery_ids:['d4']}),
  ],options);
  expect(out.map(x=>x.approach)).toEqual(['um material','dois materiais','mãe 2 válido']);
  expect(out.map(x=>x.discovery_ids)).toEqual([['d1'],['d2','d3'],['d4']]);
  // Item recusado pelo material não "gasta" a abordagem: a versão válida seguinte entra.
  const retry=usableProductionProposals([card('mesma',{discovery_ids:['x']}),card('mesma',{discovery_ids:['d1']})],options);
  expect(retry.map(x=>x.discovery_ids)).toEqual([['d1']]);
});
test('sem mapa de material (fluxo antigo), proposta segue aceita e sem material',()=>{
  const options={baseIds:['base'],formats:[{platform:'instagram',format:'carousel'}],families:['M01'],editorialSlugs:['a']};
  const out=usableProductionProposals([{content_id:'base',platform:'instagram',format:'carousel',template_family:'M01',editorial_slug:'a',approach:'recorte',purpose:'propósito',discovery_ids:['qualquer']}],options);
  expect(out).toHaveLength(1);
  expect(out[0].discovery_ids).toEqual([]);
});
test('troca de material na tela exige material livre do próprio mãe, sem repetir entre peças',()=>{
  const two=[{id:'base',status:'validated'},{id:'outra',status:'validated'}] as Content[];
  const available=new Map([['base',['d1','d2','d3']],['outra',['d9']]]);
  const run=(items:ProductionItem[])=>productionProblems(items,two,caps,['M01','M02','M03'],['sistemica'],available).filter(e=>e.includes('material'));
  const msg=(n:number)=>`Peça ${n}: escolha material ainda não usado deste conteúdo-mãe.`;
  expect(run([item({discovery_ids:['d1']}),item({approach:'Outra',discovery_ids:['d2','d3']}),item({content_id:'outra',discovery_ids:['d9']})])).toEqual([]);
  expect(run([item({discovery_ids:[]})])).toEqual([msg(1)]);
  expect(run([item({discovery_ids:['d1','d2','d3']})])).toEqual([msg(1)]);
  expect(run([item({discovery_ids:['d9']})])).toEqual([msg(1)]);
  expect(run([item({discovery_ids:['usado']})])).toEqual([msg(1)]);
  expect(run([item({discovery_ids:['d1','d1']})])).toEqual([msg(1)]);
  expect(run([item({discovery_ids:['d1']}),item({approach:'Outra',discovery_ids:['d1']})])).toEqual([msg(2)]);
  // Sem available (fluxo antigo), material não é exigido.
  expect(check([item({discovery_ids:[]})])).toEqual([]);
});
test('proposta sem item válido devolve lista vazia, sem criar post nem aceitar opção inventada',()=>{
  const options={baseIds:['base'],formats:[{platform:'instagram',format:'carousel'}],families:['M01'],editorialSlugs:['a']};
  expect(usableProductionProposals(null,options)).toEqual([]);
  expect(usableProductionProposals([{content_id:'base',platform:'instagram',format:'carousel',template_family:'M01',editorial_slug:'a',approach:'',purpose:'propósito'}],options)).toEqual([]);
});
test('comparação de textos completos fica restrita à marca e à mesma plataforma',()=>{
  const user='dfa11979-83c5-4737-9601-56e4df05746a';
  const post='89540d44-702a-4a72-866e-599200681be6';
  const profileA='0b000000-0000-4000-8000-00000000000a';
  const profileB='0b000000-0000-4000-8000-00000000000b';
  const url=scopedPostHistoryQuery(user,'instagram',post,[profileA,profileB]);
  expect(url).toContain('user_id=eq.'+user);
  expect(url).toContain('platform=eq.instagram');
  expect(url).toContain('id=neq.'+post);
  expect(url).toContain('profile_id=in.('+profileA+','+profileB+')');
  expect(url).not.toContain('profile_id=is.null');
  // Rascunho de ciclo abandonado não é "já publicado"; rascunho do mesmo ciclo (peça irmã) conta.
  expect(url).toContain('&status=in.(approved,scheduled,published)&');
  const cycle='c1c1e000-0000-4000-8000-00000000000c';
  expect(scopedPostHistoryQuery(user,'instagram',post,[profileA],cycle)).toContain('&or=(status.in.(approved,scheduled,published),and(cycle_id.eq.'+cycle+',status.in.(draft,pending_approval)))&');
  expect(()=>scopedPostHistoryQuery(user,'instagram',post,[])).toThrow('não tem perfis');
  expect(()=>scopedPostHistoryQuery(user,'reel',post,[profileA])).toThrow('Plataforma não reconhecida');
});
test('só há bloqueio de repetição com post verificável e contribuição concreta',()=>{
  const a='89540d44-702a-4a72-866e-599200681be6';
  const b='091edc36-6673-4951-9276-1707e25c9bc9';
  expect(verifiedRepeatEvidence({repeat:false,against_id:a},[a,b])).toEqual({repeat:false});
  expect(verifiedRepeatEvidence({repeat:true,against_id:a,reason:'Repete o mesmo percurso e conclusão prática.'},[a,b]))
    .toEqual({repeat:true,against_id:a,reason:'Repete o mesmo percurso e conclusão prática.'});
  expect(()=>verifiedRepeatEvidence({repeat:true,against_id:'inventado',reason:'Repete o mesmo percurso.'},[a,b])).toThrow('sem identificar');
  expect(()=>verifiedRepeatEvidence({repeat:true,against_id:a,reason:'tema comum'},[a,b])).toThrow('sem identificar');
  expect(()=>verifiedRepeatEvidence({repeat:'true',against_id:a},[a,b])).toThrow('não retornou');
});
test('ao esgotar regeneração, preservar a razão concreta em vez do erro genérico',async()=>{
  let n=0;
  await expect(withNovelContribution(async feedback=>{
    n++;
    if(n===2)expect(feedback).toContain('conclusão anterior');
    return n;
  },async()=>{throw new NarrativeOverlapError('Mesma conclusão anterior sobre a escolha consciente.');})).rejects.toThrow('Mesma conclusão anterior');
  expect(n).toBe(3);
});

test('sobreposição gera outro recorte antes de entregar a proposta, preservando a base',async()=>{
  const inputs:string[]=[],reviewed:string[]=[];
  const result=await withNovelContribution(async feedback=>{inputs.push(feedback);return {base:'mesma-base',text:inputs.length===1?'argumento repetido':'aplicação diferente'};},async value=>{
    reviewed.push(value.text);if(value.text==='argumento repetido')throw new NarrativeOverlapError();
  });
  expect(result).toEqual({base:'mesma-base',text:'aplicação diferente'});
  expect(reviewed).toEqual(['argumento repetido','aplicação diferente']);
  expect(inputs[1]).toContain('outro argumento');
});
test('depois de uma repetição, a abordagem planejada deixa de ser ordem para a nova tentativa',()=>{
  expect(approachBrief('Clareza como antídoto','Nomear a causa',false)).toBe('ABORDAGEM DESTA PEÇA: Clareza como antídoto\n\nPROPÓSITO: Nomear a causa');
  const retry=approachBrief('Clareza como antídoto','Nomear a causa',true);
  expect(retry).toContain('NÃO a siga');
  expect(retry).toContain('outro ângulo da mesma base');
  expect(retry).toContain('Nomear a causa');
  expect(retry).not.toContain('ABORDAGEM DESTA PEÇA');
  expect(approachBrief(null,null,true)).toBe('');
  expect(approachBrief(' ','Só o propósito',true)).toBe('PROPÓSITO: Só o propósito');
});
test('tentativas de diferenciação são limitadas e falhas técnicas não viram repetição',async()=>{
  let n=0;
  await expect(withNovelContribution(async()=>++n,async()=>{throw new NarrativeOverlapError();})).rejects.toBeInstanceOf(NarrativeOverlapError);
  expect(n).toBe(3);
  n=0;
  await expect(withNovelContribution(async()=>++n,async()=>{throw new Error('Histórico indisponível');})).rejects.toThrow('Histórico indisponível');
  expect(n).toBe(1);
});
test('conferência só aceita sobreposição com referência real, não confunde base com post',()=>{
  expect(validateNoveltyConflicts({conflicts:[]},2,['publicado'])).toEqual([]);
  expect(validateNoveltyConflicts({conflicts:[{index:1,against_index:0,reason:'Mesmo argumento'}]},2,[])).toHaveLength(1);
  // A IA pode inventar o UUID da referência. O item sinalizado continua
  // bloqueado, mas isso não deve descartar toda a proposta com erro 500.
  const suspected=validateNoveltyConflicts({conflicts:[{index:0,against_id:'inventado',reason:'Mesmo argumento'}]},2,['publicado']);
  expect(suspected).toEqual([{index:0,reason:'Mesmo argumento'}]);
  expect(withoutNoveltyConflicts(['repetido','novo'],suspected)).toEqual(['novo']);
  expect(validateNoveltyConflicts({conflicts:[{index:1,against_history_index:0,reason:'Mesmo argumento'}]},2,['publicado']))
    .toEqual([{index:1,against_id:'publicado',reason:'Mesmo argumento'}]);
  const self=validateNoveltyConflicts({conflicts:[{index:0,against_index:0,reason:'Compara consigo'}]},2,[]);
  expect(withoutNoveltyConflicts(['suspeito','novo'],self)).toEqual(['novo']);
  expect(()=>validateNoveltyConflicts({},2,[])).toThrow('lista válida');
});
test('conflito parcial preserva recortes distintos, inclusive na mesma base e plataforma',()=>{
  const proposals=[{id:'novo-1',approach:'Diagnóstico'},{id:'novo-2',approach:'Mesmo argumento'},{id:'novo-3',approach:'Prática'}];
  const conflicts=validateNoveltyConflicts({conflicts:[{index:1,against_id:'post-antigo',reason:'Mesma conclusão'}]},3,['post-antigo']);
  expect(withoutNoveltyConflicts(proposals,conflicts)).toEqual([proposals[0],proposals[2]]);
  expect(proposals).toHaveLength(3); // sem mutação
});
test('conflito entre recortes mantém somente o original não sinalizado',()=>{
  const proposals=['leitura conceitual','repetição','aplicação inédita'];
  const conflicts=validateNoveltyConflicts({conflicts:[{index:1,against_index:0,reason:'Mesmo percurso'}]},3,[]);
  expect(withoutNoveltyConflicts(proposals,conflicts)).toEqual(['leitura conceitual','aplicação inédita']);
});
test('se todos os recortes forem repetidos, a lista segura fica vazia (não libera publicação)',()=>{
  const conflicts=validateNoveltyConflicts({conflicts:[
    {index:0,against_id:'anterior',reason:'Mesmo argumento'},
    {index:1,against_index:0,reason:'Mesmo argumento'},
  ]},2,['anterior']);
  expect(withoutNoveltyConflicts(['repetido-1','repetido-2'],conflicts)).toEqual([]);
  const error = new NarrativeOverlapError('Exemplo de conflitos',conflicts);
  expect(error.conflicts).toEqual(conflicts);
});

test('contratos inválidos do avaliador nunca transformam suspeita em aprovação',()=>{
  // Sem índice do item, nem o conjunto seguro pode ser determinado.
  expect(()=>validateNoveltyConflicts({conflicts:[{index:5,against_history_index:0,reason:'repete'}]},2,['antigo']))
    .toThrow('não identificou o item');
  expect(()=>validateNoveltyConflicts({conflicts:[{index:0,against_index:0,reason:'igual'}]},2,[])).not.toThrow();
  const selfReference=validateNoveltyConflicts({conflicts:[{index:0,against_index:0,reason:'mesma ideia'}]},2,[]);
  expect(withoutNoveltyConflicts(['marcado','outro'],selfReference)).toEqual(['outro']);
  expect(()=>validateNoveltyConflicts({},2,[])).toThrow('lista válida');
  expect(()=>validateNoveltyConflicts({conflicts:[{index:0,reason:''}]},2,[])).toThrow('não identificou o item');
});
test('conflito sinalizado contra histórico fora do alcance é descartado, nunca liberado',()=>{
  const flagged=validateNoveltyConflicts({conflicts:[{index:1,against_history_index:999,reason:'repetição com post anterior'}]},3,['antigo']);
  expect(flagged).toEqual([{index:1,reason:'repetição com post anterior'}]);
  expect(withoutNoveltyConflicts(['primeiro','suspeito','terceiro'],flagged)).toEqual(['primeiro','terceiro']);
});

test('histórico de carrossel e Stories inclui contribuição das páginas mesmo sem legenda',()=>{
  expect(productionCandidateText({caption:'',carousel_text:{quote:'Capa'}},[{title:'Situação',body:'Um argumento'},{title:'Outra leitura',body:'Uma aplicação'}])).toContain('Uma aplicação');
  expect(productionCandidateText({caption:'Legenda',carousel_text:{quote:'Frase'}})).toBe('Frase\n\nLegenda');
});
test('mesma base sustenta abordagens distintas em vários formatos e plataformas',()=>{
  expect(check([item(),item({format:'image',approach:'Uma pergunta'}),item({format:'story',approach:'Experimento breve'}),item({platform:'linkedin'})])).toEqual([]);
});
test('abordagem idêntica não cria duas peças só por família visual diferente',()=>{
  expect(check([item(),item({template_family:'M01',approach:'  investigar o padrão '})])).toContain('Peça 2: repete a mesma abordagem de outra peça. Diferencie sua contribuição.');
});
test('não oferece Reels sem pipeline nem Stories para LinkedIn',()=>{
  expect(check([item({format:'reel'}),item({platform:'linkedin',format:'story'})]).filter(x=>x.includes('formato'))).toHaveLength(2);
});
test('receita ausente e base não validada impedem a aprovação do plano',()=>{
  expect(productionProblems([item()], [{id:'base',status:'pending_validation'}] as Content[],caps,['M01'],['sistemica'])).toEqual(['Peça 1: escolha uma base validada.','Peça 1: família visual indisponível nesta marca.']);
});
test('plano vazio ou sem contribuição e editoria exige ajuste antes de gerar',()=>{
  expect(check([])).toContain('Selecione de 1 a 40 peças.');
  expect(check([item({approach:'',purpose:'',editorial_slug:'outra'})])).toHaveLength(2);
});
test('entrega para outra conta não multiplica a revisão editorial; histórico protegido não é substituído',()=>{
  const ps=[{id:'a',status:'approved',metadata:{}},{id:'b',status:'scheduled',metadata:{}},{id:'c',status:'published',metadata:{}},{id:'d',status:'pending_approval',metadata:{}},{id:'e',status:'approved',metadata:{delivery_of:'a'}}] as UserPost[];
  expect(editorialPieces(ps).map(p=>p.id)).toEqual(['a','b','c','d']);
  expect(pendingProduction(ps).map(p=>p.id)).toEqual(['d']);
});

// Revisão direta: arte e fonte canônica permanecem coerentes; estado visual não é confundido com roteiro pronto.
test('sequência sem páginas ou com imagem desatualizada não está pronta para revisar',async()=>{
  const {visualReviewState}=await import('../src/lib/sequence/editing');
  const p={format:'story',status:'pending_approval'} as UserPost;
  const u={visual_status:'ready',rendered_url:'x.jpg',text_version:2,rendered_text_version:2} as PostUnit;
  expect(visualReviewState(p,[])).toBe('pending');
  expect(visualReviewState(p,[u])).toBe('ready');
  expect(visualReviewState(p,[{...u,rendered_text_version:1}])).toBe('pending');
  expect(visualReviewState(p,[{...u,visual_status:'rendering'}])).toBe('producing');
  expect(visualReviewState(p,[{...u,visual_status:'failed'}])).toBe('failed');
  expect(visualReviewState({...p,status:'approved'},[u])).toBe('approved');
});
test('edição na arte sincroniza os campos principais sem incluir assinatura ou textos do diagrama no roteiro',async()=>{
  const {pageTextFromCanvas,editablePage}=await import('../src/lib/sequence/editing');
  const fabric={objects:[{type:'Textbox',name:'unit-title',text:'Título'},{type:'Textbox',name:'unit-body',text:'Uma\nleitura'},{type:'Textbox',name:'signature',text:'Autor',selectable:false},{type:'Textbox',text:'Polo A',selectable:false}]};
  const u={title:'Título',body:'Uma leitura',fabric_json:fabric} as unknown as PostUnit;
  expect(pageTextFromCanvas(fabric,u)).toEqual({title:'Título',body:'Uma leitura'});
  const edited=editablePage(fabric) as typeof fabric;
  edited.objects[0].text='Novo título';edited.objects[3].text='Planejamento';
  expect(pageTextFromCanvas(edited,u)).toEqual({title:'Novo título',body:'Uma leitura'});
  expect(edited.objects[3].selectable).toBe(true);
  expect(edited.objects[2].selectable).toBe(true);
  expect(fabric.objects[0].text).toBe('Título');
});
test('não salva arte que perdeu ou duplicou um campo principal',async()=>{
  const {pageTextFromCanvas}=await import('../src/lib/sequence/editing');
  const n={type:'Textbox',name:'unit-title',text:'Título'};
  const u={title:'Título',body:'',fabric_json:{objects:[n]}} as unknown as PostUnit;
  expect(()=>pageTextFromCanvas({objects:[]},u)).toThrow('removido');
  expect(()=>pageTextFromCanvas({objects:[n,n]},u)).toThrow('duplicados');
});
test('recompor texto de uma arte editada mantém posições, cores e rótulos do diagrama',async()=>{
  const {reflowEditedPage}=await import('../src/lib/sequence/editing');
  const f={background:'#fefefe',objects:[{name:'unit-title',type:'Textbox',text:'Antes',left:100,top:80,width:800,height:200,fontSize:60,fontFamily:'Inter',lineHeight:1.2},{type:'Textbox',text:'Planejamento',left:200,fill:'#123456'}]};
  const u={title:'Depois',body:'',fabric_json:f} as unknown as PostUnit;
  const r=reflowEditedPage(u) as typeof f;
  expect(r.objects[0]).toMatchObject({text:'Depois',left:100,top:80});
  expect(r.objects[1]).toEqual(f.objects[1]);
  expect(f.objects[0].text).toBe('Antes');
  expect(()=>reflowEditedPage({...u,title:'Um texto que não cabe. '.repeat(100)})).toThrow('não cabe');
});
test('altura real de uma linha no Fabric permite corrigir a frase ou apagar só o corpo',async()=>{
  const {reflowEditedPage}=await import('../src/lib/sequence/editing');
  const f={objects:[{type:'Textbox',name:'unit-body',text:'Antes',width:864,height:51.98,fontSize:46,lineHeight:1.42,fontFamily:'Inter'}]};
  const u={title:'Título',body:'Depois',fabric_json:f} as unknown as PostUnit;
  const r=reflowEditedPage(u) as typeof f;
  expect(r.objects[0]).toMatchObject({text:'Depois',fontSize:46});
  expect((reflowEditedPage({...u,body:''}) as typeof f).objects[0].text).toBe('');
});

// Seleção direta: a revisão libera também os elementos que o compositor travou.
test('edição na arte libera formas, imagens e grupos sem alterar o original',async()=>{
  const {editablePage}=await import('../src/lib/sequence/editing');
  const source={objects:[{type:'Circle',selectable:false,evented:false,radius:90},{type:'Image',selectable:false,src:'foto.jpg'},{type:'Group',objects:[{type:'Path',selectable:false,path:'M 0 0 L 20 20'}]}]};
  const copy=editablePage(source) as {objects:Array<Record<string,unknown>>};
  for(const o of copy.objects){expect(o.selectable).toBe(true);expect(o.evented).toBe(true);expect(o.perPixelTargetFind).toBe(true);}
  expect(copy.objects[2].subTargetCheck).toBe(true);expect(copy.objects[2].interactive).toBe(true);
  expect((copy.objects[2].objects as Array<Record<string,unknown>>)[0].selectable).toBe(true);
  expect(source.objects[0].selectable).toBe(false);expect(source.objects[0].evented).toBe(false);
  expect(source.objects[1].src).toBe('foto.jpg');
});

test('peça reservada e ainda vazia não aparece como pendência; com texto, aparece',()=>{
  const shell={status:'pending_approval',caption:'',carousel_text:null,metadata:{production_flow:'base_v2'}} as unknown as UserPost;
  expect(isEmptyProductionShell(shell)).toBe(true);
  expect(isEmptyProductionShell({...shell,caption:'Legenda escrita'})).toBe(false);
  expect(isEmptyProductionShell({...shell,carousel_text:{quote:'Capa do roteiro'}} as UserPost)).toBe(false);
  expect(isEmptyProductionShell({...shell,metadata:{}} as UserPost)).toBe(false);
  expect(isEmptyProductionShell({...shell,status:'approved'} as UserPost)).toBe(false);
});

test('repetição compara também o acervo da memória, sem a própria peça, outra plataforma ou outra marca',()=>{
  const recent=[{id:'recente',platform:'instagram',text:'post recente da marca'}];
  const near=[
    {post_id:'importado',platform:'instagram',text:'post antigo importado',similarity:0.8},
    {post_id:'recente',platform:'instagram',text:'duplicado',similarity:0.9},
    {post_id:'peca',platform:'instagram',text:'a própria peça',similarity:0.99},
    {post_id:'linkedin',platform:'linkedin',text:'outra rede',similarity:0.9},
    {post_id:'distante',platform:'instagram',text:'pouco parecido',similarity:0.5},
    {post_id:'outra-marca',platform:'instagram',text:'de outra marca',similarity:0.9},
    {post_id:null,platform:'instagram',text:'sem post',similarity:0.9},
  ];
  const out=withMemoryNeighbors(recent,near,{postId:'peca',platform:'instagram',minSimilarity:0.68,otherBrandPosts:new Set(['outra-marca'])});
  expect(out.map(c=>c.id)).toEqual(['recente','importado']);
  expect(withMemoryNeighbors([],[],{postId:'peca',platform:'instagram',minSimilarity:0.68,otherBrandPosts:new Set()})).toEqual([]);
});

test('proposta recebe o que cada base já publicou, sem espelhos e com limite por base',()=>{
  const post=(id:string,base:string|null,extra:Record<string,unknown>={})=>({content_id:base,platform:'instagram',format:'image',created_at:'2026-11-10T12:00:00Z',plan_id:id,text:'disse '+id,metadata:null,...extra});
  const byBase=publishedByBase([post('a','b1'),post('b','b1',{metadata:{delivery_of:'a'}}),post('c','b2'),post('d',null),post('e','b1',{text:'  '}),post('f','b1')],new Map([['a','abordagem A']]),1);
  expect(byBase.get('b1')).toEqual([{quando:'2026-11-10',plataforma:'instagram',formato:'image',abordagem:'abordagem A',disse:'disse a'}]);
  expect(byBase.get('b2')?.[0].abordagem).toBeNull();
  expect([...byBase.keys()]).toEqual(['b1','b2']);
});
test('linha estratégica: objetivo por semana, com fallback, e o ciclo acha o seu', () => {
  const lv = (alto: string[]) => Object.fromEntries(['presenca', 'posicionamento', 'autoridade', 'relacionamento', 'produtos'].map((f) => [f, alto.includes(f) ? 'alto' : 'medio'])) as never;
  const phases = [lv(['presenca']), lv(['presenca', 'posicionamento']), lv(['autoridade']), lv([])];
  const base = { mix: { presenca: 40, posicionamento: 20, autoridade: 20, relacionamento: 15, produtos: 5 }, rationale: 'r', phases, recommended_weeks: 2, duration_rationale: 'd' };
  const ai = { '1': ['só uma'], '2': ['a', 'b'], '4': ['w1', 'w2', 'w3', 'w4'] };
  expect(weeklyFocus({ ...base, weekly_focus: ai }, 2)).toEqual(['a', 'b']);
  expect(weeklyFocus({ ...base, weekly_focus: ai }, 6)).toEqual(['w1', 'w2', 'w3', 'w4']);   // 4 blocos → as 4 semanas
  expect(weeklyFocus({ ...base, weekly_focus: ai }, 3)).toEqual(['w1', 'w3', 'w4']);         // proporcional
  // Sem texto da IA (função antiga ou IA fora): as funções em alta da fase; nada em alta → vazio.
  expect(weeklyFocus(base, 4)).toEqual(['Foco em ampliar presença.', 'Foco em ampliar presença e fortalecer posicionamento.', 'Foco em construir autoridade.', '']);

  const s = finalizeStrategy({ ...base, weekly_focus: ai }, 6, ['w1', '  editado  ', '', 'w4']);
  expect(s.matrix.map((b) => [b.weeks, b.focus])).toEqual([['1–2', 'w1'], ['3–4', 'editado'], ['5', undefined], ['6', 'w4']]);
  expect(weekObjective(s, 4)).toBe('editado');
  expect(weekObjective(s, 6)).toBe('w4');
  expect(weekObjective(s, 5)).toBeNull();
  expect(weekObjective(null, 1)).toBeNull();
});
test('com material do estoque, o material é o assunto e a base vira lente; ao repetir, o texto da base sai',()=>{
  const mother={title:'Clareza leva anos',frase:'Nomear cedo demais mata a prática.',texto:'Por anos recusamos criar uma sigla.'};
  // Sem material (fluxo antigo), a base segue inteira como antes.
  expect(sourceBrief(mother,'',true)).toBe('Título: Clareza leva anos\nFrase: Nomear cedo demais mata a prática.\nTexto aprovado:\nPor anos recusamos criar uma sigla.');
  const first=sourceBrief(mother,'MATERIAL NOVO: sustentar o não saber',false);
  expect(first.indexOf('MATERIAL NOVO')).toBe(0);
  expect(first).toContain('a tese desta peça vem do MATERIAL');expect(first).toContain('Por anos recusamos criar uma sigla.');
  const retry=sourceBrief(mother,'MATERIAL NOVO: sustentar o não saber',true);
  expect(retry).toContain('NÃO podem voltar');expect(retry).toContain('Título: Clareza leva anos');
  expect(retry).not.toContain('Por anos recusamos criar uma sigla.');
});
test('material quase idêntico não volta como novo; a troca prefere outro assunto do mesmo conteúdo-mãe',()=>{
  expect(sameMaterial('Organizações como sistemas vivos vs. crenças mecânicas','Organizações como organismos vivos')).toBe(true);
  expect(sameMaterial('Organizações como sistemas vivos','Organização como Sistema Vivo')).toBe(true);
  expect(sameMaterial('Confiança na gestão','Confiança no conflito')).toBe(false);
  expect(sameMaterial('Liderança','Liderança')).toBe(true);
  expect(sameMaterial('Organizações como sistemas vivos vs. crenças mecânicas','A ilusão das soluções e metodologias prontas para negócios')).toBe(false);
  const stock=[{title:'Organizações como sistemas vivos'},{title:'Organizações como organismos vivos'},{title:'A ilusão das metodologias prontas'},{title:'O vício da mudança pelo PowerPoint'}];
  expect(distinctMaterial(stock,6).map(d=>d.title)).toEqual(['Organizações como sistemas vivos','A ilusão das metodologias prontas','O vício da mudança pelo PowerPoint']);
  // Já saiu uma peça sobre sistemas vivos: as irmãs ficam de fora.
  expect(distinctMaterial(stock,1,['Organizações como sistemas vivos vs. crenças mecânicas']).map(d=>d.title)).toEqual(['A ilusão das metodologias prontas']);
});
test('peça barrada por repetição: a rodada seguinte pede outro material; sem estoque ou com outro erro, não',async()=>{
  const blocked='Este texto retomou um argumento já publicado nesta marca: repete a tese. Desenvolva outro argumento.';
  const run=async(plan:{generation_error?:string|null;discovery_ids?:string[]},fail:(swap:boolean,n:number)=>string|null)=>{
    const calls:boolean[]=[];
    const result=await writeWithFreshMaterial(plan,async swap=>{calls.push(swap);const e=fail(swap,calls.length);if(e)throw new Error(e);return 'texto';}).catch(e=>(e as Error).message);
    return {calls,result};
  };
  expect(await run({discovery_ids:['d1']},()=>null)).toEqual({calls:[false],result:'texto'});
  expect(await run({discovery_ids:['d1']},swap=>swap?null:blocked)).toEqual({calls:[false,true],result:'texto'});
  // Já tinha sido barrada numa rodada anterior: troca antes de escrever.
  expect((await run({discovery_ids:['d1'],generation_error:blocked},()=>null)).calls).toEqual([true]);
  expect(await run({discovery_ids:['d1']},()=>blocked)).toEqual({calls:[false,true],result:blocked});
  expect(await run({discovery_ids:[]},()=>blocked)).toEqual({calls:[false],result:blocked});
  expect(await run({discovery_ids:['d1']},()=>'Falha de rede')).toEqual({calls:[false],result:'Falha de rede'});
});
test('a nova tentativa recebe o post que foi repetido, para se afastar dele',async()=>{
  const inputs:string[]=[];
  await withNovelContribution(async feedback=>{inputs.push(feedback);return inputs.length;},async n=>{if(n===1)throw new NarrativeOverlapError('Repete a tese.',[],'Há um paradoxo curioso nas organizações hoje.');});
  expect(inputs[1]).toContain('POST JÁ PUBLICADO QUE A TENTATIVA REPETIU');
  expect(inputs[1]).toContain('Há um paradoxo curioso nas organizações hoje.');
});
test('escolha de contas inclui a aprovada de um lote anterior e deixa de fora rascunho antigo, cópia e arquivada',()=>{
  const p=(id:string,o:Partial<UserPost>,batch:string)=>({id,status:'approved',...o,metadata:{production_flow:'base_v2',production_batch_id:batch,...o.metadata}} as UserPost);
  const list=[p('atual',{status:'pending_approval'},'novo'),p('antiga',{},'velho'),p('rascunho-antigo',{status:'pending_approval'},'velho'),p('agendada-antiga',{status:'scheduled'},'velho'),
    p('copia',{metadata:{delivery_of:'antiga'}},'velho'),p('arquivada',{status:'archived'},'novo')];
  expect(destinationPieces(list,'novo').map(x=>x.id)).toEqual(['atual','antiga']);
  expect(destinationPieces(list).map(x=>x.id)).toEqual(['atual','antiga','rascunho-antigo','agendada-antiga']);
});

test('estoque novo exige ACJ válida por recorte, sem consumir material de candidato inválido',()=>{
  const choices={baseIds:['mae'],formats:[{platform:'instagram',format:'image'}],families:['M01'],editorialSlugs:['sistemica'],material:new Map([['mae',['d1','d2']]]),requireAcj:true};
  const candidate=(over:Record<string,unknown>={})=>({content_id:'mae',platform:'instagram',format:'image',approach:'Uma contribuição',purpose:'Servir ao objetivo',editorial_slug:'sistemica',template_family:'M01',discovery_ids:['d1'],...over});
  const out=usableProductionProposals([
    candidate({acj_primary:'ACJ-00',acj_rationale:'Hipótese'}),
    candidate({acj_primary:'ACJ-01',acj_secondary:'ACJ-01',acj_rationale:'Hipótese'}),
    candidate({acj_primary:'ACJ-02',acj_rationale:'   '}),
    candidate({acj_primary:'ACJ-02',acj_secondary:null,acj_rationale:'Favorecer identificação; observar relatos espontâneos.'}),
    candidate({approach:'Outra contribuição',discovery_ids:['d2'],acj_primary:'ACJ-04',acj_secondary:'ACJ-03',acj_rationale:'Propor prática; observar relatos da experiência.'}),
  ],choices);
  expect(out).toHaveLength(2);
  expect(out.map(p=>[p.content_id,p.intent_scope,p.acj_primary,p.acj_secondary,p.discovery_ids])).toEqual([
    ['mae','recorte','ACJ-02',null,['d1']],['mae','recorte','ACJ-04','ACJ-03',['d2']],
  ]);
  expect(out[0].acj_rationale).toContain('relatos espontâneos');
  expect(usableProductionProposals([candidate()],{...choices,requireAcj:false})).toHaveLength(1);
  const restricted=usableProductionProposals([
    candidate({acj_primary:'ACJ-04',acj_rationale:'Não habilitada'}),
    candidate({acj_primary:'ACJ-02',acj_secondary:'ACJ-04',acj_rationale:'Secundária desativada'}),
    candidate({acj_primary:'ACJ-02',acj_secondary:null,acj_rationale:'Movimento permitido'}),
  ],{...choices,enabledAcjs:['ACJ-02']});
  expect(restricted).toHaveLength(1);
  expect(restricted[0]).toMatchObject({acj_primary:'ACJ-02',acj_secondary:null,discovery_ids:['d1']});
});
test('cliente conserva legado e não aprova intenção relacional incompleta',()=>{
  expect(check([item()])).toEqual([]);
  expect(check([item({intent_scope:'recorte'})])).toContain('Peça 1: a intenção relacional da Hive está incompleta. Solicite outra proposta.');
  expect(check([item({intent_scope:'recorte',acj_primary:'ACJ-02',acj_secondary:'ACJ-02',acj_rationale:'Hipótese'})])).not.toEqual([]);
  expect(check([item({intent_scope:'recorte',acj_primary:'ACJ-02',acj_secondary:null,acj_rationale:'Relatos espontâneos'})])).toEqual([]);
});

test('acervo da campanha aceita trecho, descoberta direta e base independente, sem repetir a fonte',()=>{
  const direct=item({content_id:'',library_chunk_id:'trecho',discovery_ids:[],intent_scope:'recorte',acj_primary:'ACJ-01',acj_rationale:'Identificação na cena'});
  const run=(items:ProductionItem[],catalog:Content[]=[])=>productionProblems(items,catalog,caps,['M03'],['sistemica'],new Map());
  expect(run([direct,{...direct,approach:'Outro contexto',library_chunk_id:'outro',discovery_ids:['descoberta']}])).toEqual([]);
  expect(run([direct,{...direct,approach:'Outro título'}])).toHaveLength(1);
  expect(run([{...direct,library_chunk_id:undefined}])).not.toEqual([]);
  expect(run([{...direct,acj_primary:undefined}])).not.toEqual([]);
  expect(run([{...direct,library_chunk_id:undefined,content_id:'base'}],bases)).toEqual([]);
});

// Biblioteca como fonte primária; seleção de perspectivas e contexto não
// alteram os identificadores autorizados de reserva/produção do PR #204.

const librarySource=(id:string,document_id:string,category:string|null=null,discovery_id:string|null=null):LibrarySource=>({
  id,document_id,document_title:document_id,category,excerpt:'Uma descoberta concreta e contextualizada.',discovery_id,headline:null,summary:null,similarity:.8,
});
test('investigação intercala perspectivas sem duplicar fonte e sem tomar voz como pauta',()=>{
  const a=librarySource('a','d1'), b=librarySource('b','d1'), c=librarySource('c','d1'), x=librarySource('x','d2');
  const voice=librarySource('voice','d3','brand-voice'), example=librarySource('example','d3','exemplos-posts');
  expect(mergeLibraryRankings([[a,b,c],[a,x,voice,example]],3).map(s=>s.id)).toEqual(['a','b','x']);
  expect(mergeLibraryRankings([[a,voice,example]],5)).toEqual([a]);
});
test('limite de diversidade relaxa quando há pouco acervo sem repetir uma descoberta',()=>{
  const a=librarySource('a','d1',null,'k1'), b=librarySource('b','d1',null,'k1'), c=librarySource('c','d1');
  const d=librarySource('d','d1'), e=librarySource('e','d1');
  expect(mergeLibraryRankings([[a,b,c,d,e]],4).map(s=>s.id)).toEqual(['a','c','d','e']);
});
test('contexto conserva trecho central, ordem e isolamento de documento',()=>{
  const anchor={id:'a',document_id:'doc',chunk_index:10,content:'trecho central'};
  const rows=[
    {id:'z',document_id:'outro',chunk_index:10,content:'não incluir'},
    {id:'n',document_id:'doc',chunk_index:11,content:'depois'},
    {id:'b',document_id:'doc',chunk_index:8,content:'primeiro'},
    {id:'c',document_id:'doc',chunk_index:9,content:'segundo'},
    {id:'far',document_id:'doc',chunk_index:2,content:'fora da janela'}, anchor,
  ];
  expect(contextualWindow(anchor,rows)).toEqual({antes:'primeiro\nsegundo',trecho:'trecho central',depois:'depois'});
});

test('índice de histórico cobre publicações antigas e reutiliza a leitura em várias fontes',()=>{
  const posts=Array.from({length:700},(_,i)=>({id:'post'+i,text:'história de rotina decisão e trabalho '+i}));
  posts.push({id:'antigo',text:'A autonomia responsável depende de limites claros e acordos de coordenação.'});
  const retrieve=indexEditorialHistory(posts);
  expect(retrieve('autonomia limites acordos coordenação',2,0)[0].id).toBe('antigo');
  expect(retrieve('rotina decisão',2,1).some(p=>p.id==='post0')).toBeTruthy();
  for(let i=0;i<24;i++)expect(retrieve('autonomia e coordenação',1)[0].id).toBe('antigo');
});
test('ranking semântico barato considera termos do público sem selecionar materiais de voz',()=>{
  const a={...librarySource('a','d1'),excerpt:'liderança e autonomia',similarity:.8};
  const b={...librarySource('b','d2'),excerpt:'tensão e responsabilidade',similarity:.8};
  const voice={...librarySource('v','d3','brand-voice'),similarity:1};
  const weights=librarySignalWeights([{text:'autonomia e liderança',weight:5}]);
  expect(rankLibrarySources([a,b,voice],weights).map(s=>s.id)).toEqual(['a','b']);
});
