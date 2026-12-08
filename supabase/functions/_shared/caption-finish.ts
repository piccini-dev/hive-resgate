// Acabamento da legenda (PURO, testável): hashtags que variam e a medida do Instagram.
// A IA recebe a regra no prompt, mas não a cumpria sempre: legendas de 850 caracteres e as cinco
// hashtags de assinatura em todo post. O que precisa ser garantido fica aqui, em código.

/** Texto da legenda do Instagram, sem contar as hashtags. Acima disso a legenda é encurtada. */
export const IG_CAPTION_MAX = 500;

const TAG = /#[\p{L}\p{N}_]+/gu;

/** Separa o texto das hashtags que fecham a legenda. */
export function splitCaption(caption: string): { body: string; tags: string[] } {
  const m = caption.match(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u);
  if (!m) return { body: caption.trim(), tags: [] };
  return { body: caption.slice(0, m.index).trim(), tags: m[0].match(TAG) ?? [] };
}

/** Até 4 hashtags do tema (as que a IA escreveu) + 2 de assinatura, que giram de um post para outro. */
export function pickHashtags(written: string[], signature: string[], seed: string): string[] {
  const key = (t: string) => t.toLowerCase();
  const sig = new Set(signature.map(key));
  const seen = new Set<string>();
  const theme = written.filter((t) => !sig.has(key(t)) && !seen.has(key(t)) && !!seen.add(key(t))).slice(0, 4);
  let h = 0;
  for (const c of seed) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return [...theme, ...signature.map((_, i) => signature[(h + i) % signature.length]).slice(0, 2)];
}

export const joinCaption = (body: string, tags: string[]): string => (tags.length ? `${body}\n\n${tags.join(' ')}` : body);
