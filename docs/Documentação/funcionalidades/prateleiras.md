# Sistema de Prateleiras — Atomix



## 1. Objetivo



O sistema de prateleiras é um dos principais recursos de organização, personalização e descoberta de conteúdos do Atomix.



Uma prateleira é um componente que reúne cards de filmes, séries ou outros conteúdos de acordo com critérios definidos pelo usuário ou pelo próprio sistema.



O objetivo é permitir que cada usuário construa uma experiência personalizada, organizando os conteúdos de maneira flexível, dinâmica e inteligente.



As prateleiras deverão ajudar o usuário a:



- Organizar os conteúdos de acordo com suas preferências.

- Encontrar filmes e séries com mais facilidade.

- Descobrir conteúdos que ainda não conhece.

- Acessar rapidamente conteúdos relevantes.

- Criar agrupamentos personalizados.

- Reduzir a repetição de conteúdos nas páginas.

- Personalizar a organização e a apresentação das páginas do Atomix.



Este documento define o comportamento esperado do sistema de prateleiras. A inclusão de uma funcionalidade nesta especificação não significa que ela já esteja implementada.



---



## 2. Conceitos fundamentais



### 2.1. Prateleira



Uma prateleira é um componente que exibe um conjunto de cards selecionados de acordo com uma configuração.



Cada prateleira possui suas próprias regras de seleção, apresentação e atualização.



Exemplos:



- Filmes de ação.

- Séries populares.

- Top 10 filmes.

- Animes mais bem avaliados.

- Filmes adicionados recentemente.

- Recomendados para você.

- Porque você assistiu a determinado filme.



### 2.2. Card



O card é o elemento visual que representa um conteúdo dentro de uma prateleira.



Ele pode representar um filme, uma série, um episódio ou outro tipo de conteúdo suportado pelo Atomix.



A aparência do card dependerá do estilo selecionado para a prateleira e das informações disponíveis sobre o conteúdo.



### 2.3. Página



A página é a área na qual os componentes são organizados.



Uma página poderá conter várias prateleiras, filtros visuais, um Hero e outros componentes compatíveis.



### 2.4. Prateleira dinâmica



Uma prateleira dinâmica atualiza seus conteúdos automaticamente de acordo com seus critérios de seleção.



Por exemplo, uma prateleira chamada "Adicionados recentemente" deverá acompanhar as atualizações da biblioteca, sem exigir que o usuário adicione cada título manualmente.



### 2.5. Prateleira personalizada



Uma prateleira personalizada é criada ou configurada pelo usuário, que define suas características, seus critérios de seleção e sua apresentação.



### 2.6. Prateleira automática



Uma prateleira automática é criada ou disponibilizada pelo sistema para cumprir uma finalidade específica, como continuar assistindo ou apresentar conteúdos populares.



As regras de edição e remoção dessas prateleiras deverão ser definidas conforme o tipo de prateleira.



---



## 3. Criação e configuração de uma prateleira



Durante a criação de uma prateleira, o usuário deverá definir suas informações básicas e selecionar o tipo de prateleira que deseja criar.



O tipo selecionado determinará o comportamento da prateleira, as opções de configuração disponíveis e a maneira como os conteúdos serão apresentados.



O sistema deverá oferecer três tipos iniciais de prateleira:



1\. Comum.

2\. Continuar assistindo.

3\. Coleções personalizadas.



Cada tipo deverá possuir suas próprias regras de configuração, seleção de conteúdo e apresentação visual.



### 3.1. Informações básicas



O usuário deverá poder definir:



- Nome da prateleira.

- Tipo de prateleira.

- Página em que a prateleira será exibida.

- Estado inicial: ativada ou desativada.



Não deverá existir um campo de descrição. O usuário não precisará escrever uma explicação sobre a finalidade da prateleira.



### 3.2. Tipo de prateleira



O usuário deverá selecionar um dos tipos disponíveis durante a criação da prateleira.



A seleção deverá determinar quais opções serão exibidas nas etapas seguintes da configuração.



#### 3.2.1. Prateleira comum



A prateleira comum permite criar agrupamentos personalizados de filmes e séries utilizando filtros, critérios de seleção, ordenação e estilos de cards.



O usuário poderá definir os tipos de conteúdo, selecionar filtros, estabelecer critérios de ordenação, configurar a apresentação dos resultados e, opcionalmente, ativar o ciclo de rotação de conteúdo.



Esse tipo de prateleira deverá oferecer as opções gerais de configuração descritas nas demais seções deste documento, respeitando as regras de compatibilidade entre os filtros.



Exemplos:



- Filmes de ação.

- Séries de fantasia.

- Filmes mais bem avaliados.

- Animes populares.

- Filmes de determinado diretor.

- Filmes vencedores de uma premiação específica.

- Conteúdos adicionados recentemente.



A prateleira comum deverá exibir diretamente os cards dos filmes e das séries selecionados pelos critérios configurados.

O ciclo de rotação de conteúdo é exclusivo das prateleiras comuns. Quando ativado, ele renova periodicamente os títulos exibidos, respeitando os filtros, o limite de cards e as regras descritas na seção 7.1.



#### 3.2.2. Prateleira Continuar assistindo



A prateleira Continuar assistindo deverá apresentar filmes e séries cuja reprodução foi iniciada pelo usuário, mas que ainda não foram concluídos.



Sua finalidade é permitir que o usuário retome rapidamente os conteúdos que estava assistindo.



Esse tipo de prateleira deverá possuir um comportamento próprio e não deverá apresentar o conjunto geral de filtros disponível na prateleira comum.



Regras de funcionamento:



- Identificar filmes cuja reprodução foi iniciada e ainda não foi concluída.

- Identificar séries com conteúdos iniciados e ainda não concluídos.

- Considerar o progresso de reprodução registrado para o usuário.

- Exibir os cards dos conteúdos correspondentes.

- Apresentar uma barra de progresso no card.

- Permitir escolher entre o card horizontal e o card vertical próprios desse tipo de prateleira.

- Preservar a indicação de progresso de acordo com o estado real da reprodução.

- Permitir que o usuário retome o conteúdo a partir da posição salva, quando essa informação estiver disponível.



Os cards horizontais e verticais de Continuar assistindo deverão possuir uma barra de progresso integrada à sua apresentação visual.



Esses cards poderão apresentar informações adicionais relevantes para a retomada da reprodução, desde que isso não prejudique a organização visual.



A barra deverá representar o progresso efetivo do conteúdo, e não apenas uma indicação decorativa.



A seleção do estilo do card deverá ser feita nas configurações específicas da prateleira Continuar assistindo.



#### 3.2.3. Prateleira Coleções personalizadas



A prateleira Coleções personalizadas deverá apresentar um conjunto de cards configurados individualmente pelo usuário.



Diferentemente da prateleira comum, seus cards não representarão diretamente filmes ou séries. Cada card representará uma categoria, plataforma, franquia, estúdio, pessoa ou outro agrupamento de conteúdos definido durante sua configuração.



Ao selecionar um desses cards, o usuário deverá acessar uma visualização com os conteúdos correspondentes aos critérios associados àquele card.



Exemplos de cards:



- Netflix.

- Pixar.

- Marvel.

- Filmes de determinado ator.

- Filmes dirigidos por determinada pessoa.

- Filmes e séries de um estúdio específico.

- Animes de uma categoria selecionada.



O usuário deverá poder adicionar vários cards à mesma prateleira e configurar cada um individualmente.



A configuração de um card não deverá alterar os critérios dos demais cards da mesma prateleira.



A prateleira deverá permitir definir:



- Nome da prateleira.

- Página de destino da prateleira.

- Quantidade de cards que serão adicionados.

- Layout individual de cada card.

- Nome ou título de cada card.

- Critérios que determinam os conteúdos associados a cada card.

- Tipo de conteúdo associado a cada card.

- Imagem ou GIF personalizado para cada card.

- Ordem de exibição dos cards.



Os layouts retangular horizontal e circular, assim como a opção de imagem ou GIF personalizado, são exclusivos dos cards das Coleções personalizadas e não deverão ser oferecidos nos outros tipos de prateleira.



Os critérios de seleção de conteúdo deverão ser configurados individualmente para cada card.



Por exemplo, um card chamado Netflix poderá ser configurado para exibir filmes e séries associados à Netflix, enquanto outro card da mesma prateleira poderá ser configurado para exibir somente filmes associados à Pixar.



O sistema deverá permitir que os cards sejam organizados e reordenados dentro da prateleira sem alterar as configurações individuais de cada um.



### 3.3. Tipos de conteúdo



Nas prateleiras comuns, o usuário deverá poder selecionar:



- Filmes.

- Séries.

- Filmes e séries.



Nas prateleiras Continuar assistindo, o sistema deverá identificar automaticamente os filmes e as séries que atendam às regras de progresso de reprodução.



Nas Coleções personalizadas, cada card deverá permitir definir quais tipos de conteúdo serão apresentados quando for selecionado:



- Filmes.

- Séries.

- Filmes e séries.



A disponibilidade de cada tipo de conteúdo deverá respeitar os dados existentes no catálogo local do Atomix.



---



## 4. Origem dos conteúdos



O sistema de prateleiras deverá utilizar exclusivamente o catálogo local do Atomix para selecionar os conteúdos que serão exibidos.



Todas as prateleiras deverão buscar seus resultados no catálogo local, respeitando os filtros, a ordenação, o tipo de conteúdo e as demais configurações definidas pelo usuário.



### Regras de funcionamento



- O catálogo local será a única fonte de conteúdos das prateleiras.

- O sistema não deverá consultar diretamente o TMDB, o IMDb ou outras fontes externas para preencher prateleiras.

- As informações utilizadas pelos filtros deverão ser aquelas disponíveis no catálogo local.

- A disponibilidade de um título na prateleira dependerá de sua existência no catálogo local.

- Se um filtro depender de uma informação que não esteja disponível no catálogo local, o sistema deverá tratar essa limitação sem inventar valores ou resultados.



As integrações externas poderão continuar existindo em outras partes do Atomix, como no processo de obtenção de metadados. Entretanto, o sistema de prateleiras deverá consumir os dados já disponíveis no catálogo local, sem realizar consultas externas próprias para selecionar seus conteúdos.



### 4.1. Fontes externas



Fontes externas poderão fornecer informações como:



- Popularidade.

- Avaliações.

- Gêneros.

- Elenco.

- Direção.

- Estúdios.

- Premiações, quando disponíveis.

- Informações de lançamento.



O sistema deverá associar essas informações aos títulos correspondentes.



---



### 5.0. Aplicação dos filtros conforme o tipo de prateleira



Os filtros deverão ser apresentados de acordo com o tipo de prateleira selecionado.



**Prateleira comum**



Disponibiliza os filtros gerais descritos nesta seção. O usuário poderá combinar critérios para determinar quais filmes e séries serão exibidos.



**Continuar assistindo**



Não disponibiliza os filtros gerais da prateleira comum. Os conteúdos serão selecionados automaticamente com base no progresso de reprodução do usuário e nas regras específicas desse tipo de prateleira.



**Coleções personalizadas**



Não utiliza os filtros gerais para selecionar diretamente os cards que compõem a prateleira. Em vez disso, cada card possui sua própria configuração de critérios para determinar os filmes e as séries que serão apresentados ao selecioná-lo.



Os critérios disponíveis para cada card deverão ser compatíveis com os dados existentes no catálogo local.



### 5.1. Filtros por tipo de conteúdo



- Filmes.

- Séries.

- Filmes e séries.

- Outros tipos compatíveis com o sistema.



### 5.2. Filtros por gênero e categoria



- Ação.

- Aventura.

- Animação.

- Anime.

- Comédia.

- Drama.

- Fantasia.

- Ficção científica.

- Mistério.

- Romance.

- Suspense.

- Terror.

- Documentário.

- Outros gêneros disponíveis nos metadados.



A lista de gêneros deverá depender das informações disponíveis no catálogo.



### 5.3. Filtros por ano



O usuário deverá poder selecionar:



- Um ano específico.

- Um intervalo de anos.

- Conteúdos lançados a partir de determinado ano.

- Conteúdos lançados até determinado ano.



### 5.4. Filtros por avaliação



O usuário poderá definir uma avaliação mínima ou um intervalo de avaliações.



Quando houver mais de uma fonte de avaliação, o sistema deverá identificar a origem dos valores e evitar tratar escalas diferentes como se fossem equivalentes.



### 5.5. Filtros por classificação indicativa



O usuário poderá selecionar classificações indicativas para limitar os conteúdos apresentados.



O sistema deverá utilizar as classificações disponíveis e considerar diferenças entre os sistemas de classificação de cada região.



### 5.6. Filtros por elenco e direção



O usuário poderá selecionar pessoas relacionadas aos conteúdos.



Exemplos:



- Atores e atrizes.

- Diretores.

- Criadores de séries.

- Outros profissionais, quando houver dados disponíveis.



A seleção deverá considerar os metadados associados a cada título.



### 5.7. Filtros por estúdio e produtora



O usuário poderá selecionar estúdios, produtoras e empresas associadas aos conteúdos.



Exemplos incluem estúdios de animação e produtoras cinematográficas.



A disponibilidade desse filtro dependerá da qualidade dos metadados.



### 5.8. Filtros por premiações



O sistema deverá permitir que o usuário selecione uma ou mais premiações específicas para filtrar os conteúdos da prateleira.



A seleção deverá ser feita por meio de opções identificáveis, e não apenas por uma opção genérica chamada "Filmes premiados".



Exemplos de premiações que poderão ser disponibilizadas, conforme os dados existentes no catálogo local:



- Oscar.

- Globo de Ouro.

- BAFTA.

- Emmy.

- Cannes.

- Festival de Berlim.

- Festival de Veneza.

- Annie Awards.

- Outras premiações cadastradas no catálogo.



Após selecionar uma premiação, o usuário poderá configurar o critério de participação, quando os dados disponíveis permitirem distinguir:



- Conteúdos vencedores.

- Conteúdos indicados.

- Conteúdos que receberam um prêmio em uma categoria específica.



Quando houver suporte nos dados, o sistema também poderá permitir a seleção de categorias de uma premiação.



Por exemplo, o usuário poderá criar uma prateleira de filmes vencedores do Oscar ou selecionar filmes vencedores do Oscar de Melhor Filme.



A lista de opções deverá ser construída com base nas premiações e informações efetivamente disponíveis no catálogo local. O sistema não deverá presumir que um título ganhou um prêmio quando essa informação não estiver registrada.



### 5.9. Filtros por popularidade



O usuário poderá selecionar conteúdos de acordo com critérios de popularidade fornecidos pelas fontes disponíveis.



A popularidade deverá ser tratada como um indicador fornecido pela fonte, e não como uma medida universal.



### 5.10. Filtros por disponibilidade



O usuário poderá limitar os resultados de acordo com a situação do conteúdo na biblioteca.



Exemplos:



- Disponível localmente.

- Ainda não disponível localmente.

- Já assistido.

- Não assistido.

- Em andamento.

- Concluído.



A aplicação desses filtros dependerá das informações registradas pelo Atomix.



### 5.11. Filtros por temporada e episódio



Para prateleiras que suportem séries, o sistema poderá utilizar informações de temporadas e episódios quando isso for compatível com a finalidade da prateleira.



Exemplos:



- Episódios disponíveis para continuar assistindo.

- Episódios adicionados recentemente.

- Séries com episódios não assistidos.



A seleção de episódios deverá ser tratada de maneira diferente da seleção de séries completas quando necessário.



### 5.12. Combinação de filtros



O sistema deverá permitir combinar diferentes critérios.



Exemplo:



Uma prateleira de filmes poderá selecionar:



- Gênero: ação.

- Ano: entre 2015 e 2025.

- Avaliação: acima de um valor definido.

- Disponibilidade: presente na biblioteca.

- Estado: ainda não assistido.



O resultado deverá respeitar os critérios configurados.



A interface deverá permitir compreender quais filtros estão ativos e alterar ou remover cada um deles.



As regras para combinar condições, como exigir que todos os filtros sejam atendidos ou permitir alternativas entre determinados filtros, deverão ser detalhadas na especificação do construtor de filtros.



---



## 6. Ordenação dos conteúdos



Além dos filtros, o usuário deverá poder definir como os resultados serão ordenados.



Opções previstas:



- Mais populares.

- Melhor avaliados.

- Mais recentes.

- Mais antigos.

- Adicionados recentemente à biblioteca.

- Ordem alfabética.

- Ano de lançamento.

- Duração.

- Ordem personalizada, quando aplicável.



A disponibilidade de cada opção dependerá dos dados existentes.



### 6.1. Ordem personalizada



Quando compatível com o tipo de prateleira, o usuário poderá definir manualmente a ordem dos conteúdos.



A ordenação manual deverá ser preservada até que o usuário a altere ou escolha outro critério de ordenação.



### 6.2. Critérios de desempate



Quando dois ou mais títulos apresentarem valores iguais no critério principal, o sistema deverá aplicar uma regra de desempate consistente.



Essa regra deverá evitar mudanças aleatórias e desnecessárias na posição dos conteúdos.



---



## 7. Limite de conteúdos

O usuário deverá poder definir quantos conteúdos serão exibidos na prateleira comum.

Exemplos:

- 5 conteúdos.
- 10 conteúdos.
- 20 conteúdos.
- 50 conteúdos.
- Todos os resultados, quando apropriado.

O limite determina quantos cards de conteúdo serão exibidos ao mesmo tempo, sem alterar ou excluir os dados originais da biblioteca.

Quando houver mais resultados do que o limite configurado, a interface poderá oferecer uma ação para visualizar mais conteúdos, caso esse comportamento seja compatível com a página.

### 7.1. Ciclo e rotação de conteúdo

O ciclo de conteúdo permite renovar periodicamente os filmes e as séries exibidos em uma prateleira comum. Sua finalidade é dar oportunidade para que os títulos compatíveis que ficaram fora do limite atual também sejam apresentados ao longo do tempo.

O ciclo de rotação se aplica somente às prateleiras comuns. Não deverá ser oferecido em Continuar assistindo nem em Coleções personalizadas.

#### 7.1.1. Configuração do ciclo

Nas configurações de uma prateleira comum, o usuário deverá poder:

- Ativar ou desativar o ciclo de conteúdo.
- Definir o intervalo de renovação, por exemplo, a cada 2 dias.
- Definir o limite de cards exibidos por vez, conforme as opções gerais da prateleira.

O intervalo deverá ser configurável; dois dias são apenas um exemplo, não um valor obrigatório.

Quando o ciclo estiver desativado, a prateleira deverá seguir seus critérios de seleção e ordenação sem realizar a renovação periódica definida pelo ciclo.

#### 7.1.2. Funcionamento da rotação

A prateleira deverá selecionar títulos que correspondam aos filtros e às demais regras configuradas, respeitando o limite de cards.

Quando chegar o momento da renovação, o sistema deverá substituir a seleção atual por outra seleção de títulos elegíveis, priorizando os que ainda não foram exibidos no ciclo em andamento.

Exemplo:

- O catálogo local contém 50 filmes de ação.
- A prateleira está configurada para exibir 12 cards.
- No primeiro ciclo, são exibidos 12 filmes.
- No ciclo seguinte, são selecionados outros 12 filmes, evitando repetir os títulos do ciclo anterior e priorizando os ainda não exibidos.
- A rotação continua até que todos os títulos elegíveis tenham sido apresentados.

Assim, os títulos que ultrapassam o limite de 12 cards não ficam permanentemente de fora da prateleira.

#### 7.1.3. Controle de repetição e reinício do ciclo

O sistema deverá acompanhar os títulos apresentados durante o ciclo atual e evitar repetições desnecessárias enquanto houver títulos elegíveis que ainda não tenham sido exibidos.

Quando todos os títulos elegíveis tiverem sido apresentados, o sistema poderá iniciar um novo ciclo de seleção. No início de um novo ciclo, deverá evitar, sempre que possível, repetir imediatamente a seleção exibida no ciclo anterior.

Se houver menos títulos elegíveis do que o limite configurado, a prateleira deverá exibir os títulos disponíveis.

#### 7.1.4. Alterações no catálogo e nos filtros

A rotação deverá utilizar exclusivamente o catálogo local do Atomix.

Quando novos títulos forem adicionados à biblioteca, eles deverão poder participar dos próximos ciclos, desde que atendam aos filtros configurados. A chegada de novos títulos não deverá interromper desnecessariamente a seleção atualmente exibida.

Títulos removidos do catálogo ou que deixarem de atender aos critérios não deverão continuar sendo selecionados.

Se os filtros ou os critérios de seleção forem alterados, o sistema deverá recalcular os títulos elegíveis e ajustar o estado da rotação à nova seleção.

#### 7.1.5. Persistência e consistência

O sistema deverá salvar as configurações do ciclo e as informações necessárias para acompanhar os títulos já apresentados. A rotação não deverá reiniciar indevidamente a cada acesso, atualização da página ou reinicialização do Atomix.

A renovação deverá ocorrer de forma consistente e respeitar o intervalo configurado, o limite de cards e os critérios ativos da prateleira.



## 8. Estilos e layouts dos cards

Os estilos e layouts disponíveis dependem do tipo de prateleira. O sistema deverá exibir somente as opções compatíveis com o tipo selecionado.

### 8.1. Cards de filmes e séries em prateleiras comuns

As prateleiras comuns exibem diretamente cards de filmes e/ou séries selecionados pelos filtros configurados.

Esses cards deverão utilizar as imagens associadas aos próprios títulos, como seus pôsteres. Não haverá configuração individual de imagem ou GIF personalizado para os cards de filmes e séries dentro de uma prateleira comum.

Os estilos disponíveis para esses cards deverão ser definidos pelas opções de apresentação do catálogo. Eles não deverão utilizar os layouts exclusivos das Coleções personalizadas.

### 8.2. Cards de Continuar assistindo

A prateleira Continuar assistindo deverá oferecer dois estilos específicos de card:

- Horizontal.
- Vertical.

Ambos deverão apresentar uma barra de progresso integrada ao card, indicando quanto do conteúdo já foi reproduzido.

A barra deverá representar o progresso efetivo do usuário no conteúdo, e não apenas uma indicação decorativa. Os cards deverão permitir retomar a reprodução a partir da posição salva, quando essa informação estiver disponível.

Esses estilos são variantes próprias de Continuar assistindo, mesmo que compartilhem características visuais com outros cards do Atomix. Não deverão oferecer configuração individual de imagem ou GIF personalizado.

### 8.3. Cards de Coleções personalizadas

Os cards das Coleções personalizadas representam categorias ou agrupamentos de conteúdos, e não filmes ou séries individuais. Por isso, possuem opções visuais próprias.

O usuário poderá escolher individualmente entre:

- **Retangular horizontal:** card em formato de retângulo horizontal, com dimensões e proporções próprias.
- **Circular:** card em formato circular.

O card retangular horizontal não deverá utilizar automaticamente as mesmas dimensões do card horizontal de filme ou série. O card circular deverá apresentar seu conteúdo visual dentro de um formato circular.

Cada card de coleção poderá ter uma imagem ou um GIF personalizado. Essa imagem ou GIF pertence ao card individual, e não à prateleira inteira.

A escolha do layout, da imagem/GIF, do nome e dos critérios de seleção deverá ser independente para cada card. Os layouts retangular horizontal e circular, assim como a imagem/GIF personalizado, são exclusivos das Coleções personalizadas.



## 9. Organização das prateleiras nas páginas



O usuário deverá poder definir em qual página cada prateleira será exibida e em qual posição ela ficará dentro dessa página.



A escolha do tipo de conteúdo não deverá determinar automaticamente a página de destino da prateleira.



### 9.1. Seleção da página de destino



Durante a criação ou edição de uma prateleira, o usuário deverá selecionar a página em que ela será exibida.



A seleção deverá apresentar as páginas disponíveis no sistema, correspondentes às seções de navegação da Top Navbar.



Exemplos:



- Início.

- Filmes.

- Séries.

- Animes.

- Documentários.

- Outras páginas criadas ou habilitadas pelo usuário.



A lista deverá refletir as páginas efetivamente disponíveis na instalação do Atomix.



### 9.2. Tipo de conteúdo e página de destino



O tipo de conteúdo e a página de destino deverão ser configurações independentes.



Exemplos:



- Uma prateleira configurada para filmes poderá ser exibida na página Início ou na página Filmes.

- Uma prateleira configurada para séries poderá ser exibida na página Início ou na página Séries.

- Uma prateleira de animes poderá ser exibida na página Início ou na página Animes.

- Uma prateleira de documentários poderá ser exibida na página Início ou na página Documentários, desde que essas páginas existam e estejam disponíveis.



Esses exemplos representam possibilidades de configuração, não associações obrigatórias.



O sistema deverá validar se o conteúdo selecionado é compatível com a finalidade da prateleira, mas não deverá obrigar que a página de destino tenha o mesmo nome ou tipo do conteúdo.



### 9.3. Posição da prateleira



Depois de selecionar a página de destino, o usuário deverá poder definir a posição da prateleira dentro dela.



Funcionalidades previstas:



- Visualizar as prateleiras associadas à página.

- Alterar a ordem das prateleiras.

- Mover prateleiras por meio de uma interface visual de arrastar e soltar.

- Salvar a nova ordem.

- Ativar ou desativar uma prateleira.

- Alterar a página de destino de uma prateleira existente.



A posição deverá ser independente da ordenação dos cards dentro da prateleira.



### 9.4. Persistência e organização



O sistema deverá salvar a página de destino e a posição de cada prateleira.



Ao reiniciar o Atomix ou acessar novamente a página, a organização configurada deverá ser preservada.



Ao mover uma prateleira para outra página, o sistema deverá atualizar sua associação e sua posição na página de destino.



A alteração não deverá recriar a prateleira nem apagar seus filtros, seu estilo ou as demais configurações.



### 9.5. Validação da página



O sistema deverá impedir que uma prateleira seja associada a uma página inexistente ou indisponível.



Se uma página for desativada ou removida posteriormente, o sistema deverá tratar as prateleiras associadas a ela de maneira controlada, evitando perder suas configurações.



O comportamento específico para esses casos deverá ser definido na especificação de navegação e páginas.



### 9.6. Página de destino e navegação das Coleções personalizadas



A prateleira Coleções personalizadas deverá ser associada a uma página da Top Navbar, assim como os demais tipos de prateleira.



A página de destino determina onde a prateleira será exibida. Ela não determina quais conteúdos serão associados aos cards.



Ao selecionar um card de uma prateleira de Coleções personalizadas, o usuário deverá acessar uma visualização dos conteúdos correspondentes aos critérios daquele card.



Essa visualização deverá permitir identificar os conteúdos da coleção e acessar suas páginas de detalhes, quando disponíveis.



Os critérios do card deverão continuar vinculados a ele, independentemente da página em que a prateleira estiver posicionada.



---



## 10. Prateleiras dinâmicas



As prateleiras dinâmicas deverão atualizar seus resultados conforme os critérios definidos e as informações disponíveis.



### Exemplos



**Adicionados recentemente**



Apresenta conteúdos incorporados recentemente à biblioteca.



**Mais populares**



Apresenta títulos classificados como populares de acordo com a fonte selecionada.



**Continue assistindo**



Apresenta conteúdos cuja reprodução foi iniciada e ainda não foi concluída.



**Recomendados para você**



Apresenta títulos selecionados a partir de critérios de recomendação disponíveis.



**Porque você assistiu a determinado título**



Apresenta conteúdos relacionados a um título utilizado como referência.



### 10.1. Atualização dos resultados



A atualização poderá ocorrer quando:



- A biblioteca for atualizada.

- Os metadados forem modificados.

- O histórico de reprodução mudar.

- As configurações da prateleira forem alteradas.

- Os dados externos forem atualizados.

- O sistema executar uma atualização programada.



A frequência e a estratégia de atualização deverão considerar o desempenho, a disponibilidade das fontes e a necessidade de manter os resultados atualizados.



### 10.2. Cache



O sistema poderá utilizar cache para evitar consultas repetitivas e melhorar o desempenho.



O cache deverá ser invalidado ou atualizado quando alterações relevantes tornarem os resultados anteriores inadequados.



A utilização de cache não deverá impedir que o usuário perceba mudanças importantes na biblioteca ou nas configurações.



---



## 11. Diversidade e repetição de conteúdos



O sistema deverá oferecer mecanismos para reduzir repetições desnecessárias entre prateleiras, principalmente em áreas destinadas à descoberta.



Exemplos:



- Evitar apresentar os mesmos títulos em todas as prateleiras de recomendação.

- Variar gêneros e categorias quando isso fizer sentido.

- Considerar conteúdos que o usuário ainda não assistiu.

- Evitar que popularidade seja o único critério de seleção.

- Permitir priorizar novidades e conteúdos menos explorados.



Essas regras deverão respeitar a finalidade de cada prateleira.



Uma prateleira destinada a apresentar os filmes mais populares, por exemplo, poderá compartilhar títulos com outra prateleira de popularidade.



O objetivo não é proibir toda repetição, mas evitar que a página se torne previsível e pouco útil.



---



## 12. Prateleiras automáticas do sistema



O Atomix poderá disponibilizar prateleiras criadas automaticamente para funções comuns.



Exemplos:



- Continue assistindo.

- Adicionados recentemente.

- Favoritos.

- Mais populares.

- Recomendados para você.

- Conteúdos ainda não assistidos.



Essas prateleiras poderão possuir regras próprias e depender de informações mantidas pelo sistema.



A possibilidade de editar, desativar ou remover cada prateleira automática deverá ser definida de acordo com sua função.



Prateleiras essenciais para uma experiência específica poderão possuir restrições de configuração, desde que isso seja informado claramente ao usuário.



---



## 13. Estado vazio e erros



O sistema deverá tratar situações em que uma prateleira não tenha conteúdos disponíveis.



### Exemplos



- Nenhum título corresponde aos filtros.

- A biblioteca ainda não foi configurada.

- A biblioteca está sendo atualizada.

- Os metadados necessários estão indisponíveis.

- A fonte externa não respondeu.

- O usuário ainda não possui histórico suficiente para determinadas recomendações.



A interface deverá apresentar uma mensagem apropriada para cada situação, quando for possível identificá-la.



A ausência de resultados não deverá ser apresentada automaticamente como um erro técnico.



Quando uma fonte externa estiver indisponível, o sistema deverá continuar utilizando os dados locais disponíveis, sempre que isso for compatível com a configuração da prateleira.



---



## 14. Persistência das configurações

As configurações das prateleiras deverão ser salvas no servidor para que possam ser recuperadas após reinicializações.

As informações persistidas poderão incluir:

**Configurações gerais de cada prateleira**
- Tipo de prateleira.
- Nome, página de destino, estado de ativação e posição.
- Configurações específicas do tipo selecionado.

**Prateleira comum**
- Tipo de conteúdo, filtros, critérios de seleção e ordenação.
- Limite de cards.
- Estado de ativação do ciclo e intervalo de renovação, quando configurados.
- Informações necessárias para acompanhar os títulos já exibidos e evitar repetições desnecessárias durante a rotação.

**Continuar assistindo**
- Layout horizontal ou vertical.
- Informações necessárias para apresentar o progresso individual de reprodução, de acordo com o estado real da reprodução.

**Coleções personalizadas**
- Configuração individual de cada card.
- Nome e tipo de conteúdo de cada coleção.
- Critérios de seleção de conteúdo de cada card.
- Layout individual: retangular horizontal ou circular.
- Imagem ou GIF personalizado de cada card.
- Ordem dos cards dentro da prateleira.

As opções de imagem/GIF personalizado e os layouts retangular horizontal e circular não deverão aparecer nem ser salvos como configurações genéricas aplicáveis a todos os tipos de prateleira.

As configurações deverão ser validadas antes de serem salvas. Uma alteração inválida não deverá substituir silenciosamente uma configuração válida.

As permissões para criar, editar, remover e reorganizar prateleiras deverão respeitar o modelo de usuários e cargos do Atomix.



## 15. Desempenho



O sistema de prateleiras deverá considerar o desempenho desde o planejamento.



### Diretrizes



- Evitar consultas desnecessárias ao banco de dados.

- Evitar consultar fontes externas repetidamente para os mesmos dados.

- Utilizar cache quando apropriado.

- Limitar a quantidade de resultados carregados inicialmente.

- Evitar recalcular todas as prateleiras quando uma alteração afetar apenas parte delas.

- Permitir que páginas sejam exibidas mesmo quando uma prateleira específica falhar.

- Evitar que uma prateleira lenta impeça o carregamento das demais.

- Registrar erros relevantes para diagnóstico.



A estratégia técnica deverá considerar o crescimento da biblioteca e o número de usuários simultâneos.



---



## 16. Segurança e permissões



O servidor deverá validar as operações relacionadas às prateleiras.



### Regras previstas



- Validar os dados enviados durante a criação e edição.

- Verificar se o usuário possui permissão para executar a operação.

- Impedir alterações não autorizadas.

- Validar os critérios de consulta antes de executá-los.

- Evitar que configurações fornecidas pelo usuário resultem em consultas inseguras.

- Respeitar a separação entre configurações globais e configurações pessoais, conforme o modelo de personalização adotado.



A interface poderá ocultar ações indisponíveis ao usuário, mas a autorização deverá ser verificada pelo servidor.



---



## 17. Critérios gerais de aceitação



O sistema de prateleiras deverá atender aos seguintes critérios quando as funcionalidades correspondentes forem implementadas:



- [ ] Selecionar o tipo de prateleira durante a criação.

- [ ] Exibir somente as configurações compatíveis com o tipo selecionado.

- [ ] Criar uma prateleira comum com filtros configuráveis.

- [ ] Criar uma prateleira Continuar assistindo sem os filtros gerais.

- [ ] Exibir a barra de progresso nos cards de Continuar assistindo.

- [ ] Selecionar cards horizontais ou verticais para Continuar assistindo.

- [ ] Criar uma prateleira de Coleções personalizadas com vários cards.

- [ ] Configurar cada card de coleção individualmente.

- [ ] Selecionar layouts retangulares horizontais ou circulares para os cards de coleção.

- [ ] Adicionar uma imagem ou GIF personalizado a cada card de coleção.

- [ ] Definir os critérios e os tipos de conteúdo de cada card de coleção.

- [ ] Abrir a visualização dos conteúdos correspondentes ao selecionar um card de coleção.

- [ ] Preservar as configurações individuais dos cards ao reorganizar a prateleira.



- [ ] Ativar ou desativar o ciclo de conteúdo em uma prateleira comum.
- [ ] Configurar o intervalo de renovação do ciclo.
- [ ] Respeitar o limite de cards em cada ciclo.
- [ ] Priorizar títulos elegíveis que ainda não foram exibidos no ciclo atual.
- [ ] Evitar repetições desnecessárias até que todos os títulos elegíveis tenham sido apresentados.
- [ ] Reiniciar a sequência de rotação quando todos os títulos elegíveis já tiverem sido utilizados.
- [ ] Considerar o catálogo local e os filtros ativos ao selecionar os conteúdos de cada ciclo.
- [ ] Incorporar títulos novos nos próximos ciclos quando atenderem aos critérios da prateleira.
- [ ] Não oferecer o ciclo de rotação como configuração geral para Continuar assistindo ou Coleções personalizadas.
- [ ] Não oferecer imagem/GIF personalizado nem layouts retangular horizontal/circular para prateleiras comuns ou Continuar assistindo.
- [ ] Oferecer imagem/GIF personalizado e layouts retangular horizontal/circular somente nos cards de Coleções personalizadas.

Os critérios deverão ser refinados conforme cada parte do sistema for especificada.



---



## 18. Pontos que ainda precisam ser definidos



Algumas decisões dependem de discussões específicas antes da implementação.



- Como funcionará a interface completa de criação e edição de prateleiras.

- Como será feita a combinação de condições dos filtros.

- Quais fontes externas serão integradas efetivamente.

- Como serão tratadas diferenças entre avaliações fornecidas por fontes distintas.

- Quais estilos de cards estarão disponíveis na primeira versão.

- Quais prateleiras automáticas serão obrigatórias.

- Como funcionará a personalização por usuário.

- Quais regras serão utilizadas para reduzir a repetição de conteúdos.

- Qual será a estratégia de atualização e invalidação do cache.

- Quais operações poderão ser executadas por cada cargo.

- Como serão tratados conteúdos disponíveis no catálogo, mas ausentes na biblioteca.



Esses pontos deverão ser definidos antes de implementar as partes que dependam deles.



---



## 19. Relação com outros documentos

Este documento está relacionado a:

- `01-visao-geral.md` — objetivo e visão geral do Atomix.
- `02-conceitos-fundamentais.md` — definições de prateleira, card, página e componentes.
- `03-experiencia-do-usuario.md` — fluxos e comportamento da experiência do usuário.
- `04-funcionalidades.md` — índice geral das funcionalidades previstas.

---

A especificação descreve o comportamento desejado para o sistema de prateleiras. As funcionalidades listadas deverão ser implementadas de forma incremental, respeitando a arquitetura do Atomix e as decisões que ainda estiverem pendentes.
