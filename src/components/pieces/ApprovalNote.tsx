import { Textarea } from '@/components/ui/textarea';

// Campo opcional ao lado da aprovação (pedido do Marcos, 10/12). Quem aprova chama sendApprovalNote.
export function ApprovalNote({value,onChange,disabled}:{value:string;onChange:(v:string)=>void;disabled?:boolean}) {
  return <label className="block max-w-xl space-y-1 text-sm" data-testid="approval-note">
    Comente sobre este post <span className="text-muted-foreground">(opcional)</span>
    <Textarea aria-label="Comentário sobre este post" rows={2} maxLength={1000} placeholder="O que ficou bom e o que pode melhorar nos próximos." value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}/>
    <span className="block text-xs text-muted-foreground">Ao aprovar, a Hive transforma o comentário em lição para os próximos posts. Você revê as lições em Coach.</span>
  </label>;
}
