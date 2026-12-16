// Ordem estável com chave única é obrigatória na consulta do chamador.
export async function collectStock<T>(read: (offset: number, size: number) => Promise<T[]>): Promise<T[]> {
  const rows: T[] = [];
  const size = 500;
  for (;;) {
    const page = await read(rows.length, size);
    rows.push(...page);
    if (page.length < size) return rows;
  }
}
