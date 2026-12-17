import {test,expect} from '@playwright/test';
import {legacyDiagram} from './helpers/diagram-fixture';
import {organizeLayerDiagram,type DiagramNode,nodeBox,updateConnections} from '../src/lib/hive/diagramConnections';
import {pageElements,revisePagePart} from '../src/lib/sequence/pageRevision';
import {filledFields,partFields,readRevision,revisionText} from '../src/lib/sequence/assistedRevision';
import {photoUsage,requireNewImage,generationUnavailable,leastUsedPhoto} from '../src/lib/hive/imagePolicy';
import {composeM01,type M01Recipe} from '../src/lib/hive/composeM01';
import {arrangementFor,varyRecipe,sequenceVariation} from '../src/lib/hive/vary';
import {composeSequencePage,DEFAULT_DIRECTION} from '../src/lib/hive/composeSequence';
import {composeM02} from '../src/lib/hive/composeM02';
import {composeM03} from '../src/lib/hive/composeM03';
import {fitTextToLuma} from '../src/lib/hive/photoZone';
type Diagram={objects:DiagramNode[]};

test('revisão assistida preserva o escopo e recusa resposta incompleta, duplicada ou com elemento protegido',()=>{
  const source=legacyDiagram(),fields=partFields(source,partRequest());
  expect(Object.values(fields)).not.toContain('Título do diagrama');expect(Object.values(fields)).not.toContain('AUTOR DE TESTE');
  const id=Object.keys(fields).find(id=>fields[id]==='Visível')!,answer={...fields,[id]:'Aparente'};
  expect(readRevision(revisionText(answer),fields)).toEqual(answer);
  expect(()=>readRevision(revisionText(fields),fields)).toThrow('manteve');
  expect(()=>readRevision(`[[0]]\nOutro título\n${revisionText(answer)}`,fields)).toThrow('fora');
  expect(()=>readRevision(revisionText(answer)+`\n[[${id}]]\nDuplicado`,fields)).toThrow('fora');
  expect(()=>readRevision(`[[${id}]]\nAparente`,fields)).toThrow('incompleta');
  expect(()=>readRevision('Texto sem identificação',fields)).toThrow('completa');
  expect(()=>partFields(source,{...partRequest(),scope:'selected',selected:[[0]]})).toThrow('apenas');
});

test('reuso da biblioteca gira para a foto menos usada; empate fica com a sugerida',()=>{
  const photos=[{url:'https://x/a.jpg'},{url:'https://x/b.jpg'},{url:'https://x/c.jpg'}];
  expect(leastUsedPhoto(photos,[])?.url).toBe('https://x/a.jpg');
  expect(leastUsedPhoto(photos,['https://x/a.jpg?v=2','https://x/b.jpg'])?.url).toBe('https://x/c.jpg');
  expect(leastUsedPhoto(photos,['https://x/a.jpg','https://x/a.jpg','https://x/b.jpg','https://x/c.jpg'])?.url).toBe('https://x/b.jpg');
  expect(leastUsedPhoto([],['https://x/a.jpg'])).toBeUndefined();
});

test('referência não é reutilização; trocar a imagem recusa URL antiga mesmo com outro cache-buster',()=>{
  expect(photoUsage({usage_policy:'reference_only',nivel:'A0'})).toBe('reference_only');
  expect(photoUsage({})).toBe('reusable');
  expect(()=>requireNewImage('https://x/foto.jpg?v=2','https://x/foto.jpg?v=1')).toThrow('existente');
  expect(()=>requireNewImage('https://x/ref.jpg',null,['https://x/ref.jpg'])).toThrow('existente');
  expect(()=>requireNewImage(null)).toThrow('não conseguiu');
  expect(requireNewImage('https://x/nova.jpg','https://x/antiga.jpg')).toBe('https://x/nova.jpg');
  expect(generationUnavailable('needs_real_photo','Um evento ocorrido.').message).toContain('foto real');
  expect(generationUnavailable('no_approved_style','').message).toContain('estilo fotográfico aprovado');
});

test('fundo vertical cobre o canvas e frase em zona inferior mantém distância da assinatura',()=>{
  const recipe:M01Recipe={id:'M01-E',nome:'Matéria',manifestacao_id:'M01',limites:{max_linhas:5},layer_stack:[
    {role:'texture'},{role:'headline',geometry:{w:70,cy:68}},{role:'bee_spiral_official',geometry:{w:10,cy:80}},
  ]};
  const result=composeM01({recipe,colors:{},spiralUrl:'espiral',text:'Uma frase longa precisa de espaço para ser lida sem invadir a assinatura do autor.',canvas:{w:1080,h:1350},assets:{textures:[{url:'textura',width:768,height:1536}]},layout:{zone:'bottom'}}) as {objects:Array<Record<string,unknown>>};
  const bg=result.objects.find(o=>o.name==='texture')!,headline=result.objects.find(o=>o.name==='headline')!,spiral=result.objects.find(o=>o.name==='bee-spiral')!;
  expect(768*Number(bg.scaleX)).toBeGreaterThanOrEqual(1080);expect(1536*Number(bg.scaleY)).toBeGreaterThanOrEqual(1350);
  const bottom=Number(headline.top)+String(headline.text).split('\n').length*Number(headline.fontSize)*1.08;
  expect(bottom).toBeLessThan(Number(spiral.top)-40);
});
test('repara diagrama legado com ligações exatas nos anéis e no núcleo; preserva palavras e entrada',()=>{
  const old=legacyDiagram(),snapshot=JSON.stringify(old);
  const result=organizeLayerDiagram(old,1080,1350,'M03-B') as Diagram;
  expect(JSON.stringify(old)).toBe(snapshot);
  expect(result.objects.map(o=>o.text)).toEqual(old.objects.map(o=>o.text));
  const os=result.objects,outer=nodeBox(os.find(o=>o.name==='diagram-ring-0')!);
  for(let i=0;i<4;i++){
    const line=os.find(o=>o.name===`diagram-connector-${i}`)!;
    const circle=os.find(o=>o.name===line.beeConnector!.from)!;const b=nodeBox(circle);
    const path=line.path as Array<[string,number,number]>;
    expect(((path[0][1]-b.left-b.width/2)/(b.width/2))**2+((path[0][2]-b.top-b.height/2)/(b.height/2))**2).toBeCloseTo(1,8);
    expect(path).toHaveLength(4);
    const label=os.find(o=>o.name===`diagram-label-${i}`)!;
    expect(Number(label.left)).toBeGreaterThan(outer.left+outer.width+20);
    expect(path.at(-1)![1]).toBe(Number(label.left)-14);
  }
  expect(os.find(o=>o.name==='diagram-connector-3')!.beeConnector!.from).toBe('diagram-core');
});
test('recusa diagrama ambíguo ou sem espaço em vez de adivinhar relações',()=>{
  expect(()=>organizeLayerDiagram({objects:[]},1080,1350,'M03-B')).toThrow('reconhecer');
  const invalid=legacyDiagram();invalid.objects[1].radius=600;
  expect(()=>organizeLayerDiagram(invalid,1080,1350,'M03-B')).toThrow('espaço');
});
test('organização preserva texto, fotografias, assinatura, círculos e ordem',()=>{
  const source=legacyDiagram();source.objects.push({type:'Image',src:'foto-preservada',left:50,top:60,width:70,height:80});
  const result=organizeLayerDiagram(source,1080,1350,'M03-B') as Diagram;
  expect(result.objects).toHaveLength(source.objects.length);
  expect(result.objects.map(o=>o.type)).toEqual(source.objects.map(o=>o.type));
  result.objects.forEach((o,i)=>{expect(o.text).toBe(source.objects[i].text);expect(o.src).toBe(source.objects[i].src);});
  expect(result.objects.at(-1)).toEqual(source.objects.at(-1));
  expect(result.objects.find(o=>o.name==='signature')).toEqual(source.objects.find(o=>o.name==='signature'));
});
test('rótulo movido atualiza apenas suas conexões; ajuste manual da linha é respeitado',()=>{
  const source=organizeLayerDiagram(legacyDiagram(),1080,1350,'M03-B') as Diagram;
  const label=source.objects.find(o=>o.name==='diagram-label-1')!;
  const line=source.objects.find(o=>o.name==='diagram-connector-1')!;
  const other=JSON.stringify(source.objects.find(o=>o.name==='diagram-connector-0'));
  const before=JSON.stringify(line.path);label.top=730;updateConnections(source.objects,new Set([label.name!]));
  expect(JSON.stringify(line.path)).not.toBe(before);
  expect(JSON.stringify(source.objects.find(o=>o.name==='diagram-connector-0'))).toBe(other);
  line.beeConnector!.manual=true;const manual=JSON.stringify(line.path);label.top=760;updateConnections(source.objects,new Set([label.name!]));
  expect(JSON.stringify(line.path)).toBe(manual);
});
test('reorganização repetida mantém o mesmo desenho e restaura ligações manuais só a pedido',()=>{
  const source=organizeLayerDiagram(legacyDiagram(),1080,1350,'M03-B') as Diagram;
  expect(organizeLayerDiagram(source,1080,1350,'M03-B')).toEqual(source);
  const manual=structuredClone(source);const line=manual.objects.find(o=>o.name==='diagram-connector-1')!;line.beeConnector!.manual=true;line.path=[['M',0,0],['L',100,200]];
  expect(organizeLayerDiagram(manual,1080,1350,'M03-B')).toEqual(source);
});

const partRequest=()=>({variant:'M03-B',scope:'diagram' as 'diagram'|'selected',selected:[] as number[][],texts:{} as Record<string,string>,representation:'diagram' as 'diagram'|'text'|'blocks'|'steps',content:'Visível\nPadrões\nEstruturas\nEssência',height:1350});
test('revisão interna altera apenas o rótulo selecionado e mantém o texto aprovado byte a byte',()=>{
  const source=legacyDiagram(),before=structuredClone(source),path=pageElements(source,'M03-B').find(e=>e.text==='Visível')!.path;
  const result=revisePagePart(source,{...partRequest(),scope:'selected',selected:[path],texts:{[path.join('.') ]:'Aparente'}}) as Diagram;
  result.objects.forEach((o,i)=>{if(i===path[0])expect(o.text).toBe('Aparente');else expect(o).toEqual(before.objects[i]);});
  expect(source).toEqual(before);
});
test('seleção protegida e grupo misto são recusados, inclusive quando o texto principal está dentro de grupo',()=>{
  const source=legacyDiagram();
  expect(()=>revisePagePart(source,{...partRequest(),scope:'selected',selected:[[0]],texts:{'0':'Título diferente'}})).toThrow('preservados');
  const group={objects:[{type:'Group',objects:[source.objects[0],source.objects[1]]},...source.objects.slice(2)]};
  expect(()=>revisePagePart(group,{...partRequest(),scope:'selected',selected:[[0]],texts:{'0.0':'Outro título'}})).toThrow('preservados');
  expect(()=>revisePagePart(group,{...partRequest(),representation:'text'})).toThrow('agrupado');
});
for(const representation of ['text','blocks','steps'] as const)test(`alternativa ${representation} substitui somente o diagrama e preserva fotos, título, assinatura e entrada`,()=>{
  const source=legacyDiagram();source.objects.push({type:'Image',name:'foto',src:'fotografia-preservada',left:40,top:60,width:70,height:80});
  const before=structuredClone(source),result=revisePagePart(source,{...partRequest(),representation}) as Diagram;
  expect(source).toEqual(before);
  for(const name of ['headline','signature','foto'])expect(result.objects.find(o=>o.name===name)).toEqual(source.objects.find(o=>o.name===name));
  expect(result.objects.some(o=>o.type==='Circle')).toBe(false);
  const text=result.objects.filter(o=>o.name?.startsWith('diagram-content-')).map(o=>o.text).join(' ').replace(/\s+/g,' ');
  for(const word of ['Visível','Padrões','Estruturas','Essência'])expect(text).toContain(word);
  if(representation==='steps')expect(text).toContain('1. Visível');
});
test('revisão recusa escopo vazio, troca parcial de representação e conteúdo que não cabe',()=>{
  const source=legacyDiagram();
  expect(()=>revisePagePart(source,{...partRequest(),scope:'selected'})).toThrow('Selecione');
  expect(()=>revisePagePart(source,{...partRequest(),scope:'selected',selected:[[1]],representation:'text'})).toThrow('diagrama completo');
  expect(()=>revisePagePart(source,{...partRequest(),representation:'text',content:''})).toThrow('Escreva');
  expect(()=>revisePagePart(source,{...partRequest(),representation:'text',content:'Uma ideia muito longa. '.repeat(500)})).toThrow('não cabe');
  expect(()=>revisePagePart(source,{...partRequest(),representation:'blocks',content:'Uma linha\n'.repeat(13)})).toThrow('não cabe');
  expect(()=>revisePagePart(source,{...partRequest(),scope:'selected',selected:[[8]],texts:{'8':'W'.repeat(500)}})).toThrow('maior');
});
test('seleção de texto dentro de grupo preserva os vizinhos e não inclui assinatura nem fotografias no diagrama',()=>{
  const source={objects:[{type:'Group',objects:[{type:'Textbox',text:'Dentro',width:200,fontSize:28,height:40},{type:'Circle',radius:30}]},{type:'Textbox',name:'signature',text:'AUTOR'},{type:'Image',src:'foto'}]};
  const before=structuredClone(source),result=revisePagePart(source,{...partRequest(),scope:'selected',selected:[[0,0]],texts:{'0.0':'Novo'}}) as Diagram;
  expect(result.objects[0].objects![0].text).toBe('Novo');expect(result.objects[0].objects![1]).toEqual(before.objects[0].objects![1]);
  expect(result.objects.slice(1)).toEqual(before.objects.slice(1));
  expect(pageElements(source,'M03-B').filter(e=>e.diagram).map(e=>e.path)).toEqual([[0],[0,0],[0,1]]);
});
const textRecipe=(id:string,extra:M01Recipe['layer_stack']=[]):M01Recipe=>({id,manifestacao_id:'M01',nome:id,limites:{destaque_permitido:true},layer_stack:[
  {role:'background',source:{token:'creme'},geometry:null},
  {role:'headline',source:{token_color:'azul_mp'},geometry:{w:64,cx:50,cy:43,align:'center'}},
  {role:'structural_graphic',source:{kind:'linha',token_color:'laranja'},geometry:{w:6,cx:50,cy:64}},
  {role:'bee_spiral_official',source:{asset:'espiral_oficial'},geometry:{w:10,cx:50,cy:80}},...extra]});
test('a receita é ponto de partida: cada peça ganha a sua variação, estável ao refazer',()=>{
  const recipe=textRecipe('M01-B'),keys=Array.from({length:40},(_,i)=>'peca-'+i);
  expect(arrangementFor(recipe,'peca-1')).toEqual(arrangementFor(recipe,'peca-1'));
  const seen=new Set(keys.map(k=>JSON.stringify(arrangementFor(recipe,k))));
  expect(seen.size).toBeGreaterThan(6);
  // Com foto ou textura a imagem decide onde o texto vai; diagramas têm geometria própria.
  expect(arrangementFor({...recipe,layer_stack:[...recipe.layer_stack,{role:'photo'}]},'peca-1')).toBeNull();
  expect(arrangementFor({...recipe,layer_stack:[...recipe.layer_stack,{role:'texture'}]},'peca-1')).toBeNull();
  expect(arrangementFor({...recipe,id:'M03-A',manifestacao_id:'M03'},'peca-1')).toBeNull();
  // Moldura e assinatura ficam no eixo central: o texto não sai dele nem sobe até o marcador.
  const framed=textRecipe('M01-C',[{role:'author_signature',source:{token_color:'neutro_texto'},geometry:{w:40,cx:50,cy:78}}]);
  for(const k of keys){const a=arrangementFor(framed,k)!;expect(a.anchor).toBe('receita');expect(a.height).not.toBe('alto');}
});
test('variação troca paleta, alinhamento e altura sem tocar na receita nem na cor de destaque',()=>{
  const recipe=textRecipe('M01-B'),frozen=JSON.stringify(recipe);
  const varied=varyRecipe(recipe,{scheme:'invertido',anchor:'esquerda',height:'baixo'});
  expect(JSON.stringify(recipe)).toBe(frozen);
  const layer=(role:string)=>varied.layer_stack.find(l=>l.role===role)!;
  expect(layer('background').source).toEqual({token:'azul_mp'});
  expect(layer('headline').source).toEqual({token_color:'creme'});
  expect(layer('headline').geometry).toMatchObject({align:'left',x:9,w:72,cy:50});
  expect(layer('structural_graphic').source).toMatchObject({token_color:'laranja'});
  expect(layer('structural_graphic').geometry).toMatchObject({cx:12});
  expect(layer('bee_spiral_official').geometry).toMatchObject({cx:14,cy:80});
  expect(varyRecipe(recipe,{scheme:'original',anchor:'receita',height:'meio'})).toEqual(recipe);
  const colors={creme:'#EFE8DB',azul_mp:'#1C2E4A',laranja:'#E08A3C'};
  const slide=composeM01({recipe:varied,colors,spiralUrl:'/bee-spiral.png',text:'O sintoma é informação.',canvas:{w:1080,h:1350}});
  const headline=slide.objects.find(o=>(o as {name?:string}).name==='headline') as {left:number;textAlign:string;fill:string};
  expect(slide.background).toBe('#1C2E4A');
  expect(headline).toMatchObject({left:97,textAlign:'left',fill:'#EFE8DB'});
});
test('página de sequência: sem estilo mantém o desenho anterior; as composições não tiram espaço do texto',()=>{
  const colors={creme:'#EFE8DB',azul_mp:'#1C2E4A',laranja:'#E08A3C',neutro_texto:'#6B7280'};
  const page=(style?:'editorial'|'centro'|'margem',layout:'text'|'closing'='text')=>composeSequencePage({layout,title:'O sintoma não é o problema',body:'Uma pergunta para observar o sistema.',position:3,total:6,direction:{...DEFAULT_DIRECTION,...(style?{style}:{})},colors,spiralUrl:'/bee-spiral.png'});
  const named=(slide:ReturnType<typeof page>,name:string)=>slide.objects.find(o=>(o as {name?:string}).name===name) as {left:number;top:number;width:number;textAlign?:string}|undefined;
  expect(page()).toEqual(page('editorial'));
  expect(named(page(),'margin-bar')).toBeUndefined();
  expect(named(page(),'unit-title')).toMatchObject({left:108,width:864,textAlign:'left'});
  const margin=page('margem');
  expect(named(margin,'margin-bar')).toMatchObject({left:70,width:6});
  expect(named(margin,'unit-title')).toMatchObject({left:108,width:864,textAlign:'left'});
  expect(named(margin,'page-rule')).toBeUndefined();
  expect(named(page('centro'),'unit-title')).toMatchObject({left:108,width:864,textAlign:'center'});
  // Encerramento é sempre centrado, qualquer que seja a composição do conjunto.
  expect(page('margem','closing')).toEqual(page('editorial','closing'));
  expect(sequenceVariation('peca-1')).toEqual(sequenceVariation('peca-1'));
  expect(new Set(Array.from({length:30},(_,i)=>JSON.stringify(sequenceVariation('peca-'+i)))).size).toBe(6);
});
test('texto sobre foto: área calma mantém o lugar declarado; área movimentada leva o texto ao rodapé com painel forte',()=>{
  const w=90,h=160,flat=(v:number)=>Float32Array.from({length:w*h},()=>v);
  expect(fitTextToLuma(flat(.2),w,h,'esquerda')).toEqual({espaco_texto:'esquerda',veil:'leve'});
  // Parede clara e lisa: o lugar serve, mas o texto creme precisa do painel inteiro.
  expect(fitTextToLuma(flat(.8),w,h,'direita')).toEqual({espaco_texto:'direita',veil:'forte'});
  // Rosto ou cena na área do texto (xadrez de claro e escuro): desce para o rodapé.
  const busy=Float32Array.from({length:w*h},(_,i)=>((i%w)+Math.floor(i/w))%2?.85:.15);
  expect(fitTextToLuma(busy,w,h,'esquerda')).toEqual({espaco_texto:'baixo',veil:'forte'});
  const recipe:M01Recipe={id:'M02-B',manifestacao_id:'M02',nome:'Em relação',limites:{},layer_stack:[{role:'photo'},{role:'headline'}]};
  const colors={creme:'#EFE8DB',azul_mp:'#1C2E4A',laranja:'#E08A3C'};
  const slide=(veil?:'forte')=>composeM02({recipe,colors,spiralUrl:'/bee-spiral.png',text:'Ninguém chega ao essencial dizendo sim para tudo.',canvas:{w:1080,h:1920},
    asset:{url:'https://example.test/foto.jpg',width:928,height:1152,espaco_texto:'baixo',texto_cor:'claro',origin:'generated',preComposed:true,veil}});
  const overlay=(s:ReturnType<typeof slide>)=>(s.objects.find(o=>(o as {name?:string}).name==='overlay') as {fill:{colorStops:Array<{color:string}>}}).fill.colorStops.at(-1)!.color;
  expect(overlay(slide())).toBe('rgba(28,46,74,0.485)');
  expect(overlay(slide('forte'))).toBe('rgba(28,46,74,0.970)');
});
test('diagrama: o conteúdo vem da peça; os dados da receita são só o exemplo de forma',()=>{
  const colors={creme:'#EFE8DB',azul_mp:'#1C2E4A',laranja:'#E08A3C',neutro_linha:'#B8BCC2'};
  const recipe=(id:string,kind:string,data:object):M01Recipe=>({id,manifestacao_id:'M03',nome:kind,limites:{},layer_stack:[{role:'background',source:{token:'creme'}},{role:'headline',geometry:{}},{role:'diagram',source:{kind,data},geometry:{}}]});
  const texts=(slide:{objects:object[]})=>JSON.stringify(slide.objects.map(o=>(o as {text?:string}).text).filter(Boolean));
  const base={colors,spiralUrl:'/bee-spiral.png',text:'O bônus pago pelo desmonte silencioso',canvas:{w:1080,h:1350}};
  const sampleLayers=['Visível','Padrões','Estruturas','Essência'].map(nome=>({nome,desc:'Exemplo da receita.'}));
  const layers=composeM03({...base,recipe:recipe('M03-B','camadas',{layers:sampleLayers}),diagram:{layers:[{nome:'Meta batida',desc:'O número do trimestre.'},{nome:'Bônus',desc:'O que a empresa premia.'},{nome:'Acordo implícito',desc:'Consumir margem de segurança.'},{nome:'Confiança',desc:'O que sustenta o resultado.'}]}});
  expect(texts(layers)).toContain('Acordo implícito');
  expect(texts(layers)).not.toContain('Padrões');
  // Sem conteúdo próprio (peça antiga), continua valendo o exemplo da receita.
  expect(texts(composeM03({...base,recipe:recipe('M03-B','camadas',{layers:sampleLayers})}))).toContain('Padrões');
  const sampleStates=[{n:'1',nome:'Quebra',desc:'x',cor:'neutro'},{n:'2',nome:'Transição',desc:'y',cor:'laranja'},{n:'3',nome:'Integração',desc:'z',cor:'azul'}];
  const movement=texts(composeM03({...base,recipe:recipe('M03-C','movimento',{states:sampleStates,support:'Não é linear. É um espiral de aprendizagens.'}),
    diagram:{states:[{nome:'Meta',desc:'O indicador sobe.'},{nome:'Desgaste',desc:'As relações pagam a conta.'},{nome:'Queda',desc:'O resultado deixa de se sustentar.'}],support:'O que o bônus premia hoje cobra amanhã.'}}));
  expect(movement).toContain('2. DESGASTE');
  expect(movement).toContain('O que o bônus premia hoje cobra amanhã.');
  expect(movement).not.toContain('espiral de aprendizagens');
  const map=composeM03({...base,recipe:recipe('M03-D','mapa',{nodes:[],center:'espiral'}),diagram:{nodes:['Metas','Bônus','Confiança','Futuro'].map(nome=>({nome,desc:'parte do sistema'}))}});
  expect(map.objects.filter(o=>(o as {type?:string}).type==='Circle')).toHaveLength(4);
  expect(texts(map)).toContain('Confiança');
});

// ---- formas de diagrama: o modelo é o estilo; a forma segue o texto ----
const m03Recipe=(kind:string,token='creme')=>({id:'M03-X',manifestacao_id:'M03',limites:{max_linhas:3},layer_stack:[{role:'background',source:{token}},{role:'headline',geometry:{w:74,cy:22}},{role:'diagram',geometry:{},source:{kind,data:{}}}]}) as never;
const m03=(kind:string,diagram:Record<string,unknown>|null,token?:string)=>composeM03({recipe:m03Recipe(kind,token),colors:{},spiralUrl:'/s.png',text:'Título do diagrama',canvas:{w:1080,h:1350},diagram:diagram as never}) as {objects:Array<{type:string;text?:string;name?:string;left?:number;width?:number}>};
const item=(nome:string,desc='Descrição curta do item')=>({nome,desc});
test('cada forma desenha o conteúdo da peça, qualquer que seja o modelo de partida',()=>{
  const forms:Record<string,Record<string,unknown>>={
    intersecao:{items:[item('Resultado'),item('Relações'),item('Vínculo')],center:'Confiança'},
    iceberg:{above:2,items:[item('Sintoma'),item('Tensão'),item('Acordo'),item('Crença')]},
    ciclo:{items:[item('Pressão'),item('Atalho'),item('Retrabalho'),item('Desgaste'),item('Controle')]},
    contraste:{sides:{a:'Controle',b:'Autonomia'},items:[item('Dizer o que fazer','Dar contexto'),item('Cobrar','Combinar')]},
    convergencia:{center:'Desmonte',items:[item('Bônus'),item('Metas'),item('Silêncio')]},
    matriz:{axes:{x:'Direção',y:'Confiança'},items:[item('Boa vontade'),item('Autonomia'),item('Paralisia'),item('Obediência')]},
  };
  for(const [form,content] of Object.entries(forms)){
    const texts=m03('movimento',{form,...content}).objects.map(o=>o.text??'');
    for(const i of content.items as Array<{nome:string}>)expect(texts,form).toContain(i.nome);
    for(const extra of [content.center,(content.axes as {x?:string}|undefined)?.x?.toUpperCase(),(content.sides as {a?:string}|undefined)?.a?.toUpperCase()].filter(Boolean))expect(texts,form).toContain(extra);
  }
});
test('camadas aceita de 3 a 5 níveis e mantém as ligações; movimento de 2 a 4; mapa a partir de 3',()=>{
  for(const n of [3,4,5]){
    const os=m03('camadas',{form:'camadas',items:Array.from({length:n},(_,i)=>item(`Nível ${i+1}`))},'azul_mp').objects;
    expect(os.filter(o=>o.name?.startsWith('diagram-ring-'))).toHaveLength(n);
    expect(os.filter(o=>o.name?.startsWith('diagram-label-')).map(o=>o.text)).toEqual(Array.from({length:n},(_,i)=>`Nível ${i+1}`));
    expect((os.find(o=>o.name===`diagram-connector-${n-1}`) as {beeConnector?:{from:string}}).beeConnector?.from).toBe('diagram-core');
  }
  for(const n of [2,4]){
    const os=m03('movimento',{form:'movimento',items:Array.from({length:n},(_,i)=>item(`Passo ${i+1}`))}).objects;
    expect(os.filter(o=>/^\d\. PASSO/.test(o.text??''))).toHaveLength(n);
    for(const o of os.filter(o=>o.type==='Textbox'&&o.name!=='headline'))expect(o.left!).toBeGreaterThanOrEqual(0),expect(o.left!+o.width!).toBeLessThanOrEqual(1080);
  }
  expect(m03('mapa',{form:'mapa',items:[item('Metas'),item('Relações'),item('Futuro')]}).objects.map(o=>o.text)).toContain('Futuro');
});
test('decisão antiga, sem forma, continua desenhando a forma do modelo; forma desconhecida não apaga o diagrama',()=>{
  expect(m03('movimento',{states:[item('Antes'),item('Durante'),item('Depois')],support:'Apoio'}).objects.map(o=>o.text)).toContain('2. DURANTE');
  expect(m03('relacao',{form:'forma-do-futuro',items:[item('X')]}).objects.filter(o=>o.type==='Circle').length).toBeGreaterThan(0);
});

test('revisão de capa sem texto de apoio: o campo vazio fica fora do pedido e o último marcador pode vir sem quebra de linha',()=>{
  const fields={title:'O que precede o conserto de um time?',body:''},asked=filledFields(fields);
  expect(asked).toEqual({title:fields.title});
  expect(readRevision('[[title]]\nO que vem antes de consertar um time?',asked)).toEqual({title:'O que vem antes de consertar um time?'});
  expect(readRevision('[[title]]\nNovo título\n[[body]]',{title:'Antigo',body:'Apoio'})).toEqual({title:'Novo título',body:''});
});
test('texto do diagrama um pouco maior que o campo reduz a letra em vez de travar; o tamanho original fica quando cabe',()=>{
  const source={objects:[{type:'Textbox',name:'diagram-label-0',text:'Curto',width:200,height:36,fontSize:32,fontFamily:'Inter',fontWeight:'400'}]};
  const run=(text:string)=>(revisePagePart(source,{...partRequest(),texts:{'0':text}}) as Diagram).objects[0] as {text:string;fontSize:number};
  expect(run('Breve')).toMatchObject({text:'Breve',fontSize:32});
  const longer=['Aparência','Aparência x','Aparência xx','Aparência xxx','Aparência xxxx','Aparência xxxxx'].map(t=>{try{return run(t).fontSize;}catch{return 0;}});
  expect(longer.some(size=>size>=24&&size<32)).toBe(true);
  expect(()=>run('Uma explicação longa demais para caber neste rótulo')).toThrow('maior');
});
