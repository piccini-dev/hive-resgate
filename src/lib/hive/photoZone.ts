// Onde o texto cabe numa foto (M02). A cena gerada declara um espaço para o texto, mas ele nem
// sempre existe: retrato fechado ou cena cheia deixavam a frase sobre o rosto, com véu fraco.
// Medimos a área declarada na foto já recortada para o canvas: calma e escura, o texto fica lá
// com véu leve; calma e clara, fica lá com painel forte; movimentada, desce para o rodapé sobre
// o painel de leitura forte, e o rosto fica livre.
export type PhotoPlace = 'esquerda' | 'direita' | 'topo' | 'baixo' | 'centro';
export interface PhotoFit { espaco_texto: PhotoPlace; veil: 'leve' | 'forte' }

// Área do bloco de texto em fração do canvas (x0, x1, y0, y1), como nas zonas do composeM02.
const AREA: Record<PhotoPlace, [number, number, number, number]> = {
  esquerda: [0.08, 0.54, 0.28, 0.64], direita: [0.46, 0.92, 0.28, 0.64], topo: [0.08, 0.76, 0.11, 0.4],
  baixo: [0.08, 0.7, 0.52, 0.8], centro: [0.12, 0.88, 0.28, 0.64],
};
// Desvio-padrão da luminância (0 a 1). Parede lisa fica abaixo de 0,1; rosto e cena medidos
// nas fotos geradas de dezembro ficaram entre 0,19 e 0,30.
const CALM = 0.12;
const DARK = 0.45;

export function fitTextToLuma(luma: ArrayLike<number>, w: number, h: number, declared: PhotoPlace): PhotoFit {
  const [x0, x1, y0, y1] = AREA[declared];
  let sum = 0, sq = 0, n = 0;
  for (let y = Math.floor(y0 * h); y < Math.ceil(y1 * h); y++) {
    for (let x = Math.floor(x0 * w); x < Math.ceil(x1 * w); x++) { const l = luma[y * w + x]; sum += l; sq += l * l; n++; }
  }
  const mean = sum / n, sd = Math.sqrt(Math.max(0, sq / n - mean * mean));
  return sd < CALM ? { espaco_texto: declared, veil: mean < DARK ? 'leve' : 'forte' } : { espaco_texto: 'baixo', veil: 'forte' };
}

const cache = new Map<string, PhotoFit>();
const isPlace = (p: unknown): p is PhotoPlace => typeof p === 'string' && p in AREA;

export async function fitTextToPhoto(url: string, canvas: { w: number; h: number }, declared: string | null | undefined): Promise<PhotoFit> {
  const place = isPlace(declared) ? declared : 'baixo';
  const key = `${url.split(/[?#]/)[0]}|${canvas.w}x${canvas.h}|${place}`;
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.crossOrigin = 'anonymous'; i.onload = () => resolve(i); i.onerror = () => reject(new Error('foto inacessível')); i.src = url;
    });
    const w = 90, h = Math.round((90 * canvas.h) / canvas.w);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('sem canvas');
    // O mesmo "cover" centrado do compositor: mede o que de fato aparece na peça.
    const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    ctx.drawImage(img, (w - img.naturalWidth * s) / 2, (h - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
    const { data } = ctx.getImageData(0, 0, w, h);
    const luma = new Float32Array(w * h);
    for (let i = 0; i < luma.length; i++) luma[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
    const fit = fitTextToLuma(luma, w, h, place);
    cache.set(key, fit);
    return fit;
  } catch {
    // Sem medir, mantém o lugar declarado e garante a leitura com o painel forte.
    return { espaco_texto: place, veil: 'forte' };
  }
}
