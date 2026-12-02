import { Textarea } from '@/components/ui/textarea';

// Linha estratégica da campanha: o objetivo de cada semana (ou bloco de semanas), editável.
export function WeeklyLine({ blocks, onChange }: { blocks: Array<{ weeks: string; focus: string }>; onChange: (i: number, text: string) => void }) {
  return (
    <ol className="space-y-3" data-testid="weekly-line">
      {blocks.map((b, i) => {
        const label = `${b.weeks.includes('–') ? 'Semanas' : 'Semana'} ${b.weeks}`;
        return (
          <li key={b.weeks} className="grid gap-1.5 sm:grid-cols-[7.5rem_1fr] sm:items-start">
            <label htmlFor={`week-focus-${i}`} className="text-sm font-semibold sm:pt-2">{label}</label>
            <Textarea id={`week-focus-${i}`} rows={2} value={b.focus} placeholder="Objetivo desta semana" onChange={(e) => onChange(i, e.target.value)} />
          </li>
        );
      })}
    </ol>
  );
}
