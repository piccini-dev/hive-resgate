import type { SetupSession, SetupStep, SetupMode, SetupTarget, SetupBlock, BlockProposal, ProposalItem } from '@/types';
import type { Draft } from './draft';
export { setupRevision, currentCalibration, selectedEditorials, narrationEmitter } from '../../../supabase/functions/_shared/setup-contract';

export function blocksFor(mode: SetupMode, targets: SetupTarget[]): SetupBlock[] {
  if (mode === 'add_front') return ['fronts', 'audiences', 'profiles'];
  if (mode === 'recalibrate') return [...(targets.includes('publico') ? ['audiences' as const] : []), 'profiles'];
  const t = mode === 'setup' && !targets.length ? ['identidade', 'frente', 'publico', 'posicionamento'] : targets;
  const out: SetupBlock[] = [];
  if (t.includes('identidade') || t.includes('posicionamento')) out.push('brand');
  if (t.includes('identidade') || t.includes('voz_visual')) out.push('emitters');
  if (t.includes('frente') || t.includes('oferta')) out.push('fronts');
  if (t.includes('publico') || t.includes('frente')) out.push('audiences');
  return [...out, 'profiles'];
}

export function setupSteps(s: SetupSession): SetupStep[] {
  const all: SetupStep[] = ['targets', 'conversation', 'materials', 'understanding', 'profiles', 'editorials', 'calibration', 'activate', 'done'];
  return all.filter((x) => !(x === 'targets' && (s.mode === 'setup' || s.mode === 'add_front'))
    && !(x === 'understanding' && !blocksFor(s.mode, s.targets).some((b) => b !== 'profiles')));
}

// Retomada de sessões anteriores à etapa editorial: não altera nem descarta seus dados.
export function resumedStep(s: SetupSession): SetupStep {
  if (s.status === 'done') return 'done';
  if (['calibration', 'activate'].includes(s.step) && s.proposals.editorials?.status !== 'accepted') return 'editorials';
  return setupSteps(s).includes(s.step) ? s.step : setupSteps(s)[0];
}

export function calibrationProfiles(s: SetupSession, draft: Draft) {
  return draft.profiles.filter((p) => p.status !== 'archived' && (s.mode !== 'recalibrate' || s.target_profile_ids.includes(p.id) || p.draft));
}

// Permite selecionar existentes sem IA, mantendo curadoria explícita por sessão.
export function existingEditorialProposal(draft: Draft, s: SetupSession): BlockProposal {
  const fronts = new Set(calibrationProfiles(s, draft).map((p) => p.front_id));
  return { status: 'proposed', contract_version: 2, summary: 'Selecione as editorias que fazem sentido para este perfil. As demais continuam no cadastro.',
    items: draft.editorials.filter((e) => !e.front_id || fronts.has(e.front_id)).map((e) => ({ ...e, ref: e.id, action: 'keep', origin: 'legacy', selected: true })) };
}

export function consolidateProfile(s: SetupSession, draft: Draft, profileRef: string, emitterRef: string): BlockProposal {
  const profile = draft.profiles.find((p) => p.id === profileRef);
  const emitter = draft.emitters.find((e) => e.id === emitterRef && e.kind === 'institutional');
  if (!profile || !emitter || (s.mode === 'recalibrate' && !s.target_profile_ids.includes(profileRef))) throw new Error('Escolha um perfil desta sessão e um emissor institucional.');
  const existing = s.proposals.profiles?.items ?? [];
  const peers = draft.profiles.filter((p) => p.id !== profileRef && p.front_id === profile.front_id && p.status === 'draft' && !p.is_default);
  const institutional = existing.find((i) => peers.some((p) => p.id === i.ref) && i.emitter_ref === emitterRef);
  const authorial = draft.emitters.find((e) => e.id === profile.emitter_id && e.kind === 'person');
  const base = existing.find((i) => i.ref === profileRef);
  const merged: ProposalItem = { ...base, ...(institutional ? { positioning: institutional.positioning, expression: institutional.expression } : {}),
    ref: profileRef, action: 'update', origin: 'declared', name: draft.fronts.find((f) => f.id === profile.front_id)?.name ?? profile.name,
    emitter_ref: emitterRef, front_ref: profile.front_id, primary_audience_ref: profile.primary_audience_id, secondary_audience_refs: profile.secondary_audience_ids, priority_audience_refs: profile.priority_audience_ids ?? undefined, status: 'active',
    narration_policy: { authorial_emitter_ref: authorial?.id ?? (profile.narration_policy as { authorial_emitter_ref?: string } | undefined)?.authorial_emitter_ref ?? null, authorial_editorial_refs: [] },
    why: 'Um perfil operacional da frente, com voz institucional padrão. A exceção autoral será vinculada às editorias escolhidas.',
    changes: ['Voz institucional como padrão; perfil e identificador preservados.', 'Rascunhos redundantes serão arquivados somente se não possuírem vínculos.'] };
  const items = existing.filter((i) => i.ref !== profileRef && !peers.some((p) => p.id === i.ref));
  return { status: 'proposed', summary: 'Revisar a consolidação antes de aceitar. Histórico e perfis de outras frentes são preservados.',
    items: [...items, merged, ...peers.map((p): ProposalItem => ({ ref: p.id, action: 'archive', origin: 'declared', name: p.name, consolidate_into: profileRef, why: 'Rascunho redundante desta frente; arquivamento condicionado à ausência de vínculos.' }))] };
}
