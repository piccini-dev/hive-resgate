export type Channel = 'instagram' | 'linkedin';
type Account = { platform: string; status: string; is_default: boolean };

export function chooseChannel(selection: string, intent: string, accounts: Account[]): Channel | null {
  const available = accounts.filter(a => a.status === 'connected' && ['instagram','linkedin'].includes(a.platform));
  const has = (id: string) => available.some(a => a.platform === id);
  if (selection !== 'auto') return selection === 'linkedin' || selection === 'instagram' ? selection : null;
  const ig = /\b(insta(gram)?|reels?|stories)\b/i.test(intent);
  const li = /\blinked[ -]?in\b/i.test(intent);
  if (ig !== li) return ig ? 'instagram' : 'linkedin';
  const defaults = available.filter(a => a.is_default);
  if (defaults.length === 1) return defaults[0].platform as Channel;
  if (has('linkedin') && /empresa|corporativ|b2b|diretor/i.test(intent)) return 'linkedin';
  return has('instagram') ? 'instagram' : has('linkedin') ? 'linkedin' : null;
}

export type Counts = { scheduled: number; published: number; originals: number; measured?: number };
export function reading(s: Counts) {
  if (!s.published) return 'Ainda não houve publicação. Não há resultado para avaliar.';
  if (!s.measured) return 'Sem métricas disponíveis. Verifique a coleta antes de rever a estratégia.';
  return [`${s.measured} de ${s.published} publicações têm métricas.`,
    s.measured < s.published ? 'A cobertura é parcial.' : 'A cobertura está completa.',
    'Esses dados sozinhos não comprovam avanço no objetivo.'].join(' ');
}
