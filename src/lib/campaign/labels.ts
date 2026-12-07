import type { CampaignStatus, CycleStatus, ContentStatus, IdeaStatus } from '@/types';

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  draft: 'Rascunho', active: 'Ativa', paused: 'Pausada', ended: 'Encerrada',
};

export const CYCLE_STATUS_LABELS: Record<CycleStatus, string> = {
  not_started: 'Ainda não iniciado',
  planned: 'Planejamento confirmado',
  pauta_ready: 'Pauta pronta para revisão',
  pauta_approved: 'Pauta aprovada',
  developing: 'Validando conteúdos',
  producing: 'Produção visual',
  ready: 'Pronto para programação',
  done: 'Concluído',
};

export const IDEA_STATUS_LABELS: Record<IdeaStatus, string> = {
  backlog: 'Backlog', proposed: 'Proposta', approved: 'Aprovada', discarded: 'Descartada', developed: 'Desenvolvida',
};

export const CONTENT_STATUS_LABELS: Record<ContentStatus, string> = {
  developing: 'Em desenvolvimento', pending_validation: 'Aguardando validação', validated: 'Validado', discarded: 'Descartado',
};

// Redes da campanha: lista vazia = a Hive escolhe a rede e o formato de cada post.
export type NetworkChoice = 'auto' | 'instagram' | 'linkedin' | 'both';
export const NETWORK_CHOICES: Array<{ key: NetworkChoice; title: string; networks: Array<'instagram' | 'linkedin'> }> = [
  { key: 'auto', title: 'A Hive escolhe', networks: [] },
  { key: 'instagram', title: 'Só Instagram', networks: ['instagram'] },
  { key: 'linkedin', title: 'Só LinkedIn', networks: ['linkedin'] },
  { key: 'both', title: 'Instagram e LinkedIn', networks: ['instagram', 'linkedin'] },
];
export const networkChoice = (networks: unknown): NetworkChoice => {
  const n = Array.isArray(networks) ? networks : [];
  return n.length > 1 ? 'both' : n[0] === 'instagram' || n[0] === 'linkedin' ? n[0] : 'auto';
};
