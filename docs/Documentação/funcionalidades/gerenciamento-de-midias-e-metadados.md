# Gerenciamento de Mídias e Metadados

## 1. Objetivo

Definir como o Atomix permite identificar, corrigir, personalizar e organizar as informações de filmes e séries da biblioteca.

O sistema deve oferecer ferramentas manuais para situações em que a identificação automática não encontre a obra correta, além de permitir a edição de imagens, metadados e tags personalizadas.

Esta especificação descreve o comportamento esperado da funcionalidade. Ela não autoriza alterações no código do projeto por si só.

## 2. Menu de contexto da mídia

Ao clicar com o botão direito em um filme ou série da biblioteca, o Atomix deverá exibir um menu contextual com ações relacionadas à mídia selecionada.

Ações iniciais:

- **Identificar mídia:** localizar manualmente o filme ou a série em uma fonte de metadados.
- **Editar imagens:** pesquisar, visualizar e selecionar imagens para a mídia.
- **Editar metadados:** alterar manualmente as informações da obra.
- **Gerenciar tags:** adicionar e remover tags personalizadas.
- **Atualizar metadados:** buscar novamente informações na fonte de dados configurada.
- **Abrir detalhes:** acessar a página de detalhes da mídia.

O menu poderá receber outras ações no futuro.

Em dispositivos sem botão direito, como celulares e controles de TV, as mesmas ações deverão estar disponíveis por uma alternativa apropriada à interface, como um botão de três pontos.

## 3. Identificação manual

### 3.1. Objetivo

A identificação manual permite associar um arquivo local à obra correta quando o Atomix não conseguir identificá-lo automaticamente ou quando a identificação encontrada estiver incorreta.

A ação deverá estar disponível mesmo quando a mídia não tiver pôster, sinopse ou outros metadados.

### 3.2. Janela de identificação

Ao selecionar **Identificar mídia**, o Atomix deverá abrir uma janela modal com os seguintes campos:

- **Nome:** título do filme ou da série.
- **Ano:** ano de lançamento, opcional.
- **ID do TMDB:** identificador específico da obra, opcional.

A janela deverá incluir:

- Botão **Buscar**.
- Área para exibição dos resultados.
- Indicador de carregamento durante a busca.
- Mensagens claras para erros e ausência de resultados.
- Ação para cancelar e fechar a janela.

Para uma busca por nome, o título será obrigatório. Para uma busca pelo ID do TMDB, o ID será suficiente.

### 3.3. Regras de busca

**Busca pelo nome**

O Atomix deverá consultar o TMDB e apresentar os resultados relevantes para o título informado. Quando houver obras com títulos iguais ou semelhantes, o usuário deverá poder escolher a correta.

**Busca pelo nome e ano**

O ano deverá ser utilizado como critério adicional para restringir ou priorizar os resultados. O sistema não deverá assumir que o ano, sozinho, garante a identificação correta.

**Busca pelo ID do TMDB**

Quando o usuário informar um ID do TMDB, o Atomix deverá consultar diretamente a obra correspondente. Não será necessário preencher nome ou ano.

Se o ID for inválido ou não corresponder a uma obra disponível, o sistema deverá informar isso sem alterar a mídia local.

### 3.4. Resultados da busca

Cada resultado deverá apresentar, quando disponível:

- Pôster.
- Título de exibição.
- Título original.
- Ano de lançamento.
- Tipo de mídia (filme ou série).
- ID do TMDB.

O usuário deverá conseguir selecionar um resultado e confirmar a identificação.

### 3.5. Confirmação da identificação

Após a confirmação, o Atomix deverá:

1. Associar a mídia local à obra selecionada.
2. Salvar o identificador externo, incluindo o ID do TMDB.
3. Buscar e preencher os metadados disponíveis conforme as regras de atualização.
4. Obter as imagens disponíveis, respeitando as preferências e regras de armazenamento.
5. Atualizar a apresentação da mídia na biblioteca.

A identificação não deverá excluir, mover, renomear ou substituir o arquivo de vídeo. Ela altera a associação entre o arquivo e os dados da obra.

Se a identificação for alterada posteriormente, o sistema deverá preservar o arquivo original e informar claramente quais dados serão atualizados.

## 4. Edição de imagens

### 4.1. Objetivo

Permitir que o usuário escolha manualmente as imagens usadas para representar um filme, uma série, uma temporada ou um episódio.

A ação **Editar imagens** deverá abrir uma janela modal própria, separada da identificação e da edição de metadados.

### 4.2. Tipos de imagem

O sistema deverá oferecer os tipos de imagem compatíveis com a mídia e com as fontes disponíveis, incluindo:

- **Pôster:** arte vertical usada em cards e páginas de detalhes.
- **Logo:** logotipo da obra, preferencialmente com fundo transparente.
- **Plano de fundo:** imagem horizontal usada no fundo da página de detalhes.
- **Imagem horizontal:** arte horizontal para cards e prateleiras.
- **Imagem de título:** arte com o nome da obra, quando disponível.
- **Imagem de temporada:** imagem específica de uma temporada de série.
- **Imagem de episódio:** imagem específica de um episódio.
- **Imagem de elenco:** retratos de integrantes do elenco, quando suportados pela fonte.

A disponibilidade dos tipos dependerá da obra e das imagens fornecidas pela fonte de dados.

### 4.3. Busca e seleção de imagens

O fluxo esperado é:

1. O usuário escolhe o tipo de imagem que deseja alterar.
2. Seleciona **Buscar imagens**.
3. O Atomix consulta as imagens disponíveis para a obra identificada.
4. O sistema exibe uma galeria de miniaturas.
5. Quando disponíveis, as opções apresentam informações como idioma, proporção e origem.
6. O usuário seleciona uma imagem e visualiza uma prévia.
7. O usuário confirma a escolha.
8. O Atomix salva a seleção e atualiza a interface.

O sistema deverá indicar carregamento, ausência de resultados e falhas de consulta.

### 4.4. Imagens personalizadas

Quando viável, o usuário também deverá poder selecionar uma imagem do próprio dispositivo ou de um caminho acessível ao servidor.

A imagem deverá ser validada antes de ser aceita, considerando formato, tamanho e segurança.

### 4.5. Independência entre imagens

Alterar um tipo de imagem não deverá substituir automaticamente os demais. Por exemplo, escolher um novo pôster não deverá alterar o logo nem o plano de fundo.

A seleção confirmada deverá persistir após reiniciar o Atomix.

O armazenamento deverá respeitar a estratégia geral de imagens do projeto: uso de imagens existentes na pasta da mídia quando aplicável, armazenamento local ou cache, conforme as regras definidas para a biblioteca. O sistema deverá evitar downloads duplicados desnecessários.

## 5. Edição de metadados

### 5.1. Objetivo

Permitir que o usuário corrija ou personalize manualmente as informações de uma mídia, independentemente dos dados importados do TMDB.

A ação **Editar metadados** deverá abrir uma janela ou página organizada por seções, evitando apresentar todos os campos em um único formulário excessivamente longo.

### 5.2. Informações básicas

Campos previstos:

- Título de exibição.
- Título original.
- Títulos alternativos, quando aplicável.
- Sinopse.
- Ano de lançamento.
- Data de lançamento.
- Tipo de mídia.
- Duração.

### 5.3. Classificação e informações adicionais

Campos previstos, conforme o tipo de mídia e os dados disponíveis:

- Avaliação.
- Classificação indicativa.
- Gêneros.
- Idioma original.
- País ou países de origem.
- Estúdio ou produtora.

### 5.4. Créditos e identificadores

Campos previstos:

- Diretor.
- Elenco.
- Roteiristas.
- ID do TMDB.
- Outros identificadores externos, quando houver suporte.

As informações que dependam de entidades relacionadas, como elenco e direção, deverão ser representadas de maneira consistente com o modelo de dados do Atomix.

### 5.5. Salvamento e validação

A edição deverá incluir ações explícitas para salvar ou cancelar.

Antes de salvar, o Atomix deverá validar os campos aplicáveis e apresentar mensagens compreensíveis quando houver valores inválidos.

Depois de salvar, as informações atualizadas deverão ser exibidas na biblioteca e permanecer persistidas após reiniciar o aplicativo.

## 6. Tags personalizadas

### 6.1. Objetivo

Permitir que o usuário crie etiquetas próprias para organizar e localizar filmes e séries de acordo com seus critérios pessoais.

Exemplos de tags:

- Assistir depois.
- Rever.
- Favoritos pessoais.
- Filmes cult.
- Clássicos.
- Assistir com amigos.

Esses exemplos são ilustrativos. O usuário deverá poder criar tags com nomes próprios.

### 6.2. Operações disponíveis

O sistema deverá permitir:

- Adicionar uma ou mais tags a uma mídia.
- Remover tags individualmente.
- Reutilizar tags já existentes.
- Criar novas tags durante a edição da mídia.
- Pesquisar e filtrar a biblioteca por tags.
- Utilizar tags como critérios de filtros e prateleiras.
- Preservar as tags durante atualizações de metadados externos.

### 6.3. Tags e gêneros

Tags personalizadas deverão ser distintas dos gêneros importados de fontes externas.

Por exemplo, **Ação** pode ser um gênero da obra, enquanto **Assistir com amigos** pode ser uma tag pessoal. Ambos podem ser usados para organização e filtros, mas devem permanecer conceitualmente separados.

A implementação deverá evitar a criação involuntária de várias tags duplicadas por diferenças triviais de espaços ou capitalização, sem impedir que o usuário escolha como a tag será exibida.

## 7. Atualização de metadados

A ação **Atualizar metadados** deverá buscar informações novamente na fonte configurada para a mídia já identificada.

A atualização de metadados é diferente da identificação manual:

- **Identificar mídia:** determina qual obra corresponde ao arquivo local.
- **Atualizar metadados:** atualiza os dados da obra já associada ao arquivo.

Uma atualização não deverá desfazer uma identificação manual válida.

### 7.1. Proteção das alterações manuais

O Atomix deverá distinguir os dados importados dos campos editados manualmente pelo usuário.

Uma atualização automática não deverá sobrescrever silenciosamente alterações manuais. O sistema deverá seguir uma política clara, permitindo preservar os campos protegidos e, quando necessário, oferecer uma forma de revisar ou substituir esses valores.

As regras deverão ser consistentes para títulos, sinopses, avaliações, imagens e demais campos editáveis.

## 8. Persistência e integridade dos arquivos

As operações desta funcionalidade deverão obedecer às seguintes regras:

- Alterações confirmadas devem permanecer salvas após reiniciar o Atomix.
- A falha na busca externa não deve apagar os dados já existentes.
- A falha ao carregar uma imagem não deve deixar a mídia sem sua imagem anterior, caso exista.
- Alterar identificação, imagens, metadados ou tags não deve modificar o conteúdo do vídeo.
- Nenhum arquivo deverá ser excluído, movido ou renomeado como efeito colateral dessas operações.
- A substituição de dados deverá ocorrer de maneira controlada, evitando estados parcialmente atualizados.
- O usuário deverá receber feedback claro sobre sucesso, falha e operações em andamento.

## 9. Fonte de dados e integração

O TMDB será a fonte inicial para identificação, metadados e busca de imagens.

A arquitetura deverá evitar acoplar toda a funcionalidade diretamente a uma única fonte, permitindo considerar outros provedores futuramente.

A integração deverá respeitar os requisitos de autenticação, limites de requisição, atribuição e demais condições aplicáveis ao provedor utilizado. Credenciais reais não deverão ser armazenadas em arquivos versionados.

## 10. Estados e mensagens da interface

As janelas e operações deverão prever, no mínimo:

- Estado inicial, antes da busca.
- Busca em andamento.
- Resultados encontrados.
- Nenhum resultado encontrado.
- Erro de conexão ou resposta da fonte externa.
- ID inválido ou obra indisponível.
- Imagem em carregamento.
- Falha ao carregar imagens.
- Alterações pendentes.
- Salvamento em andamento.
- Salvamento concluído.
- Falha ao salvar.

Mensagens de erro deverão explicar o problema em linguagem simples e, quando possível, indicar como tentar novamente.

## 11. Acessibilidade e experiência de uso

- As janelas modais deverão ter títulos claros e ações de fechar, cancelar e confirmar.
- Os campos deverão ter rótulos visíveis.
- A navegação por teclado deverá funcionar nos formulários e resultados.
- O foco deverá permanecer gerenciado corretamente ao abrir e fechar modais.
- As galerias de imagens deverão permitir distinguir e selecionar opções com clareza.
- A interface deverá manter o padrão visual do Atomix e adaptar-se a telas menores.
- Ações importantes não deverão depender exclusivamente do botão direito.

## 12. Critérios de aceitação

A funcionalidade será considerada atendida quando:

1. O usuário conseguir abrir o menu contextual de uma mídia.
2. For possível identificar uma obra por nome, por nome e ano ou diretamente pelo ID do TMDB.
3. Resultados ambíguos forem apresentados para escolha, sem associação automática indevida.
4. A confirmação de identificação atualizar a associação e os metadados sem alterar o arquivo de vídeo.
5. O usuário conseguir buscar e selecionar imagens por tipo.
6. Alterar uma imagem não modificar os outros tipos de imagem.
7. O usuário conseguir editar manualmente os metadados previstos.
8. O usuário conseguir criar, adicionar, remover e reutilizar tags personalizadas.
9. Tags puderem ser usadas futuramente em buscas, filtros e prateleiras.
10. Atualizações externas respeitarem as alterações manuais conforme a política definida.
11. As mudanças confirmadas persistirem após reiniciar o Atomix.
12. Erros e ausência de resultados forem comunicados sem perda dos dados existentes.
13. As operações não moverem, renomearem ou excluírem arquivos de mídia.

## 13. Fora do escopo desta especificação

Este documento define o comportamento funcional, mas não determina por si só:

- A implementação técnica detalhada das telas.
- Alterações no banco de dados ou migrações específicas.
- A implementação de novos provedores além do TMDB.
- A edição física dos arquivos de vídeo.
- O fluxo completo de varredura e identificação automática da biblioteca.
- A implementação de funcionalidades ainda não descritas neste documento.

Esses pontos deverão ser definidos em especificações próprias ou durante o planejamento da implementação, sem contrariar as regras estabelecidas aqui.
