import { imageDims, listMarcosPhotos } from './assetLib';
import { photoUsage } from './imagePolicy';
import { fitTextToPhoto } from './photoZone';
import { loadHiveDesign } from './loadDesign';
import { composeM01, pickM01BgUrl } from './composeM01';
import { composeM02, type M02Asset } from './composeM02';
import { composeM03, type DiagramContent } from './composeM03';
import { analyzeTextZone } from './imageZone';
import { imageKind } from '@/lib/campaign/produce';
import { renderFabricToDataUrl } from '@/lib/templates/renderPost';

// Peça sem foto: a miniatura dos modelos com foto usa uma da biblioteca. Antes saía só o fundo
// azul, e o modelo com foto parecia ser um modelo de fundo liso.
async function libraryPhoto(): Promise<M02Asset | null> {
  const p = (await listMarcosPhotos().catch(() => [])).find(x => x.is_active !== false && photoUsage(x.semantic) === 'reusable');
  if (!p) return null;
  const tags = p.semantic as { espaco_texto?: string; texto_cor?: string }, dims = await imageDims(p.url);
  return { url: p.url, width: dims.w, height: dims.h, espaco_texto: tags.espaco_texto, texto_cor: tags.texto_cor, origin: p.origin };
}

export interface VisualChoice { id: string; name: string; url: string | null; kind: ReturnType<typeof imageKind>; compatible: boolean; error?: string }
export async function visualChoices(text: string, decision: Record<string, unknown> | null, canvas: {w:number;h:number}, alive = () => true, onChoice?: (choice:VisualChoice)=>void): Promise<VisualChoice[]> {
  const d = await loadHiveDesign(), out: VisualChoice[] = [];
  const currentKind = imageKind(decision?.variant as string | null);
  let standIn: Promise<M02Asset | null> | undefined;
  const recipes = d.variacoes.filter(r => ['M01','M02','M03'].includes(r.manifestacao_id ?? ''));
  // Peça sem foto: os modelos com foto vêm primeiro (ficavam no fim da lista e passavam despercebidos).
  if (currentKind !== 'photo') recipes.sort((a, b) => Number(imageKind(b.id) === 'photo') - Number(imageKind(a.id) === 'photo'));
  for (const recipe of recipes) {
    if (!alive()) break;
    const kind = imageKind(recipe.id), compatible = kind === currentKind;
    const choice: VisualChoice = { id: recipe.id, name: recipe.nome.replace(/^M\d+-[A-Z]\s*[·:-]?\s*/, ''), kind, compatible, url: null };
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
      await Promise.race([(async()=>{
      const base = { recipe, text, canvas, colors:d.colors, spiralUrl:d.spiralUrl, highlight:decision?.highlight as {target:string}|null };
      let assets = d.assets;
      const ref = decision?.image_ref as string | undefined;
      if (compatible && kind === 'bg' && ref) { const dims=await imageDims(ref),a={url:ref,width:dims.w,height:dims.h}; assets=recipe.id==='M01-D'?{...assets,photos:[a]}:{...assets,textures:[a]}; }
      const originalAsset = compatible && kind === 'photo' ? (decision?.asset ?? (ref ? {url:ref,espaco_texto:'esquerda'} : null)) as (M02Asset & {photo_generation_id?:string}) | null : null;
      const dims = originalAsset?.url && (!originalAsset.width || !originalAsset.height) ? await imageDims(originalAsset.url) : null;
      const own = originalAsset ? {...originalAsset,width:originalAsset.width??dims?.w,height:originalAsset.height??dims?.h,preComposed:originalAsset.origin==='generated'&&!!originalAsset.photo_generation_id} : null;
      if (own?.preComposed) Object.assign(own, await fitTextToPhoto(own.url, canvas, own.espaco_texto));
      const asset = own ?? (recipe.manifestacao_id === 'M02' ? await (standIn ??= libraryPhoto()) : null);
      const slide = recipe.manifestacao_id === 'M03' ? composeM03({...base,diagram:decision?.diagram as DiagramContent})
        : recipe.manifestacao_id === 'M02' ? composeM02({...base,subtitle:decision?.subtitle as string|null,asset})
        : composeM01({...base,assets,layout:kind==='bg'?await analyzeTextZone(pickM01BgUrl(recipe,assets,text)):null});
      const url = await renderFabricToDataUrl(slide,{width:canvas.w,height:canvas.h,multiplier:.2,format:'jpeg'});
      if (!url) throw new Error('Prévia indisponível.');
      if (!choice.error) choice.url = url;
      })(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('A prévia demorou para carregar. Tente abrir os formatos novamente.')),10000);})]);
    } catch(e) { choice.error = (e as Error).message; }
    finally { if(timer)clearTimeout(timer); }
    out.push(choice); if(alive())onChoice?.(choice);
  }
  return out;
}
