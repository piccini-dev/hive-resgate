// /posts/:id de carrossel e Stories: a mesma revisão da produção, alcançável pela Agenda e pela lista de conteúdos.
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PlatformBadge } from '@/components/shared/PlatformBadge';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { ScheduledPackageCard } from '@/components/publication/ScheduledPackageCard';
import { SequenceWorkspace } from '@/components/sequence/SequenceWorkspace';
import { publishErrorIsCurrent } from '@/lib/campaign/home';
import { useBack } from '@/lib/navigation';
import { afterApproval, deliveryRoot } from '@/lib/publicationDefaults';
import { usePostStore } from '@/store/postStore';
import type { UserPost } from '@/types';

export function SequencePost({ post }: { post: UserPost }) {
  const navigate = useNavigate();
  const { applyServer, refreshOne } = usePostStore();
  const back = useBack(`/pipeline?focus=${post.id}`);
  const root = deliveryRoot(post), isCopy = root !== post.id;
  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 lg:p-8" data-testid="sequence-post">
      <header className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={back.go}><ArrowLeft className="h-4 w-4" /> {back.label}</Button>
        <h1 className="min-w-0 flex-1 basis-64 font-display text-xl font-bold">{(post.carousel_text?.quote as string | undefined) || post.title}</h1>
        <PlatformBadge platform={post.platform} />
        <StatusBadge status={post.status} />
      </header>
      {publishErrorIsCurrent(post) && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">Última tentativa falhou: {post.publish_error}</p>}
      <ScheduledPackageCard post={post} onChanged={(p) => { if (p) applyServer(p); else void refreshOne(post.id); }} />
      {isCopy && (
        <p className="rounded-lg border bg-card p-3 text-sm" data-testid="sequence-copy">
          Esta é a entrega da peça em outra conta. Para mudar o conteúdo, <Link className="font-medium underline underline-offset-2" to={`/posts/${root}`} state={{ from: back.to }}>abra a peça original</Link>; a mudança vale para todas as contas.
        </p>
      )}
      {/* Cópia fora da agenda não é editada aqui: ela é refeita a partir da original. */}
      {(!isCopy || ['scheduled', 'published'].includes(post.status)) && (
        <SequenceWorkspace piece={post} onChange={applyServer} onApproved={(p) => { applyServer(p); navigate(afterApproval(p)); }} />
      )}
    </div>
  );
}
