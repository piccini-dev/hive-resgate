// "Voltar para revisão" (pedido do Marcos, 11/12): o caminho único para mudar uma peça já aprovada ou agendada.
import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { reopenForReview } from '@/lib/scheduling';
import { userMessage } from '@/lib/errors';
import { usePostStore } from '@/store/postStore';
import type { UserPost } from '@/types';

export function ReopenForReview({ post, disabled, onReopened }: { post: UserPost; disabled?: boolean; onReopened: (rootId: string) => void }) {
  const [busy, setBusy] = useState(false);
  const refreshOne = usePostStore((s) => s.refreshOne);
  if (!['approved', 'scheduled'].includes(post.status)) return null;
  async function reopen() {
    if (!window.confirm('Voltar esta peça para revisão?\n\nSe ela estiver na agenda, o agendamento é desfeito em todas as contas. Depois de aprovar de novo, você confirma as contas e a data.')) return;
    setBusy(true);
    try {
      const root = await reopenForReview(post);
      // A original e a cópia mudaram juntas: as duas são relidas antes de a tela seguir.
      await Promise.all([...new Set([root, post.id])].map(refreshOne));
      toast.success('A peça voltou para revisão. Edite e aprove de novo quando estiver pronta.');
      onReopened(root);
    } catch (e) { toast.error(userMessage(e, 'Não foi possível voltar a peça para revisão.')); }
    finally { setBusy(false); }
  }
  return (
    <Button variant="outline" size="sm" disabled={disabled || busy} onClick={() => void reopen()} data-testid="reopen-for-review">
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />} Voltar para revisão
    </Button>
  );
}
