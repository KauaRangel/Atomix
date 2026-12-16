# Top Navbar do Atomix

## 1. Objetivo

A Top Navbar é a barra de navegação principal do Atomix. Ela permite acessar páginas do aplicativo e oferece atalhos para funcionalidades importantes.

A Top Navbar deverá ser personalizável. O usuário poderá criar páginas próprias e escolher quais atalhos opcionais serão exibidos na barra, de acordo com as configurações disponíveis.

Este documento define o comportamento esperado da Top Navbar e das funcionalidades acessadas por ela. Os detalhes visuais e as opções avançadas de configuração poderão ser aprofundados em documentos específicos.

## 2. Navegação por páginas

### 2.1. Páginas existentes

A Top Navbar poderá exibir links para páginas como:

- Início.
- Filmes.
- Séries.
- Animes.
- Documentários.

Esses exemplos não representam uma lista fixa ou obrigatória. O usuário deverá poder personalizar quais páginas aparecem na navegação.

### 2.2. Criação de páginas personalizadas

O Atomix deverá permitir criar novas páginas e disponibilizá-las na Top Navbar.

A funcionalidade deverá permitir, no mínimo:

- Criar uma página.
- Definir o nome exibido na navegação.
- Escolher se a página ficará visível na Top Navbar.
- Acessar a página pelo respectivo item de navegação.

A estrutura deverá permitir ampliar posteriormente a configuração do conteúdo de cada página, incluindo prateleiras, Hero, filtros e outros componentes. As regras detalhadas para montar e personalizar o conteúdo das páginas serão especificadas em documentos próprios.

### 2.3. Organização da navegação

A Top Navbar deverá ser capaz de apresentar as páginas configuradas pelo usuário, sem exigir que todas as páginas de exemplo estejam sempre presentes.

A forma de ordenar, editar e excluir páginas personalizadas poderá ser detalhada na etapa de configuração das páginas.

## 3. Avatar e acesso às configurações do usuário

A Top Navbar já possui um avatar clicável. Esse acesso deverá continuar disponível para abrir as opções relacionadas ao usuário, como configurações pessoais e outras opções de conta existentes no Atomix.

A inclusão das novas funcionalidades da Top Navbar não deverá remover nem prejudicar o comportamento atual do avatar.

## 4. Modo infantil

### 4.1. Objetivo

A Top Navbar deverá oferecer uma opção para entrar no modo infantil.

Ao selecionar essa opção, o Atomix deverá abrir uma experiência própria, separada visualmente da interface comum, com tema e cores adequados ao ambiente infantil.

O modo infantil deverá ser focado exclusivamente em conteúdos destinados ao público infantil, de acordo com os critérios definidos para essa área.

### 4.2. Experiência independente

O modo infantil deverá funcionar como uma área própria do Atomix, e não apenas como um filtro temporário aplicado à página atual.

A experiência deverá permitir que, em uma etapa posterior, o usuário configure o conteúdo exibido, incluindo:

- Prateleiras.
- Hero.
- Ordem dos componentes.
- Conteúdos e categorias disponíveis.
- Outros componentes de descoberta que forem implementados.

As ferramentas de criação e configuração do conteúdo infantil serão especificadas posteriormente. Neste documento, fica definido o requisito de acesso ao modo infantil por meio da Top Navbar e a existência de uma experiência visual própria.

## 5. Atalho de conteúdo aleatório

### 5.1. Objetivo

A Top Navbar deverá oferecer um atalho para escolher aleatoriamente um filme ou uma série da biblioteca disponível no Atomix.

A escolha deverá ser apresentada em uma janela centralizada na tela, com uma animação inspirada em uma roleta ou seleção aleatória. A animação deverá terminar destacando o conteúdo escolhido.

Depois da seleção, o Atomix deverá encaminhar o usuário diretamente para assistir ao conteúdo escolhido.

A janela de seleção deverá ser diferente de uma página comum e aparecer sobre a interface atual, centralizada na tela.

### 5.2. Configurações da escolha aleatória

O usuário deverá poder configurar os critérios usados na seleção. Entre as opções previstas estão:

- **Tipo de conteúdo:** filmes, séries ou ambos.
- **Gênero ou categoria:** por exemplo, ação.
- **Outros filtros:** possibilidade de ampliar os critérios de seleção em etapas futuras.

Exemplos de comportamento:

- Se o usuário selecionar apenas filmes, a escolha aleatória deverá retornar um filme.
- Se selecionar apenas séries, deverá retornar uma série.
- Se selecionar filmes e o gênero ação, a seleção deverá respeitar os dois critérios.

A seleção deverá considerar apenas conteúdos que correspondam aos filtros configurados e que estejam disponíveis para reprodução.

Se nenhum conteúdo atender aos critérios, o Atomix deverá informar isso ao usuário em vez de apresentar um resultado incompatível.

### 5.3. Visibilidade na Top Navbar

O usuário deverá poder escolher se o atalho de conteúdo aleatório será exibido na Top Navbar.

Desativar sua exibição deverá ocultar o atalho da barra, sem necessariamente remover as configurações salvas da funcionalidade.

## 6. Notificações de novos conteúdos

### 6.1. Objetivo

A Top Navbar deverá possuir um ícone de sino para exibir conteúdos adicionados recentemente à biblioteca.

### 6.2. Comportamento

Ao clicar no sino, o Atomix deverá abrir um pop-up associado ao ícone, sem navegar para uma página separada.

O pop-up deverá apresentar uma lista de conteúdos adicionados recentemente, com informações visuais suficientes para reconhecer cada item. A apresentação poderá utilizar dados disponíveis, como imagem, título e data de adição.

A lista deverá refletir os conteúdos que o Atomix identificou e adicionou à biblioteca. O comportamento exato de ordenação, quantidade de itens e eventual indicação de notificações não visualizadas poderá ser detalhado posteriormente.

### 6.3. Visibilidade na Top Navbar

O usuário deverá poder ativar ou desativar a exibição do ícone de sino na Top Navbar.

Essa opção deverá controlar a presença do atalho na barra, sem exigir que o usuário exclua ou perca os dados relacionados aos conteúdos adicionados recentemente.

## 7. Calendário de lançamentos

### 7.1. Objetivo

A Top Navbar deverá oferecer um atalho para abrir um calendário de lançamentos relacionados a filmes e séries que façam parte da biblioteca do usuário.

O calendário deverá aparecer em um pop-up grande, centralizado na tela, e não em uma página comum.

### 7.2. Organização do calendário

O calendário deverá permitir consultar datas por dia, mês e ano.

As datas que tiverem lançamentos relevantes deverão ser destacadas visualmente, por exemplo, com um ponto ou outro indicador. Ao selecionar uma data, o usuário deverá poder consultar os conteúdos associados àquele dia.

### 7.3. Relação com a biblioteca

O calendário deverá priorizar títulos que já estejam presentes na biblioteca local do usuário.

Exemplo: se uma série que o usuário possui na biblioteca tiver uma data de lançamento de uma nova temporada ou de disponibilização em uma plataforma de streaming, essa informação poderá ser indicada na data correspondente.

O calendário não deverá mostrar um lançamento como se fosse relevante para a biblioteca apenas porque ele existe em uma fonte externa. O título deverá ser relacionado a um conteúdo reconhecido na biblioteca.

### 7.4. Tipos de lançamento

O sistema deverá distinguir os diferentes tipos de lançamento, quando essa informação estiver disponível, incluindo:

- Lançamento nos cinemas.
- Período em cartaz nos cinemas, quando houver dados confiáveis.
- Lançamento ou disponibilização em plataformas de streaming.
- Outros tipos de lançamento que venham a ser suportados.

Essas datas não deverão ser tratadas como equivalentes. Por exemplo, uma data de estreia no cinema não deverá ser apresentada como a data de chegada ao streaming.

As informações de lançamento dependerão da disponibilidade e da confiabilidade da fonte de dados utilizada. O calendário deverá indicar o tipo de lançamento de forma clara.

### 7.5. Visibilidade na Top Navbar

O usuário deverá poder ativar ou desativar a exibição do ícone de calendário na Top Navbar.

Ocultar o ícone não deverá apagar as preferências nem os dados do calendário.

## 8. Configuração de visibilidade dos atalhos

O usuário deverá poder escolher individualmente quais dos seguintes atalhos opcionais aparecem na Top Navbar:

- Conteúdo aleatório.
- Notificações de novos conteúdos.
- Calendário de lançamentos.

Cada opção deverá ter sua própria configuração de exibição. Desativar um atalho não deverá desativar os demais.

A configuração de visibilidade deverá afetar a Top Navbar, não apagar os dados ou redefinir as preferências internas da funcionalidade correspondente.

O modo infantil também deverá ter uma opção de acesso pela interface; se sua visibilidade for configurável, esse controle deverá ser definido junto das opções de personalização da navegação.

## 9. Comportamento geral e experiência de uso

A Top Navbar deverá:

- Apresentar as páginas e os atalhos habilitados pelo usuário.
- Manter o acesso ao avatar e às configurações do usuário.
- Abrir os pop-ups de notificações, seleção aleatória e calendário sem transformar essas ações em navegação para páginas comuns.
- Exibir o modo infantil como uma experiência visual separada.
- Evitar que um atalho oculto continue ocupando espaço na barra.
- Informar claramente quando uma funcionalidade não puder apresentar resultados, como quando não houver conteúdos elegíveis para a escolha aleatória ou dados de lançamento para uma data.

## 10. Critérios de aceitação

- [ ] O usuário consegue acessar páginas pela Top Navbar.
- [ ] O usuário consegue criar páginas personalizadas e disponibilizá-las na navegação.
- [ ] As páginas de exemplo não são obrigatórias nem fixas.
- [ ] O avatar continua clicável e mantém o acesso às configurações do usuário.
- [ ] Existe uma opção para entrar no modo infantil, com experiência visual própria e foco em conteúdo infantil.
- [ ] O atalho aleatório abre uma janela centralizada com animação de seleção.
- [ ] A seleção aleatória respeita o tipo de conteúdo e os filtros configurados.
- [ ] Após a escolha, o Atomix encaminha o usuário para assistir ao conteúdo selecionado.
- [ ] O sino abre um pop-up com conteúdos adicionados recentemente, sem navegar para outra página.
- [ ] O calendário abre um pop-up centralizado e permite consultar datas por dia, mês e ano.
- [ ] O calendário destaca lançamentos relacionados a títulos existentes na biblioteca e diferencia os tipos de lançamento conhecidos.
- [ ] O usuário consegue mostrar ou ocultar individualmente os atalhos aleatório, sino e calendário.
- [ ] Ocultar um atalho não apaga as configurações nem os dados da funcionalidade correspondente.

## 11. Relação com outras funcionalidades

- **Páginas personalizadas:** definem quais áreas podem ser acessadas pela navegação principal.
- **Prateleiras:** poderão compor páginas personalizadas e a área infantil.
- **Hero:** poderá ser configurado como componente de páginas, incluindo a área infantil.
- **Biblioteca:** fornece os conteúdos locais usados pela escolha aleatória, pelas notificações de novos conteúdos e pelo calendário.
- **Player:** recebe o conteúdo escolhido pela funcionalidade aleatória para reprodução.
- **Configurações:** armazenam as preferências de visibilidade dos atalhos e as opções específicas de cada funcionalidade.
- **Calendário de lançamentos:** depende de dados de lançamento confiáveis e da correspondência entre esses dados e os títulos da biblioteca.
