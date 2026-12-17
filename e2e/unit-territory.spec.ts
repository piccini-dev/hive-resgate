import { test, expect } from '@playwright/test';
import { territoryPrompt, parseTerritory, parseSemanticLinks, classifyOpportunity, prepareOpportunity, processOpportunity, type TerritoryInput } from '../supabase/functions/_shared/territory';
const input: TerritoryInput = {
 profile:'Liderança', identity:'Organizações como sistemas vivos',
 bases:[{id:'b1',title:'Comunicação nas equipes',thesis:'A comunicação organiza relações.'}],
 sources:Array.from({length:6},(_,i)=>({id:'d'+i,document_id:'doc'+Math.floor(i/2),title:'Descoberta '+i,summary:'Referência de teste '+i,kind:['conceito','caso','pratica'][i%3]}))
};
const good={territory:{title:'A transição do pensamento mecânico ao sistêmico',thesis:'A organização pode ser compreendida como uma rede de relações interdependentes, na qual o desempenho emerge das interações e não apenas da eficiência das partes. Esta perspectiva articula a superação dos silos, a aprendizagem coletiva e o equilíbrio entre autonomia e alinhamento, propondo uma mudança na maneira de decidir e interpretar resultados.',distinction:'O território trata da arquitetura de relações e de decisões, enquanto a base existente trata da comunicação entre membros da equipe.',ids:input.sources.map(s=>s.id),subthemes:[{title:'Interdependência e silos',ids:['d0','d1']},{title:'Aprendizagem coletiva',ids:['d2','d3']},{title:'Autonomia e alinhamento',ids:['d4','d5']}],applications:['Analisar decisões em estruturas fragmentadas','Examinar os efeitos da aprendizagem coletiva','Explorar o equilíbrio entre autonomia e alinhamento']}};
test('síntese com evidência e desdobramentos',()=>{expect(territoryPrompt(input)).not.toBeNull();expect(parseTerritory(good,input)?.ids).toHaveLength(6)});
test('abstenção, tema isolado, duplicação e origem inventada',()=>{
 expect(parseTerritory({territory:null},input)).toBeNull();
 expect(parseTerritory({territory:{...good.territory,title:input.sources[0].title}},input)).toBeNull();
 expect(parseTerritory({territory:{...good.territory,title:input.bases[0].title}},input)).toBeNull();
 expect(parseTerritory({territory:{...good.territory,ids:['inventado',...good.territory.ids.slice(1)]}},input)).toBeNull();
 expect(parseTerritory({territory:{...good.territory,subthemes:good.territory.subthemes.slice(0,1)}},input)).toBeNull();
});
test('não sintetizar sem diversidade e não bloquear por volume de bases',()=>{
 expect(territoryPrompt({...input,sources:input.sources.slice(0,3)})).toBeNull();
 expect(territoryPrompt({...input,bases:Array.from({length:25},(_,i)=>({...input.bases[0],id:String(i)}))})).not.toBeNull();
});

test('vínculos semânticos: destino conhecido, abstenção e exclusividade',()=>{
 const link={id:'d0',target:'b1',reason:'A referência explica como as relações entre membros sustentam a comunicação coletiva.'};
 expect(parseSemanticLinks({links:[link]},input,null)).toEqual([link]);
 expect(parseSemanticLinks({links:[link,{...link,target:'b1'}]},input,null)).toEqual([]);
 expect(parseSemanticLinks({links:[{...link,target:'inventado'}]},input,null)).toEqual([]);
 expect(parseSemanticLinks({links:[link]},input,parseTerritory(good,input))).toEqual([]);
});

test('marca com dois perfis: compara bases dos dois e não atribui território a perfil',()=>{
 const profiles=[{id:'p1',name:'Institucional',identity:'Liderança nas organizações'},{id:'p2',name:'Academia',identity:'Desenvolvimento humano'}];
 const multi={...input,profiles,bases:[{...input.bases[0],profile_id:'p1'},{id:'b2',title:'Aprendizagem adulta',thesis:'Desenvolvimento por experiência.',profile_id:'p2'}]};
 const prompt=territoryPrompt(multi); expect(prompt).not.toBeNull();
 const sent=JSON.parse(prompt!.usr); expect(sent.profiles).toHaveLength(2); expect(sent.bases.map((b:{profile_id:string})=>b.profile_id)).toEqual(['p1','p2']);
 expect(parseTerritory(good,multi)).not.toHaveProperty('profile_id');
 expect(territoryPrompt({...multi,bases:[{...multi.bases[0],profile_id:'outra-marca'}]})).toBeNull();
});

test('fila vazia não invoca modelo, distingue abstenção, espera e rejeição',async()=>{
 let calls=0;
 expect(await processOpportunity(null,async()=>++calls)).toBe(0);
 expect(calls).toBe(0);
 for(const outcome of ['none','waiting']) expect(classifyOpportunity({territory:null,outcome},input).state).toBe(outcome);
 for(const data of [null,{},good,{territory:{...good.territory,target:'fora'}}])expect(classifyOpportunity(data,input).state).toBe('rejected');
 expect(classifyOpportunity({territory:{...good.territory,target:null,conflict:false}},input).state).toBe('proposed');
 expect(classifyOpportunity({territory:{...good.territory,target:'b1'}},input).proposal?.conflict).toBe(true);
});

test('lote de 16 fontes admite selecionar apenas as 6 que formam uma tese',()=>{
 const extended={...input,sources:[...input.sources,...Array.from({length:10},(_,i)=>({id:'extra'+i,document_id:'doc-extra'+i,title:'Fonte adicional '+i,summary:'Material complementar '+i,kind:'dado'}))]};
 expect(territoryPrompt(extended)?.sys).toContain('não todos os IDs da entrada');
 expect(classifyOpportunity({territory:{...good.territory,target:null,conflict:false}},extended)).toMatchObject({state:'proposed',reason:null});
 expect(classifyOpportunity({territory:{...good.territory,target:null,ids:extended.sources.map(s=>s.id)}},extended)).toEqual({state:'rejected',proposal:null,reason:'source_count'});
});

test('rejeições explicáveis não devolvem fontes ou texto rejeitado',()=>{
 const classify=(patch:Record<string,unknown>)=>classifyOpportunity({territory:{...good.territory,target:null,...patch}},input);
 for(const [patch,reason] of [
  [{title:'curto'},'title_length'],
  [{thesis:'curta'},'thesis_length'],
  [{distinction:'curta'},'distinction_length'],
  [{title:input.bases[0].title},'duplicate_title_or_thesis'],
  [{ids:['inventado',...good.territory.ids.slice(1)]},'source_ids'],
  [{subthemes:good.territory.subthemes.slice(0,1)},'subtheme_count'],
  [{subthemes:good.territory.subthemes.map((s,i)=>i===2?{...s,ids:['d0','d1']}:s)},'subtheme_coverage'],
  [{applications:['a','b','c']},'applications'],
  [{target:'fora'},'invalid_target']
 ] as const) expect(classify(patch)).toEqual({state:'rejected',proposal:null,reason});
 expect(classifyOpportunity({territory:null,outcome:'none'},input)).toEqual({state:'none',proposal:null,reason:null});
 expect(classifyOpportunity({territory:null,outcome:'waiting'},input)).toEqual({state:'waiting',proposal:null,reason:null});
 expect(classifyOpportunity(null,input)).toEqual({state:'rejected',proposal:null,reason:'response_shape'});
});

const localInput:TerritoryInput={
 ...input,
 sources:Array.from({length:16},(_,i)=>({id:'10000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),document_id:'20000000-0000-4000-8000-'+String(Math.floor(i/2)+1).padStart(12,'0'),title:'Referência '+i,summary:'Evidência '+i,kind:['conceito','caso','pratica'][i%3]})),
 bases:Array.from({length:12},(_,i)=>({id:'30000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),title:'Base conceitual '+i,thesis:'Tese anterior '+i}))
};
const {ids:_legacyIds,...localTerritory}=good.territory;
const localResponse={...localTerritory,target:null,conflict:false,subthemes:good.territory.subthemes.map((s,i)=>({...s,ids:['S'+(2*i+1),'S'+(2*i+2)]}))};
test('referências locais em lote de 16 fontes e 12 bases: união e IDs reais na entrega',()=>{
 const request=prepareOpportunity(localInput)!;
 expect(request).not.toBeNull();
 const sent=JSON.parse(request.usr);
 expect(sent.sources.map((s:{id:string})=>s.id)).toEqual(Array.from({length:16},(_,i)=>'S'+(i+1)));
 expect(sent.sources.map((s:{document_id:string})=>s.document_id)).toEqual(Array.from({length:16},(_,i)=>'D'+(Math.floor(i/2)+1)));
 expect(sent.bases.map((b:{id:string})=>b.id)).toEqual(Array.from({length:12},(_,i)=>'B'+(i+1)));
 expect(request.usr).not.toContain(localInput.sources[0].id);
 expect(request.usr).not.toContain(localInput.bases[0].id);
 expect(request.sys).toContain('não inclua territory.ids');
 const result=request.classify({territory:localResponse});
 expect(result).toMatchObject({state:'proposed',reason:null,proposal:{target:null,conflict:false,ids:localInput.sources.slice(0,6).map(s=>s.id),subthemes:localResponse.subthemes.map((s,i)=>({...s,ids:localInput.sources.slice(i*2,i*2+2).map(v=>v.id)}))}});
 expect(request.classify({territory:{...localResponse,target:'B12'}})).toMatchObject({state:'proposed',proposal:{target:localInput.bases[11].id}});
 // A IA não precisa fornecer uma segunda lista; IDs extras nessa propriedade nunca são usados.
 expect(request.classify({territory:{...localResponse,ids:['inventado']}})).toEqual(result);
});
test('referências locais não aceitam desconhecidas, UUIDs externos, duplicadas no subtema ou destino inexistente',()=>{
 const request=prepareOpportunity(localInput)!;
 const withRefs=(refs:string[])=>request.classify({territory:{...localResponse,subthemes:localResponse.subthemes.map((s,i)=>i===0?{...s,ids:refs}:s)}});
 expect(withRefs(['S1','S17'])).toEqual({state:'rejected',proposal:null,reason:'source_ids'});
 expect(withRefs(['S1',localInput.sources[1].id])).toEqual({state:'rejected',proposal:null,reason:'source_ids'});
 expect(withRefs(['S1','S1'])).toEqual({state:'rejected',proposal:null,reason:'subtheme_sources'});
 expect(request.classify({territory:{...localResponse,target:'B13'}})).toEqual({state:'rejected',proposal:null,reason:'invalid_target'});
 expect(request.classify({territory:{...localResponse,target:localInput.bases[0].id}})).toEqual({state:'rejected',proposal:null,reason:'invalid_target'});
 expect(request.classify({territory:null,outcome:'none'})).toEqual({state:'none',proposal:null,reason:null});
 expect(request.classify({territory:null,outcome:'waiting'})).toEqual({state:'waiting',proposal:null,reason:null});
});
test('a união das referências preserva limites e diversidade originais',()=>{
 const request=prepareOpportunity(localInput)!;
 const tooFew=localResponse.subthemes.map((s,i)=>i===2?{...s,ids:['S1','S2']}:s);
 expect(request.classify({territory:{...localResponse,subthemes:tooFew}})).toEqual({state:'rejected',proposal:null,reason:'source_count'});
 const tooMany=localResponse.subthemes.map((s,i)=>i===2?{...s,ids:Array.from({length:10},(_,j)=>'S'+(j+5))}:s);
 expect(request.classify({territory:{...localResponse,subthemes:tooMany}})).toEqual({state:'rejected',proposal:null,reason:'source_count'});
 const noKinds=prepareOpportunity({...localInput,sources:localInput.sources.map(s=>({...s,kind:'conceito'}))})!;
 expect(noKinds.classify({territory:localResponse})).toEqual({state:'rejected',proposal:null,reason:'source_diversity'});
 const noDocs=prepareOpportunity({...localInput,sources:localInput.sources.map((s,i)=>i<6?{...s,document_id:localInput.sources[0].document_id}:s)})!;
 expect(noDocs.classify({territory:localResponse})).toEqual({state:'rejected',proposal:null,reason:'source_diversity'});
 expect(prepareOpportunity({...localInput,sources:[...localInput.sources,localInput.sources[0]]})).toBeNull();
 expect(request.classify({territory:{...localResponse,thesis:'curta'}})).toEqual({state:'rejected',proposal:null,reason:'thesis_length'});
});
test('a resposta só aceita as referências do lote; sem bases, o destino não leva lista vazia',()=>{
 const territory=(i:TerritoryInput)=>prepareOpportunity(i)!.schema.properties.territory.properties as unknown as {target:{enum?:string[]};subthemes:{items:{properties:{ids:{items:{enum:string[]}}}}}};
 expect(territory(localInput).subthemes.items.properties.ids.items.enum).toEqual(Array.from({length:16},(_,i)=>'S'+(i+1)));
 expect(territory(localInput).target.enum).toEqual(Array.from({length:12},(_,i)=>'B'+(i+1)));
 expect(territory({...localInput,bases:[]}).target).not.toHaveProperty('enum');
});
test('código interno do lote não chega ao texto da tese',()=>{
 const request=prepareOpportunity(localInput)!;
 const result=request.classify({territory:{...localResponse,thesis:good.territory.thesis+' Ao aprofundar a base B4, a tese avança.',distinction:good.territory.distinction+' Difere de cultura (B1) e de prontidão (bases B2 e B3).'}});
 expect(result.proposal?.thesis).toContain('a base “Base conceitual 3”, a tese avança.');
 expect(result.proposal?.distinction).toContain('Difere de cultura e de prontidão.');
 expect(JSON.stringify([result.proposal?.thesis,result.proposal?.distinction])).not.toMatch(/\b[SBD]\d+\b/);
});
