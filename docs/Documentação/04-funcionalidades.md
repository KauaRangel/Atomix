# 04 — Funcionalidades

## 1. Objetivo

Este documento apresenta a visão geral das funcionalidades do Atomix, organizando os recursos existentes, planejados e desejados para a evolução da plataforma.

O objetivo é servir como um índice central de funcionalidades, permitindo compreender o que o sistema deverá oferecer e direcionando a criação de especificações mais detalhadas para cada recurso.

A inclusão de uma funcionalidade neste documento não significa que ela já esteja implementada.

---

## 2. Organização das funcionalidades

As funcionalidades do Atomix estão organizadas nos seguintes grupos:

1. Instalação e configuração inicial.
2. Usuários, autenticação e permissões.
3. Bibliotecas de mídia.
4. Catálogo e metadados.
5. Navegação e páginas personalizadas.
6. Prateleiras.
7. Descoberta e recomendações.
8. Hero e trailers.
9. Filtros visuais.
10. Páginas de detalhes.
11. Reprodução de mídia.
12. Gerenciamento de versões de mídia.
13. Favoritos e histórico.
14. Administração e monitoramento.
15. Funcionalidades adicionais futuras.

---

## 3. Instalação e configuração inicial

O Atomix deverá oferecer um processo de configuração inicial para preparar uma nova instalação.

### Funcionalidades previstas

- Criar a primeira conta administrativa.
- Configurar uma ou mais bibliotecas de mídia.
- Definir os caminhos das pastas que contêm os arquivos.
- Escolher os tipos de conteúdo de cada biblioteca.
- Criar as seções iniciais de navegação.
- Revisar as configurações antes de concluir.
- Salvar o progresso da configuração.
- Permitir retomar uma configuração interrompida.
- Impedir que o assistente inicial seja exibido novamente após a conclusão, salvo quando houver uma ação administrativa explícita que justifique isso.

O processo deverá validar as informações fornecidas e informar claramente quando alguma etapa exigir correção.

**Referência:** `03-experiencia-do-usuario.md`

---

## 4. Usuários, autenticação e permissões

O sistema deverá permitir que diferentes pessoas utilizem a mesma instalação do Atomix, respeitando suas contas e permissões.

### Funcionalidades previstas

- Cadastro de usuários.
- Login e logout.
- Recuperação de acesso, conforme a estratégia de autenticação definida.
- Solicitação de cadastro sujeita à aprovação administrativa.
- Notificação ao administrador quando houver uma nova solicitação.
- Aprovação ou rejeição de solicitações.
- Expiração automática de solicitações pendentes após um prazo definido.
- Gerenciamento de usuários pelo administrador.
- Definição de cargos e permissões.
- PIN de quatro dígitos por usuário, conforme as regras de segurança que forem definidas.
- Possibilidade de integração com autenticação externa, como uma conta Google, caso esse recurso seja adotado.

O servidor deverá validar as permissões e o estado da conta. A interface não poderá ser responsável, sozinha, por impedir acessos não autorizados.

O prazo de expiração das solicitações de cadastro ainda precisa ser definido.

**Referência:** `03-experiencia-do-usuario.md`

---

## 5. Bibliotecas de mídia

As bibliotecas representam os arquivos de mídia armazenados nos dispositivos ou servidores configurados pelo usuário.

### Funcionalidades previstas

- Criar e gerenciar múltiplas bibliotecas.
- Definir o nome, o tipo e os caminhos de cada biblioteca.
- Organizar filmes, séries, temporadas e episódios.
- Identificar arquivos de mídia durante a leitura das pastas.
- Atualizar a biblioteca quando novos arquivos forem adicionados.
- Detectar arquivos removidos ou modificados.
- Informar o progresso das tarefas de leitura e atualização.
- Identificar arquivos que não puderem ser reconhecidos.
- Permitir corrigir associações incorretas entre arquivos e títulos.
- Reconhecer nomes de arquivos com pontos, hífens, anos, resoluções e informações de lançamento.
- Priorizar imagens locais quando existirem.
- Armazenar imagens e arquivos auxiliares associados à mídia, conforme a estratégia definida.
- Comparar os arquivos locais com os metadados encontrados em fontes externas.

A atualização da biblioteca não deverá depender exclusivamente da disponibilidade de serviços externos de catálogo.

---

## 6. Catálogo e metadados

O catálogo organiza as informações sobre filmes, séries e outros conteúdos reconhecidos pelo Atomix.

### Funcionalidades previstas

- Consultar fontes externas de metadados.
- Associar arquivos locais aos títulos correspondentes.
- Obter sinopses, gêneros, ano de lançamento, duração e classificação indicativa.
- Obter avaliações e informações de elenco, direção e produção.
- Identificar temporadas e episódios de séries.
- Obter pôsteres, imagens de fundo, logos e imagens de episódios.
- Permitir corrigir associações incorretas.
- Manter informações disponíveis em cache quando apropriado.
- Tratar indisponibilidade de fontes externas sem interromper funcionalidades independentes.
- Respeitar os termos de uso e as limitações de cada serviço integrado.

O sistema deverá distinguir as informações do catálogo dos arquivos efetivamente disponíveis na biblioteca local.

Um título encontrado no catálogo não significa necessariamente que o usuário tenha o arquivo correspondente.

---

## 7. Navegação e páginas personalizadas

A navegação organiza as principais áreas da plataforma e permite que o usuário acesse diferentes tipos de conteúdo.

### Funcionalidades previstas

- Criar seções de navegação.
- Personalizar o nome de cada seção.
- Definir o tipo de conteúdo associado à seção.
- Ativar ou desativar seções.
- Alterar a ordem das seções.
- Associar uma página a cada seção.
- Configurar os componentes exibidos em cada página.
- Organizar a composição das páginas de acordo com as necessidades do usuário.
- Manter configurações independentes para áreas diferentes do sistema.

A barra de navegação superior deverá apresentar as seções disponíveis de maneira clara e consistente.

É importante distinguir os conceitos:

- **Seção de navegação:** item que permite acessar uma área do Atomix.
- **Página:** espaço de conteúdo associado a uma seção.
- **Componente:** elemento que compõe uma página.
- **Prateleira:** componente que organiza um conjunto de cards.

A indisponibilidade do catálogo não deverá impedir o acesso às configurações administrativas ou a outras áreas independentes dele.

**Referência:** `02-conceitos-fundamentais.md`

---

## 8. Sistema de prateleiras

As prateleiras são um dos principais recursos de organização e descoberta do Atomix.

Elas agrupam conteúdos de acordo com critérios definidos pelo usuário ou pelo próprio sistema.

### Funcionalidades previstas

- Criar prateleiras personalizadas.
- Definir nome.
- Escolher entre filmes, séries ou ambos.
- Selecionar categorias e gêneros.
- Aplicar filtros avançados.
- Definir fontes de informações utilizadas.
- Filtrar por ano, avaliação, classificação indicativa, atores, diretores, estúdios e premiações.
- Definir critérios de ordenação.
- Limitar a quantidade de itens exibidos.
- Ativar ou desativar prateleiras.
- Alterar a ordem das prateleiras por meio de organização visual.
- Personalizar o estilo dos cards.
- Criar prateleiras no formato Top 10.
- Atualizar automaticamente os conteúdos de acordo com os critérios definidos.
- Permitir prateleiras dinâmicas que acompanhem mudanças no catálogo e na biblioteca.
- Reduzir a repetição de conteúdos em áreas destinadas à descoberta.

### Exemplos de prateleiras

- Continue assistindo.
- Adicionados recentemente.
- Mais populares.
- Top 10 filmes.
- Top 10 séries.
- Filmes de ação.
- Animes populares.
- Conteúdos de determinado estúdio ou plataforma.
- Filmes premiados.
- Recomendados para você.
- Porque você assistiu a determinado título.
- Conteúdos ainda não assistidos.

O sistema deverá permitir combinar critérios para produzir prateleiras mais específicas.

A especificação detalhada do sistema de prateleiras será documentada separadamente.

---

## 9. Descoberta e recomendações

O Atomix deverá ajudar o usuário a encontrar conteúdos interessantes sem depender apenas da navegação manual pela biblioteca.

### Funcionalidades previstas

- Recomendar títulos de acordo com preferências e critérios definidos.
- Considerar gêneros, avaliações e popularidade.
- Destacar conteúdos ainda não assistidos.
- Recuperar títulos que possam ter sido esquecidos.
- Variar as recomendações para evitar resultados excessivamente repetitivos.
- Utilizar informações do histórico e dos favoritos quando apropriado.
- Oferecer alternativas de descoberta além dos títulos mais populares.
- Permitir a escolha aleatória de um conteúdo.

O sistema deverá buscar equilíbrio entre qualidade, afinidade com o usuário, variedade e descoberta de novidades.

O objetivo é reduzir a dificuldade de escolher o que assistir, sem transformar todas as páginas em listas repetitivas dos mesmos títulos.

---

## 10. Hero e trailers

O Hero é um componente de destaque que poderá apresentar conteúdos selecionados com imagens, informações e trailers.

### Funcionalidades previstas

- Exibir destaques em páginas como Início, Filmes, Séries e Animes.
- Apresentar informações do conteúdo em destaque.
- Reproduzir trailers como plano de fundo, quando suportado.
- Configurar a duração de cada destaque.
- Configurar o tempo e o comportamento das transições.
- Definir os tipos de conteúdo elegíveis.
- Aplicar critérios de gênero e outras preferências.
- Priorizar conteúdos disponíveis na biblioteca local, conforme as regras de seleção.
- Priorizar trailers dublados em português brasileiro quando essa opção estiver disponível.
- Manter um cache de até cinco trailers selecionados.
- Substituir um item do cache quando um novo trailer for incorporado, respeitando a estratégia de atualização definida.
- Configurar em quais páginas o Hero será exibido.

A seleção dos trailers deverá considerar a disponibilidade, a compatibilidade e as condições de uso da fonte utilizada.

O sistema deverá tratar a ausência de trailers sem comprometer a apresentação da página.

---

## 11. Filtros visuais

Os filtros visuais permitirão acessar conteúdos por meio de imagens, categorias e critérios específicos.

### Funcionalidades previstas

- Criar filtros personalizados.
- Definir nome e categoria.
- Associar uma imagem ou GIF ao filtro.
- Escolher entre formatos retangulares e circulares.
- Filtrar por plataformas de streaming.
- Filtrar por estúdios e produtoras.
- Filtrar por gêneros.
- Filtrar por premiações.
- Filtrar por personagens ou outras categorias compatíveis.
- Alterar a ordem de exibição.
- Ativar ou desativar filtros.
- Personalizar sua apresentação visual.

Os filtros deverão funcionar como atalhos de navegação e descoberta, permitindo que o usuário encontre grupos específicos de conteúdos.

---

## 12. Páginas de detalhes

Cada título poderá possuir uma página de detalhes com informações relevantes e ações disponíveis.

### Filmes

A página de um filme poderá apresentar:

- Título.
- Sinopse.
- Pôster e imagem de fundo.
- Ano de lançamento.
- Duração.
- Gêneros.
- Classificação indicativa.
- Avaliações.
- Elenco e direção.
- Trailer, quando disponível.
- Informações sobre a disponibilidade na biblioteca local.
- Ação para iniciar a reprodução.
- Acesso às informações técnicas do arquivo.

### Séries

A página de uma série poderá apresentar:

- Informações gerais da série.
- Sinopse, gêneros e classificação indicativa.
- Elenco e direção.
- Estado da série, como em andamento ou encerrada, quando a informação estiver disponível.
- Temporadas e episódios.
- Imagem e sinopse de cada episódio.
- Identificação dos episódios disponíveis na biblioteca.
- Identificação de temporadas ou episódios ausentes.
- Ação para iniciar ou continuar a reprodução.

Os episódios deverão ser apresentados em cards organizados, com imagens e informações adequadas, sem ocupar espaço excessivo.

As informações técnicas detalhadas deverão ficar separadas da apresentação principal, podendo ser acessadas por uma ação específica.

---

## 13. Reprodução de mídia

O player deverá permitir assistir aos conteúdos disponíveis na biblioteca com uma experiência consistente entre os clientes compatíveis.

### Funcionalidades previstas

- Iniciar a reprodução de filmes e episódios.
- Abrir o player em tela cheia ao iniciar a reprodução, respeitando as limitações e permissões do dispositivo ou navegador.
- Exibir controles de reprodução.
- Pausar e retomar.
- Avançar e retroceder.
- Controlar o volume.
- Selecionar faixas de áudio.
- Selecionar legendas.
- Exibir informações técnicas do arquivo.
- Registrar o progresso de reprodução.
- Retomar conteúdos do ponto em que foram interrompidos.
- Tratar erros de reprodução com mensagens compreensíveis.
- Informar quando um formato não for compatível com o cliente.
- Utilizar conversão ou transcodificação quando necessária e suportada pelo servidor.
- Apresentar corretamente a qualidade real da mídia.
- Adaptar a reprodução às capacidades do cliente e do servidor.
- Permitir pular aberturas e créditos de séries, quando houver marcações disponíveis.
- Permitir marcar momentos importantes de filmes e episódios.
- Possibilitar assistir em sincronia com outro usuário, como funcionalidade futura.

O suporte a formatos como MKV deverá considerar que o contêiner pode incluir diferentes codecs de vídeo, áudio e legendas. A compatibilidade dependerá do navegador ou cliente e da estratégia de reprodução adotada pelo servidor.

As informações técnicas exibidas deverão refletir as características reais do arquivo, evitando indicar uma resolução incorreta.

---

## 14. Gerenciamento de versões de mídia

O Atomix deverá permitir organizar diferentes versões do mesmo filme sem duplicar desnecessariamente sua apresentação no catálogo.

### Funcionalidades previstas

- Identificar arquivos que correspondam ao mesmo título.
- Agrupar versões do mesmo filme em um único card.
- Permitir escolher qual versão será reproduzida.
- Exibir diferenças relevantes entre versões.
- Considerar resolução, codecs, idiomas, legendas e outras informações disponíveis.
- Preservar os arquivos originais.
- Não excluir ou substituir arquivos automaticamente durante o agrupamento.

### Exemplo

Os arquivos:

- `hulk.1080p.mkv`
- `hulk.4k.mkv`

Poderão ser apresentados como versões de um mesmo filme, com a opção de escolher qual arquivo reproduzir.

A identificação deverá considerar metadados e nomes de arquivos, evitando agrupar títulos diferentes por engano.

---

## 15. Favoritos e histórico

O sistema deverá permitir que cada usuário mantenha uma relação com os conteúdos que acompanha e prefere.

### Funcionalidades previstas

- Marcar títulos como favoritos.
- Consultar uma lista de favoritos.
- Registrar o histórico de reprodução.
- Armazenar o progresso de filmes e episódios.
- Identificar conteúdos iniciados, concluídos ou ainda não assistidos.
- Continuar a reprodução de onde foi interrompida.
- Utilizar informações relevantes do histórico para recomendações, respeitando as configurações e permissões aplicáveis.

As informações pessoais de cada usuário deverão ser separadas conforme as regras de privacidade definidas para a plataforma.

---

## 16. Administração e monitoramento

A área administrativa deverá oferecer informações sobre o funcionamento do Atomix e ferramentas para gerenciar sua operação.

### Monitoramento

- Uso de CPU.
- Uso de memória.
- Armazenamento disponível e utilizado.
- Usuários conectados.
- Reproduções ativas.
- Informações sobre velocidade e consumo de streaming.
- Tarefas de leitura e atualização das bibliotecas.
- Erros e avisos relevantes.
- Estado dos serviços essenciais.

### Gerenciamento

- Administrar usuários.
- Gerenciar cargos e permissões.
- Aprovar ou rejeitar solicitações de cadastro.
- Consultar sessões de reprodução ativas.
- Encerrar remotamente uma sessão de reprodução.
- Consultar tarefas e erros das bibliotecas.
- Acompanhar operações importantes do servidor.

As informações exibidas deverão refletir os dados que o servidor realmente consegue obter. O sistema deverá distinguir métricas indisponíveis de valores iguais a zero.

As ações administrativas deverão exigir as permissões adequadas.

---

## 17. Funcionalidades adicionais futuras

Além dos recursos principais, o Atomix poderá evoluir com funcionalidades complementares.

### Televisão e canais

- IPTV.
- Criação de canais de TV personalizados utilizando conteúdos da própria biblioteca.

### Séries e acompanhamento

- Identificação de séries encerradas ou em andamento.
- Identificação de temporadas e episódios ausentes.
- Acompanhamento de lançamentos.

### Personalização e acessibilidade

- Configuração do idioma da interface.
- Preferência de idioma dos trailers do Hero.
- Página infantil com apresentação e regras apropriadas.
- PIN de quatro dígitos por usuário.

### Experiência de reprodução

- Pular aberturas e créditos.
- Marcar momentos importantes.
- Assistir em sincronia com outro usuário.
- Baixar conteúdos para assistir offline.
- Gerenciar diferentes versões de mídia.

### Descoberta e conveniência

- Calendário de lançamentos.
- Botão para escolher um conteúdo aleatório.
- Recomendações mais personalizadas.
- Canais personalizados a partir da biblioteca local.

### Administração e controle

- Cargos com permissões específicas.
- Monitoramento detalhado do servidor.
- Gerenciamento de sessões de reprodução.
- Ferramentas adicionais para administrar usuários e bibliotecas.

Esses recursos deverão ser priorizados conforme a evolução do projeto e as necessidades identificadas durante o desenvolvimento.

---

## 18. Diretrizes gerais para as funcionalidades

Todas as funcionalidades do Atomix deverão seguir princípios comuns.

### Modularidade

Cada recurso deverá possuir responsabilidades bem definidas e evitar dependências desnecessárias de outros módulos.

### Consistência

A navegação, os controles e os comportamentos deverão seguir padrões comuns em toda a plataforma.

### Personalização

Sempre que fizer sentido, o usuário deverá poder ajustar a organização e a apresentação dos conteúdos.

### Segurança

Operações protegidas deverão ser validadas no servidor, respeitando a autenticação, os cargos e as permissões.

### Resiliência

A indisponibilidade de uma fonte externa ou de um recurso opcional não deverá derrubar funcionalidades independentes.

### Transparência

O sistema deverá informar estados, erros, limitações e progresso das operações de maneira compreensível.

### Preservação dos dados

Operações de organização, atualização e identificação de mídia não deverão excluir arquivos originais sem uma ação explícita e autorizada.

### Evolução incremental

As funcionalidades deverão ser desenvolvidas e testadas por etapas, preservando o que já funciona.

### Documentação

Recursos complexos deverão possuir especificações próprias, com regras, comportamentos esperados, validações e critérios de aceitação.

---

## 19. Documentos relacionados

Este documento funciona como um índice geral. Os recursos mais complexos poderão ser detalhados em documentos próprios.

Sugestões de documentos complementares:

- `03-experiencia-do-usuario.md` — experiência do usuário e fluxos principais.
- `02-conceitos-fundamentais.md` — conceitos e nomenclaturas do sistema.
- `funcionalidades/usuarios-e-permissoes.md` — contas, autenticação, cargos e permissões.
- `funcionalidades/bibliotecas.md` — leitura, organização e atualização das bibliotecas.
- `funcionalidades/catalogo-e-metadados.md` — identificação de títulos e fontes de metadados.
- `funcionalidades/navegacao-e-paginas.md` — seções, páginas e composição da interface.
- `funcionalidades/prateleiras.md` — criação, filtros e comportamento das prateleiras.
- `funcionalidades/hero-e-trailers.md` — destaques, trailers e configurações.
- `funcionalidades/filtros-visuais.md` — filtros com imagens e categorias.
- `funcionalidades/player.md` — reprodução, áudio, legendas e compatibilidade.
- `funcionalidades/recomendacoes.md` — descoberta e personalização de conteúdos.
- `funcionalidades/administracao.md` — monitoramento e gerenciamento do servidor.

Os documentos complementares deverão aprofundar as regras de cada funcionalidade sem contradizer os conceitos definidos na documentação geral.

---

## 20. Observação final

Este documento registra a visão funcional do Atomix e serve como referência para planejamento e desenvolvimento.

As funcionalidades listadas podem estar em diferentes estágios: implementadas, em desenvolvimento, planejadas ou apenas propostas para o futuro.

Antes de iniciar a implementação de um recurso complexo, suas regras e seus critérios de aceitação deverão ser detalhados quando necessário.

A documentação deverá acompanhar a evolução do projeto, preservando a distinção entre o comportamento atual do sistema e os objetivos futuros.