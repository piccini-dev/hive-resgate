# Biblioteca Viva · Seleção editorial em leitura · #200

## Para o produtor

O piloto parte da editoria e procura passagens verificáveis. Uma única frase pode ser uma oportunidade mesmo sem conteúdo-mãe compatível. Cada sugestão mantém a origem e o que precisa ser conferido. A campanha atual, a agenda e os vínculos ficam intactos.

## Operação restrita

A consulta BIBLIOTECA-PILOTO.sql é para uma sessão administrativa autorizada. Nunca expor como RPC, executar a partir do navegador ou tratar parâmetros de sessão como identidade autenticada. O resultado contém trechos privados. Não registrar textos em logs, issues ou commits.

Na transação de leitura, selecionar o dono e o perfil com os parâmetros locais hive.owner e hive.profile. Opcionalmente definir hive.campaign para o objetivo da campanha e foco inicial, hive.editorial para um slug específico e hive.work para o identificador textual exato da obra na metainformação book. Usar os parâmetros somente dentro da transação. Executar a consulta e encerrar a transação. Perfil ou campanha incompatíveis, ausência de escopo ou obra indisponível devem devolver zero linhas.

## O que a simulação verifica

1. Conta, associação à marca, perfil ativo, frente, seleção de editorias e acesso às bases. Incluir editorias em calibração com indicação explícita da situação. Uma editoria desconhecida fica sem material até ganhar um contrato.
2. Reservas, produções, bloqueios, fontes em revisão e documentos arquivados ficam de fora. A passagem precisa existir no trecho original. Para o piloto, material livre com menos de 20 caracteres ou sem localização verificável fica de fora. Conteúdos derivados sem trecho direto exigem resolução de evidência numa próxima etapa.
3. Classificar a finalidade pelo documento e pelo trecho. Livro precisa de obra e parte. Um resumo não substitui uma passagem. Separar caso, depoimento, narrativa, artigo, aula, palestra e podcast. Não inferir autoria nem licença da categoria de importação. Exigir um indício de ação no próprio relato para editorias de intervenção.
4. Priorizar sinais do objetivo e da editoria, alternar origens, comparar com até 120 registros recentes do perfil. Histórico sem perfil em marca única só sinaliza coincidência textual. A mesma passagem normalizada ocupa no máximo uma vaga por simulação. A amostra usa até três alternativas por editoria e não determina a frequência de posts.
5. Para cada sugestão conservar obra, parte, documento, trecho, descoberta e, quando houver, base e versão. Sugerir no máximo duas bases acessíveis por similaridade de vetores de trechos diferentes e ao menos dois termos discriminantes. As hipóteses de associação não alteram dados. Manter oportunidades sem associação. Conferir locutor, autorização para uso, anonimização e contexto antes de qualquer uso.

## Verificações repetíveis

Para conferir a distribuição, substituir apenas a consulta final a partir de “select slug,curation_status,pick,origin” pelo conteúdo de BIBLIOTECA-PILOTO-CHECK.sql. Manter a definição de report e seu parêntese de fechamento. O relatório só pode ser calculado dentro do escopo autorizado. Repetir por perfil com e sem campanha e restringir a uma obra. Não misturar contagens de escopos nem somar seus conjuntos como se fossem únicos.

- Perfil com acesso a livro e duas obras configuradas separadamente → cada recorte de livro pertence à obra selecionada.
- Obra ausente, editoria fora do perfil e campanha alheia → resultado vazio.
- Sem origem, sem localizador ou já reservado → nunca selecionar.
- Mesmo trecho em duas editorias → uma seleção no lote.
- Nenhuma ação comprovável na passagem → não apresentar como intervenção no piloto.
- Nenhuma base adequada → preservar a oportunidade sem inventar um vínculo.

## Limites e integração futura

O piloto usa regras linguísticas e contratos locais por slug, sujeitos a falsos positivos e omissões. A comparação de títulos e legendas não mede toda repetição de argumento nem o desempenho. A busca em lote ainda não atende ao tempo de resposta da produção. Antes de ativar, guardar políticas versionadas por ID de editoria, incluindo obra ou oferta permitida e permissões de uso. Recuperar contexto adjacente para verificar ação, resultado e quem falou. Usar histórico canônico que inclui as unidades de carrossel.

A rotina approve_cycle_production exige que o content_id do recorte seja o da base da peça. Não enviar descobertas sem vínculo ao fluxo atual. Modelar uma referência editorial independente, com versão da evidência e reserva por descoberta. Exigir uma única reserva concorrente e conferir novamente escopo, autorização e atualidade no momento da aprovação. O histórico deve manter base e versão quando houver, além da passagem efetivamente usada. Não criar uma base genérica nem uma base por post. Preservar as referências existentes e a reversão sem excluir o histórico.
