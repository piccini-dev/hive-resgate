// Política única dos públicos vinculados ao perfil. Sem lista explícita, preserva a prioridade antiga.
export interface AudienceLinks { primary_audience_id?: string | null; secondary_audience_ids?: string[]; priority_audience_ids?: string[] | null }
export function audienceTiers<T extends { id: string }>(profile: AudienceLinks, audiences: T[]): { priority: T[]; secondary: T[] } {
  const linked = new Set([profile.primary_audience_id, ...(profile.secondary_audience_ids ?? [])]);
  const primary = new Set(profile.priority_audience_ids ?? (profile.primary_audience_id ? [profile.primary_audience_id] : []));
  return { priority: audiences.filter(a => linked.has(a.id) && primary.has(a.id)), secondary: audiences.filter(a => linked.has(a.id) && !primary.has(a.id)) };
}
export function exclusiveTarget<T extends { id: string }>(priority: T[], secondary: T[], rule?: { scope?: string; audience_id?: string | null } | null): T | null {
  if (rule?.scope !== 'exclusive') return null;
  return [...priority, ...secondary].find(a => a.id === rule.audience_id) ?? null;
}
