# Auditoria da inteligência editorial — #169
Data: 17/12/2026. Base de código: main 5857234.

## Evidências anteriores à alteração (somente leitura)
- 16 conteúdos-mãe validados; 413 recortes livres, sendo 389 atribuídos ao perfil Academy e 24 Consulting na regra anterior. 3.262 descobertas ainda sem mãe. A consulta proposta para acesso por marca retornou os 16 para cada um dos dois perfis. Isto amplia acesso, não obriga usar todos nem modifica registros.
- No IG, 20 publicações maduras no recorte de 30 dias: 12 com curtidas registradas e todas com até 3. Ausência de métrica não significa zero.
- 587 registros publicados. Considerando perfil direto, snapshot ou campanha, 51 IG e 7 LinkedIn são atribuíveis ao perfil Academy; 33 e 2 respectivamente têm capturas maduras válidas (consulta de 3 dias). 529 publicações não possuem atribuição verificável de perfil. Nenhuma atribuída à Consulting nessa consulta.
- Em importações antigas há legenda/frase, mas nem sempre texto de mídias. Nenhuma inferência de fala ou OCR novo. Não há base suficiente para prometer aumento de interação ou conversão.

## Contrato do pacote
1. O acervo é da marca; perfil informa público, editorias e voz. Conceitos novos e bases legadas com marca verificável entram na mesma view. Legado sem identificação só entra se o produtor tiver uma única marca ativa. Conflito de marca não se resolve por adivinhação. Versões/adopções antigas preservadas; novas adoções de estoque passam pela mesma view. Ranking lexical pré-seleciona até 15 bases (3 vagas limitadas para exploração quando há mais candidatas), até 6 materiais sem quase-duplicata de título. A IA existente decide aderência no objetivo/voz; nenhum ranking lexical prova semântica.
2. O estoque e a escrita consultam histórico de contribuições disponíveis: legenda, frase, corpo de unidades, narração e subtítulos. Compara por marca e plataforma, com recuperação de textos relevantes em todo o conjunto elegível + janela recente + vizinhança semântica que já existia. Não bloqueia o território comum do produtor; juiz exige post real e argumento concreto. Não reindexa em massa a memória antiga. Outros fluxos legados do produto ficam para revisão global, não são reescritos nesta issue.
3. Aprendizado calculado a cada planejamento, sem promover lições para metodologia. Só perfil atribuível, conta, rede, formato, fonte e maturidade comparáveis; amostras mínimas independentes 3+3 para contraste, 5 para baseline. Medianas, não causalidade. Observações de contagem e taxa são distintas. Não usa a ausência como zero, não atribui legado à Academy/Consulting nem confunde curtida com conversão. O propósito de cada peça deve ligar objetivo, hipótese e contribuição. Feedback curado continua entrando no contexto existente.
4. Só o serviço existente de planejamento e julgamento utiliza a IA; a mudança não cria chamadas adicionais. Leituras extras são paginadas. Não roda síntese, backfill, publicação real ou testes pagos. O pacote modifica SQL somente por migration versionada com rollback.

## Validação
- Verificações sintéticas em Node: ranking, exploração, texto/atribuição e comparabilidade de métricas passaram. Casos também registrados em e2e/unit-editorial-intelligence.spec.ts.
- A consulta SQL da view foi avaliada como SELECT no catálogo real, sem DDL.
- Migration/rollback e adoção, com uma marca sintética distinta, foram incluídos no bootstrap local. Regressão não disparada antes do CI/build e da revisão integrada.
- A aprovação de mudança de produção não é implícita em um teste sintético. Conferir CI, bootstrap, regressão local integral no head exato e protocolos do orquestrador antes de qualquer implantação.
