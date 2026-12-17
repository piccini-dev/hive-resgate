import { test, expect } from '@playwright/test';
import { territoryPrompt, parseTerritory, parseSemanticLinks, classifyOpportunity, processOpportunity, type TerritoryInput } from '../supabase/functions/_shared/territory';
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
