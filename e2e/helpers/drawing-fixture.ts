/** Desenhos sintéticos do M03, no contrato que a IA devolve: cada um organiza a ideia de um jeito. */
export const DRAWINGS: Array<{ title: string; highlight?: string; raw: Record<string, unknown> }> = [
  { title: 'Quanto mais o líder revisa, menos o time decide.', highlight: 'menos o time decide', raw: {
    estrutura: 'duas curvas que se cruzam: a revisão sobe enquanto a iniciativa desce', fundo: 'claro', titulo: { x: 9, y: 10, w: 72, h: 24, alinhar: 'esquerda' },
    elementos: [
      { tipo: 'caminho', id: 'eixo', pontos: [[10, 92], [90, 92]], estilo: 'suave', seta: true },
      { tipo: 'caminho', id: 'revisao', pontos: [[12, 86], [35, 80], [60, 62], [84, 50]], curva: true, estilo: 'cheio' },
      { tipo: 'caminho', id: 'iniciativa', pontos: [[12, 50], [35, 56], [60, 74], [84, 86]], curva: true, estilo: 'destaque' },
      { tipo: 'texto', x: 62, y: 43, w: 30, alinhar: 'direita', papel: 'nome', texto: 'Revisão do líder' },
      { tipo: 'texto', x: 10, y: 43, w: 34, alinhar: 'esquerda', papel: 'nome', texto: 'Iniciativa do time' },
      { tipo: 'texto', x: 62, y: 95, w: 28, alinhar: 'direita', papel: 'apoio', texto: 'tempo' },
    ] } },
  { title: 'O resultado aparece. O que sustenta o resultado, não.', raw: {
    estrutura: 'uma linha separa o que aparece de uma base larga em blocos', fundo: 'escuro', titulo: { x: 12, y: 9, w: 76, h: 22, alinhar: 'centro' },
    elementos: [
      { tipo: 'retangulo', id: 'resultado', x: 38, y: 40, w: 24, h: 12, canto: 1, estilo: 'destaque', texto: 'Resultado' },
      { tipo: 'caminho', id: 'linha', pontos: [[6, 56], [94, 56]], estilo: 'contorno', tracejado: true },
      { tipo: 'retangulo', id: 'acordos', x: 24, y: 60, w: 52, h: 12, canto: 1, estilo: 'contorno', texto: 'Acordos claros' },
      { tipo: 'retangulo', id: 'confianca', x: 10, y: 74, w: 80, h: 14, canto: 1, estilo: 'cheio', texto: 'Confiança' },
      { tipo: 'texto', x: 15, y: 94, w: 70, alinhar: 'centro', papel: 'fecho', texto: 'Quem só mede o topo não vê a base ceder.' },
    ] } },
  { title: 'Cada área protege a sua meta. O cliente atravessa todas.', highlight: 'O cliente', raw: {
    estrutura: 'três faixas separadas cortadas por um único percurso', fundo: 'claro', titulo: { x: 10, y: 79, w: 80, h: 20, alinhar: 'esquerda' },
    elementos: [
      { tipo: 'retangulo', id: 'vendas', x: 8, y: 10, w: 24, h: 62, canto: 2, estilo: 'suave' },
      { tipo: 'retangulo', id: 'operacao', x: 38, y: 10, w: 24, h: 62, canto: 2, estilo: 'suave' },
      { tipo: 'retangulo', id: 'suporte', x: 68, y: 10, w: 24, h: 62, canto: 2, estilo: 'suave' },
      { tipo: 'texto', x: 10, y: 14, w: 20, alinhar: 'centro', papel: 'nome', texto: 'Vendas' },
      { tipo: 'texto', x: 40, y: 14, w: 20, alinhar: 'centro', papel: 'nome', texto: 'Operação' },
      { tipo: 'texto', x: 70, y: 14, w: 20, alinhar: 'centro', papel: 'nome', texto: 'Suporte' },
      { tipo: 'caminho', id: 'percurso', pontos: [[6, 56], [28, 40], [50, 52], [72, 34], [94, 44]], curva: true, seta: true, estilo: 'destaque' },
      { tipo: 'texto', x: 40, y: 62, w: 20, alinhar: 'centro', papel: 'apoio', texto: 'cliente' },
    ] } },
  { title: 'Pressão gera atalho, atalho gera retrabalho.', raw: {
    estrutura: 'uma passagem com retorno que volta ao início', fundo: 'claro', titulo: { x: 14, y: 9, w: 72, h: 20, alinhar: 'centro' },
    elementos: [
      { tipo: 'circulo', id: 'pressao', x: 24, y: 48, r: 13, estilo: 'cheio', texto: 'Pressão' },
      { tipo: 'circulo', id: 'atalho', x: 76, y: 48, r: 13, estilo: 'contorno', texto: 'Atalho' },
      { tipo: 'circulo', id: 'retrabalho', x: 50, y: 84, r: 15, estilo: 'destaque', texto: 'Retrabalho' },
      { tipo: 'ligacao', de: 'pressao', para: 'atalho', seta: 'fim' },
      { tipo: 'ligacao', de: 'atalho', para: 'retrabalho', seta: 'fim', curva: -0.5 },
      { tipo: 'ligacao', de: 'retrabalho', para: 'pressao', seta: 'fim', curva: -0.5, destaque: true },
    ] } },
];
