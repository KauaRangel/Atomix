# 02 — Conceitos fundamentais

Este documento define os principais conceitos utilizados no projeto Atomix. Seu objetivo é estabelecer uma nomenclatura consistente para orientar a documentação, o desenvolvimento e a evolução da plataforma.

Os termos definidos aqui devem ser utilizados de maneira consistente nos documentos funcionais, nas especificações de interface e nas instruções destinadas às ferramentas de desenvolvimento.

## 1. Estrutura de navegação

### 1.1. Barra de navegação superior (Top Navbar)

A barra de navegação superior é o componente horizontal localizado na parte superior da interface. Sua função é permitir o acesso às principais seções e áreas da plataforma.

Ela pode conter a identificação visual do Atomix, as seções de navegação, a pesquisa e outros controles globais, conforme a configuração da interface.

A barra de navegação é um componente visual. Ela não é, por si só, uma página ou uma seção de conteúdo.

### 1.2. Seção de navegação

Uma seção de navegação é uma área principal da plataforma, representada por um item na barra de navegação superior.

Exemplos:

- Filmes
- Séries
- Animes
- Desenhos
- Documentários

O Atomix pretende permitir que o administrador defina quais seções estarão disponíveis, seus nomes e sua organização, em vez de depender exclusivamente de uma estrutura fixa definida pelos desenvolvedores.

Cada seção representa um ponto de acesso a uma experiência de navegação configurada para determinado tipo de conteúdo ou finalidade.

Uma seção pode estar associada a uma página principal e apresentar uma composição própria de componentes.

### 1.3. Página

Uma página é uma área da interface apresentada ao usuário quando ele acessa determinada rota ou seção da plataforma.

Uma página pode conter diferentes componentes, como Hero, filtros, prateleiras e outros elementos de interface.

A página define o espaço no qual esses elementos são organizados. Ela não deve ser confundida com uma prateleira ou com um card.

O Atomix busca permitir a personalização da estrutura e da composição das páginas, de acordo com as regras e permissões definidas para a plataforma.

### 1.4. Rota

Uma rota é o endereço utilizado para acessar uma página ou recurso da interface.

Por exemplo, uma seção de filmes pode ser acessada por uma rota específica, enquanto uma página de detalhes pode utilizar outra rota.

A rota é um conceito técnico de navegação e não é necessariamente igual ao nome visível da seção.

Alterar o nome de uma seção não deve exigir, obrigatoriamente, a alteração de sua identidade interna ou de todos os endereços relacionados.

## 2. Organização do conteúdo

### 2.1. Biblioteca de mídia

Uma biblioteca de mídia é um conjunto de conteúdos gerenciados pelo Atomix a partir de fontes configuradas pelo usuário, como diretórios que contêm arquivos de vídeo.

Uma biblioteca pode incluir filmes, séries ou outros tipos de conteúdo suportados pelo sistema.

A biblioteca representa os conteúdos que o servidor gerencia. Ela não é a mesma coisa que uma seção de navegação: uma biblioteca pode alimentar diferentes áreas da interface, conforme as regras de organização e apresentação definidas pelo Atomix.

### 2.2. Catálogo

O catálogo é a representação organizada dos títulos e das informações utilizadas para explorar os conteúdos na plataforma.

Ele pode reunir metadados como título, sinopse, imagens, gêneros, ano de lançamento, elenco, direção, classificação indicativa e outras informações disponíveis.

O catálogo não deve ser confundido com os arquivos físicos da biblioteca. Um título pode possuir informações de catálogo mesmo quando seu arquivo de mídia ainda não está disponível localmente.

A disponibilidade para reprodução deverá ser apresentada de maneira coerente com a existência e a acessibilidade do conteúdo correspondente.

### 2.3. Conteúdo ou título

Um conteúdo é uma obra audiovisual representada na plataforma, como um filme, uma série, um episódio ou outro tipo de mídia suportado.

O conteúdo pode possuir metadados, imagens, informações técnicas e um ou mais arquivos associados, conforme o tipo de mídia e os recursos implementados.

Sempre que necessário, a documentação deverá distinguir a obra audiovisual de seus arquivos físicos e de suas informações de catálogo.

### 2.4. Card

O card é um componente visual que representa um conteúdo na interface.

Ele pode exibir informações como pôster, título, ano, avaliação, progresso de reprodução e outros indicadores, conforme seu modelo e contexto de utilização.

Os cards podem aparecer em prateleiras, resultados de pesquisa, listas, páginas de detalhes e outras áreas da plataforma.

O Atomix poderá oferecer diferentes modelos de cards, com variações de formato, proporção, informações visíveis e comportamento.

O card é responsável pela apresentação resumida de um conteúdo. Ele não deve ser confundido com o conteúdo em si.

### 2.5. Prateleira

Uma prateleira é um componente de interface que apresenta um conjunto organizado de conteúdos, normalmente em uma sequência horizontal ou em outra disposição definida por seu modelo visual.

Uma prateleira pode representar diferentes critérios de seleção, como:

- Filmes populares.
- Séries recentemente adicionadas.
- Títulos de determinado gênero.
- Conteúdos mais bem avaliados.
- Recomendações personalizadas.
- Coleções temáticas.
- Listas personalizadas pelo usuário.

A prateleira define como um conjunto de conteúdos é agrupado e apresentado. Os critérios que determinam quais conteúdos pertencem a ela são definidos por sua configuração.

O Atomix pretende permitir a criação e a personalização de prateleiras, incluindo sua finalidade, seus filtros, sua apresentação e sua posição nas páginas.

### 2.6. Prateleira dinâmica

Uma prateleira dinâmica é uma prateleira cuja seleção de conteúdos é determinada por regras, filtros, critérios ou mecanismos de recomendação.

Diferentemente de uma lista composta exclusivamente por títulos escolhidos manualmente, seu conteúdo pode ser atualizado conforme as condições configuradas e os dados disponíveis.

Exemplos incluem prateleiras de lançamentos recentes, filmes de determinado gênero, conteúdos que atendam a uma avaliação mínima ou recomendações baseadas no histórico de visualização.

A atualização de uma prateleira dinâmica deverá respeitar suas regras de seleção, a disponibilidade dos dados e as configurações definidas.

### 2.7. Coleção

Uma coleção é um agrupamento de conteúdos relacionados por um tema, franquia, característica ou critério comum.

Exemplos incluem coleções de filmes de um mesmo universo cinematográfico, obras de determinado diretor ou seleções temáticas.

Uma coleção pode ser utilizada como fonte de conteúdo para uma prateleira ou ser apresentada em uma área específica da interface.

Coleções e prateleiras são conceitos diferentes: a coleção representa o agrupamento dos títulos, enquanto a prateleira é uma das formas possíveis de apresentá-los.

## 3. Componentes de destaque e descoberta

### 3.1. Hero

O Hero é um componente de destaque que ocupa uma área visual proeminente de uma página.

Ele pode apresentar um filme, uma série ou outro conteúdo selecionado, utilizando elementos como imagem de fundo, título, sinopse, informações complementares e ações disponíveis.

No Atomix, o Hero também poderá ser utilizado para apresentar trailers, de acordo com as configurações e os critérios de seleção definidos.

O Hero não é uma página independente nem uma prateleira. Ele é um componente que pode integrar a composição de uma página.

### 3.2. Trailer

Um trailer é um vídeo de apresentação de um filme, série ou outro conteúdo audiovisual.

No Atomix, os trailers poderão ser utilizados em componentes como o Hero, conforme a disponibilidade das fontes, os critérios de seleção e as preferências configuradas.

A existência de um trailer não significa que o conteúdo completo esteja disponível na biblioteca local.

As regras de idioma, fonte, reprodução automática, duração e transição dos trailers deverão ser documentadas nas especificações funcionais correspondentes.

### 3.3. Filtro

Um filtro é um componente ou mecanismo que permite restringir, refinar ou selecionar conteúdos de acordo com determinadas características.

Os filtros podem considerar critérios como gênero, ano, avaliação, elenco, direção, estúdio, classificação indicativa, premiações e outras informações disponíveis.

O Atomix pretende oferecer filtros configuráveis, que poderão ser utilizados para explorar o catálogo e definir os critérios de seleção de prateleiras.

Um filtro pode atuar diretamente sobre os conteúdos exibidos em uma página ou fazer parte das regras de seleção de um componente.

### 3.4. Recomendação

Uma recomendação é uma sugestão de conteúdo apresentada ao usuário com o objetivo de ajudá-lo a descobrir algo interessante para assistir.

As recomendações poderão considerar diferentes fatores, como preferências do usuário, histórico de visualização, características dos títulos e critérios de avaliação.

Recomendações personalizadas são diferentes de listas genéricas de popularidade: seu objetivo é buscar conteúdos relevantes para determinado usuário, respeitando os dados disponíveis e os recursos implementados.

Os critérios e algoritmos de recomendação deverão ser especificados separadamente, sem pressupor que todos já estejam implementados.

## 4. Personalização da interface

### 4.1. Componente

Um componente é uma unidade funcional ou visual que pode ser utilizada na composição da interface.

Exemplos incluem Hero, card, prateleira e filtro.

Cada componente possui uma finalidade própria e pode oferecer propriedades, configurações e comportamentos específicos.

A página é composta por componentes; a prateleira, por sua vez, pode utilizar cards para apresentar seus conteúdos.

### 4.2. Configuração de componente

A configuração de um componente determina como ele deve funcionar ou ser apresentado em determinado contexto.

Dependendo do componente, as configurações podem incluir título, estilo visual, critérios de seleção, filtros, comportamento, quantidade de conteúdos e outras propriedades.

As opções disponíveis devem respeitar a finalidade do componente e as regras de validação do sistema.

### 4.3. Composição da página

A composição de uma página é a definição de quais componentes ela contém, em que ordem aparecem e como se organizam.

Por exemplo, uma página pode conter um Hero na parte superior, filtros e diversas prateleiras abaixo dele.

A composição é independente do conteúdo específico apresentado por cada componente. Uma página pode manter sua estrutura enquanto os conteúdos de suas prateleiras são atualizados dinamicamente.

### 4.4. Personalização estrutural

A personalização estrutural corresponde à capacidade de configurar as áreas e os elementos que formam a experiência de navegação.

No Atomix, essa proposta inclui definir as seções de navegação disponíveis e personalizar a composição de suas páginas, conforme as permissões e os recursos previstos.

### 4.5. Personalização de conteúdo

A personalização de conteúdo corresponde à definição do que será exibido em determinada área.

Ela pode envolver a seleção de fontes, filtros, categorias, coleções, regras de recomendação e outros critérios que determinam quais títulos serão apresentados.

### 4.6. Personalização visual

A personalização visual corresponde à definição da aparência dos componentes e da forma como os conteúdos são apresentados.

Ela pode incluir modelos de cards, proporções de imagens, disposição dos elementos, estilos de prateleiras e outras opções disponibilizadas pelo Atomix.

A personalização visual não deve ser confundida com a seleção de conteúdo: um componente pode mudar sua aparência sem alterar os títulos que apresenta.

## 5. Reprodução e informações técnicas

### 5.1. Player

O player é o componente responsável por reproduzir o conteúdo audiovisual.

Ele pode disponibilizar controles como reprodução, pausa, busca temporal, volume, tela cheia, seleção de áudio e legendas, conforme o formato de mídia e os recursos suportados.

A interface do player e o mecanismo responsável pela reprodução são partes relacionadas, mas distintas, do sistema.

### 5.2. Metadados

Metadados são informações descritivas associadas a um conteúdo, como título, sinopse, ano, gênero, elenco, direção e classificação indicativa.

Essas informações ajudam o Atomix a organizar, identificar, apresentar e selecionar os títulos.

Os metadados podem vir de fontes externas ou de informações identificadas localmente, conforme as integrações e os mecanismos disponíveis.

### 5.3. Arquivo de mídia

Um arquivo de mídia é o arquivo físico que contém o vídeo, o áudio ou outros dados necessários à reprodução de determinado conteúdo.

Um mesmo título poderá estar associado a diferentes arquivos ou versões, conforme os recursos de gerenciamento implementados.

O arquivo de mídia não deve ser confundido com o título apresentado no catálogo.

### 5.4. Versão de mídia

Uma versão de mídia é uma variante de arquivo associada à mesma obra audiovisual.

Por exemplo, um filme pode possuir uma versão em 1080p e outra em 4K.

O Atomix pretende evoluir para permitir que versões diferentes sejam identificadas e organizadas sem necessariamente apresentar cada uma como um título independente.

As regras de identificação, agrupamento e seleção de versões deverão ser definidas na documentação específica dessa funcionalidade.

## 6. Relação entre os conceitos

Os conceitos definidos neste documento trabalham em conjunto:

1. O servidor gerencia as bibliotecas de mídia e os dados utilizados pela plataforma.
2. O catálogo organiza as informações dos títulos.
3. As seções de navegação dão acesso às diferentes áreas da interface.
4. Cada página possui uma composição própria de componentes.
5. O Hero, os filtros e as prateleiras ajudam a organizar a descoberta dos conteúdos.
6. Os cards representam visualmente os títulos apresentados.
7. As regras de seleção e recomendação determinam quais conteúdos podem aparecer em cada componente.
8. O player permite reproduzir os arquivos de mídia disponíveis e compatíveis.

Essa relação constitui o modelo conceitual de referência do Atomix. Os detalhes de implementação, as permissões e as regras específicas de cada funcionalidade deverão ser descritos nos documentos correspondentes.

## 7. Diretriz de nomenclatura

Ao documentar ou desenvolver novas funcionalidades, os termos definidos neste arquivo devem ser utilizados de forma consistente.

Quando um novo conceito for introduzido, sua definição deverá ser registrada aqui ou no documento funcional apropriado, evitando a criação de termos diferentes para representar a mesma entidade.

As definições deste documento estabelecem a linguagem conceitual do projeto, mas não significam que todos os componentes ou comportamentos descritos já estejam implementados.