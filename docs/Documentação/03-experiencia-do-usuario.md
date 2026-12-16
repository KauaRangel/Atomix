# 03 — Experiência do usuário

## 1. Objetivo

Este documento descreve os principais fluxos de interação do usuário com o Atomix, desde a configuração inicial da instalação até o uso cotidiano da plataforma.

O objetivo é estabelecer uma experiência simples, organizada, segura e intuitiva, evitando configurações desnecessárias e permitindo que o administrador personalize o ambiente de acordo com suas preferências.

Este documento também define como deverá funcionar o cadastro de novos usuários, incluindo a notificação ao administrador, a aprovação ou recusa das solicitações e a expiração automática de solicitações que permanecerem sem decisão.

Os fluxos descritos representam o comportamento desejado para o Atomix. Sua documentação não significa que todas essas funcionalidades já estejam implementadas.

## 2. Primeira inicialização do Atomix

### 2.1. Identificação de uma instalação nova

Na primeira vez em que o servidor Atomix for iniciado, o sistema deverá verificar se a configuração inicial já foi concluída e se existe uma conta administrativa inicial.

Se a instalação ainda não tiver sido inicializada, o usuário deverá ser direcionado para o assistente de configuração inicial.

Nesse primeiro acesso, a plataforma ainda não deverá exibir a experiência normal de navegação do Atomix.

O assistente deverá conduzir o responsável pela instalação por etapas organizadas, indicando o progresso e permitindo compreender o que precisa ser configurado.

A criação da primeira conta administrativa deverá ser tratada como uma etapa especial da inicialização, distinta do cadastro público de novos usuários descrito posteriormente neste documento.

### 2.2. Etapa 1 — Criação do primeiro usuário administrador

A primeira tela deverá permitir a criação da conta inicial do Atomix.

Campos obrigatórios:

- Nome de usuário.
- E-mail.
- Senha.
- Confirmação de senha.

O sistema deverá validar os dados antes de permitir o avanço.

Regras:

- O nome de usuário deverá respeitar os critérios de formato e unicidade definidos pelo sistema.
- O e-mail deverá possuir um formato válido e atender às regras de unicidade da conta.
- A senha deverá cumprir os requisitos mínimos de segurança.
- A confirmação de senha deverá coincidir com a senha informada.
- Erros de validação deverão ser apresentados de maneira clara, próximos aos campos correspondentes.
- A senha nunca deverá ser armazenada em texto puro.
- A criação da conta deverá ocorrer no servidor, e não somente na interface web.

**Cargo inicial:** a primeira conta criada durante a configuração inicial deverá receber automaticamente o cargo de Administrador.

Esse comportamento deverá ser controlado pelo servidor. A interface não poderá permitir que um visitante obtenha privilégios administrativos por meio de uma requisição manipulada.

A primeira conta administrativa não deverá depender da aprovação de outra conta, pois será responsável por inicializar e administrar a instalação.

Essa exceção deverá existir somente durante a inicialização legítima de uma instalação nova. Depois que a instalação estiver inicializada, novos usuários deverão seguir o processo de solicitação e aprovação descrito na seção 5.

O sistema deverá impedir que visitantes reabram o assistente de inicialização para criar contas administrativas adicionais.

### 2.3. Etapa 2 — Configuração das bibliotecas

Após a criação do administrador, o sistema deverá apresentar a etapa de configuração das bibliotecas de mídia.

Uma biblioteca representa um conjunto organizado de arquivos de mídia que o Atomix poderá analisar para identificar, catalogar e disponibilizar conteúdos.

O administrador deverá poder adicionar uma ou mais bibliotecas, conforme os recursos suportados pela instalação.

Cada biblioteca deverá permitir configurar, conforme aplicável:

- Nome da biblioteca.
- Tipo de conteúdo, como filmes, séries ou outros tipos suportados.
- Um ou mais caminhos de pastas que serão analisados.
- Opções de identificação e organização dos arquivos, quando disponíveis.

O sistema deverá validar os caminhos informados e verificar se o servidor possui permissão para acessá-los.

A interface deverá explicar os erros de acesso ou de configuração sem exigir que o usuário compreenda detalhes técnicos desnecessários.

A configuração inicial deverá distinguir a biblioteca configurada dos conteúdos já identificados. A análise dos arquivos poderá levar algum tempo e não deverá ser apresentada como concluída antes de realmente terminar.

Se o administrador ainda não quiser adicionar uma biblioteca, o comportamento deverá ser definido de forma explícita pela experiência de configuração. Caso seja permitido avançar sem bibliotecas, o Atomix deverá continuar acessível para que o administrador possa configurá-las posteriormente.

### 2.4. Etapa 3 — Criação das seções de navegação

Após configurar as bibliotecas, o administrador deverá configurar as seções de navegação que serão exibidas na barra de navegação superior (Top Navbar).

As seções de navegação definem quais áreas principais estarão disponíveis na interface do Atomix.

Exemplos:

- Início.
- Filmes.
- Séries.
- Animes.
- Desenhos.
- Minha biblioteca.
- Outras seções personalizadas pelo administrador.

Os exemplos acima não deverão ser tratados como uma lista obrigatória e fixa. A intenção é permitir que o administrador defina a estrutura de navegação adequada à sua instalação.

Para cada seção, a interface deverá permitir configurar, conforme os recursos implementados:

- Nome exibido na barra de navegação.
- Tipo ou finalidade da seção.
- Se a seção estará habilitada.
- Sua posição em relação às demais seções.
- A página ou estrutura de conteúdo associada a ela.

A interface deverá explicar que criar uma seção de navegação não é necessariamente o mesmo que adicionar uma biblioteca. Uma seção define uma área de navegação; uma biblioteca define de onde os arquivos de mídia são obtidos.

A possibilidade de criar seções personalizadas não deverá implicar que todos os tipos de página e componentes já estejam disponíveis. O sistema deverá oferecer somente configurações que consiga processar corretamente.

### 2.5. Etapa 4 — Revisão e conclusão

Antes de finalizar o assistente, o Atomix deverá apresentar um resumo das principais configurações realizadas.

O resumo poderá incluir:

- Conta de administrador criada.
- Bibliotecas adicionadas.
- Seções de navegação configuradas.

O administrador deverá poder revisar as informações e voltar às etapas anteriores quando necessário, sem perder os dados já preenchidos.

Ao confirmar a conclusão, o sistema deverá persistir o estado de inicialização concluída e impedir que o assistente seja apresentado novamente como se a instalação fosse nova.

### 2.6. Redirecionamento para o login

Após a conclusão bem-sucedida da configuração inicial, o usuário deverá ser encaminhado para a tela de login.

A tela deverá permitir que ele entre com as credenciais da conta administrativa criada anteriormente.

Depois de uma autenticação bem-sucedida, o sistema deverá direcioná-lo para a experiência normal do Atomix, respeitando as permissões da conta e as configurações da instalação.

O login deverá ser uma etapa distinta da configuração inicial. Criar a conta administrativa não deverá significar que uma sessão autenticada permanecerá aberta indefinidamente.

A conclusão da configuração inicial também deverá habilitar o fluxo normal de cadastro de novos usuários, conforme as regras de aprovação estabelecidas neste documento.

## 3. Interrupção e retomada da configuração

O assistente de configuração inicial deverá considerar que o administrador pode fechar o navegador, perder a conexão ou interromper o processo antes de concluí-lo.

O sistema deverá preservar, no servidor, os dados que já tenham sido salvos com sucesso.

Quando o administrador retornar, o Atomix deverá verificar o estado real da configuração e permitir a retomada do processo, quando aplicável, em vez de reiniciar tudo indiscriminadamente.

As regras de retomada deverão considerar:

- Se a conta administrativa inicial já foi criada.
- Quais bibliotecas foram efetivamente salvas.
- Quais seções de navegação foram efetivamente configuradas.
- Se a configuração inicial foi concluída.

O sistema não deverá criar contas administrativas duplicadas nem perder configurações já confirmadas devido a uma simples atualização da página.

Se ocorrer uma falha durante uma etapa, a interface deverá informar o problema e permitir uma nova tentativa segura.

O assistente de inicialização não deverá ser utilizado como um mecanismo de cadastro de usuários comuns após a instalação estar concluída.

## 4. Comportamento após a configuração inicial

Depois que a instalação estiver configurada:

- O assistente inicial não deverá voltar a aparecer em acessos normais.
- O usuário deverá acessar a tela de login quando não possuir uma sessão válida.
- Após autenticar-se, deverá visualizar as seções disponíveis para sua conta.
- O administrador deverá poder modificar as bibliotecas e as seções de navegação posteriormente, por meio das configurações apropriadas.
- Alterações futuras não deverão exigir que toda a instalação seja configurada novamente.
- O sistema deverá verificar permissões no servidor para operações administrativas.
- Novos usuários deverão utilizar o cadastro normal, sujeito à aprovação do administrador.
- Solicitações de cadastro pendentes, recusadas ou expiradas não deverão conceder acesso à plataforma.

A ausência de bibliotecas, de resultados no catálogo ou de determinados metadados não deverá impedir o acesso às configurações administrativas.

A interface deverá apresentar estados vazios e mensagens explicativas quando ainda não houver conteúdo disponível.

## 5. Cadastro de usuários e aprovação pelo administrador

### 5.1. Disponibilidade do cadastro

Depois que a configuração inicial estiver concluída, o Atomix deverá disponibilizar uma tela de cadastro para visitantes que desejem criar uma conta, quando essa funcionalidade estiver habilitada.

Essa tela será independente do assistente de configuração inicial.

O cadastro público não deverá criar contas administrativas nem permitir que o visitante escolha o próprio cargo ou suas permissões.

O primeiro administrador será criado durante a inicialização da instalação. Os demais usuários deverão passar pelo processo de aprovação administrativa descrito nas próximas seções.

### 5.2. Solicitação de cadastro

O formulário de cadastro deverá solicitar:

- Nome de usuário.
- E-mail.
- Senha.
- Confirmação de senha.

Ao preencher e enviar o formulário, o visitante estará solicitando a criação de uma conta.

**Enviar o formulário não significa que a conta foi aprovada nem que o usuário já pode acessar o Atomix.**

Após o envio válido, o sistema deverá registrar a solicitação no servidor com o estado **Pendente de aprovação**.

A interface deverá informar claramente ao visitante que sua solicitação foi recebida e que o acesso depende da decisão de um administrador.

O sistema deverá validar os dados, verificar os critérios de unicidade e proteger as credenciais. A senha deverá ser armazenada de forma segura, nunca em texto puro.

Enquanto a solicitação estiver pendente, o visitante não poderá:

- Fazer login na plataforma.
- Acessar páginas protegidas.
- Utilizar os recursos do Atomix que exigem uma conta autorizada.
- Obter permissões ou cargos antes da aprovação.

O estado pendente deverá ser aplicado e validado pelo servidor. Não deverá depender somente de uma mensagem ou de um bloqueio visual na interface.

### 5.3. Notificação ao administrador

Sempre que um visitante enviar uma solicitação válida de cadastro, o Atomix deverá notificar o administrador para que ele possa avaliar o pedido.

A notificação deverá indicar que existe uma nova solicitação aguardando decisão e permitir que o administrador acesse os detalhes necessários para avaliá-la.

O administrador deverá poder consultar, conforme aplicável:

- Nome de usuário solicitado.
- E-mail informado.
- Data e hora da solicitação.
- Estado atual do cadastro.
- Prazo restante para a decisão, quando aplicável.

A interface administrativa deverá oferecer ações claras para **aprovar** ou **recusar** a solicitação.

O mecanismo de notificação poderá evoluir conforme os canais disponíveis no Atomix. Independentemente do canal utilizado, a solicitação deverá permanecer registrada no servidor para que não dependa exclusivamente da exibição de uma notificação na interface.

Uma falha no envio ou na exibição de uma notificação não poderá aprovar automaticamente a conta nem liberar o acesso do visitante.

### 5.4. Aprovação do cadastro

Quando o administrador aprovar uma solicitação dentro do prazo permitido, o sistema deverá registrar a decisão e autorizar a conta para utilização.

Após a aprovação:

- A solicitação deverá deixar de estar pendente.
- A conta deverá passar ao estado aprovado ou ativo, conforme o modelo de estados adotado.
- O usuário poderá fazer login com suas credenciais.
- O acesso deverá respeitar os cargos e as permissões atribuídos à conta.

A aprovação deverá ser confirmada e persistida pelo servidor antes de o sistema considerar a conta autorizada.

A aprovação de um cadastro comum não deverá conceder automaticamente o cargo de Administrador. O usuário deverá receber o cargo padrão definido pelo Atomix, respeitando as regras de permissões da instalação.

### 5.5. Recusa do cadastro pelo administrador

Quando o administrador recusar uma solicitação, o sistema deverá registrar a decisão e impedir que aquela conta seja utilizada para acessar o Atomix.

Após a recusa:

- A solicitação deverá deixar de estar pendente.
- O estado deverá ser registrado como recusado.
- O usuário não poderá fazer login com aquela conta.
- A solicitação não poderá ser aprovada implicitamente por uma tentativa de login ou por uma requisição manipulada.

A interface deverá informar ao visitante que o cadastro não foi aprovado, sem revelar informações administrativas ou detalhes internos desnecessários.

As regras para uma eventual nova solicitação deverão ser definidas separadamente, incluindo o tratamento de e-mails e nomes de usuário associados a solicitações anteriores.

### 5.6. Expiração automática de solicitações pendentes

Toda solicitação de cadastro deverá possuir um prazo máximo de espera por uma decisão administrativa.

O prazo exato ainda deverá ser definido. Ele poderá ser estabelecido por uma regra padrão do Atomix ou por uma configuração administrativa, caso essa opção seja implementada.

Se o administrador não aprovar nem recusar a solicitação até o término do prazo, o sistema deverá recusá-la automaticamente por expiração.

**A ausência de uma decisão não significa que o cadastro foi aprovado.**

Durante o período de espera:

- A solicitação permanecerá pendente.
- O usuário continuará sem autorização para login.
- O administrador poderá aprovar ou recusar a solicitação enquanto o prazo estiver válido.
- O sistema deverá controlar o prazo com base em informações registradas no servidor, e não no relógio ou no estado da página do visitante.

Quando o prazo expirar:

- A solicitação deverá passar para o estado expirado ou recusado por expiração, conforme o modelo de dados adotado.
- O usuário não poderá entrar na plataforma utilizando aquela solicitação.
- A solicitação não poderá continuar sendo aprovada como se ainda estivesse pendente.
- O estado final deverá ser persistido no servidor.
- A interface deverá informar que o prazo para aprovação terminou e que o cadastro não foi autorizado.

A expiração deverá ser processada de maneira confiável no servidor, sem depender de o visitante manter a página aberta ou de o administrador acessar a plataforma.

Caso o servidor permaneça desligado durante o momento em que uma solicitação deveria expirar, o sistema deverá identificar e processar as solicitações vencidas quando voltar a funcionar, antes de permitir qualquer decisão incompatível com o prazo encerrado.

Uma solicitação expirada não deverá ser reativada por acidente. Se o sistema permitir uma nova tentativa de cadastro, ela deverá seguir as regras definidas para novas solicitações.

### 5.7. Estados das solicitações de cadastro

O processo deverá utilizar estados explícitos para evitar que uma solicitação pendente seja confundida com uma conta autorizada.

| Estado | Significado | Pode fazer login? |
|---|---|---|
| Pendente | Aguardando decisão do administrador, dentro do prazo | Não |
| Aprovada/ativa | Cadastro autorizado pelo administrador | Sim, após autenticação válida |
| Recusada | Cadastro recusado pelo administrador | Não |
| Expirada | Prazo encerrado sem aprovação | Não |

As transições deverão obedecer às seguintes regras:

- Uma solicitação pendente poderá ser aprovada ou recusada enquanto estiver dentro do prazo.
- Uma solicitação pendente que ultrapassar o prazo deverá ser expirada automaticamente.
- Uma solicitação recusada não poderá ser utilizada para login.
- Uma solicitação expirada não poderá ser utilizada para login.
- Uma solicitação já finalizada não poderá ser alterada por uma ação atrasada ou duplicada como se ainda estivesse pendente.
- O servidor deverá verificar o estado atual e o prazo antes de aceitar uma decisão administrativa.

Se uma aprovação e a expiração ocorrerem praticamente ao mesmo tempo, o servidor deverá aplicar uma única decisão válida, respeitando o prazo e impedindo transições conflitantes.

### 5.8. Segurança e controle administrativo

A aprovação e a recusa de cadastros deverão ser operações protegidas por autenticação e autorização.

Somente administradores autorizados poderão decidir sobre as solicitações.

O sistema deverá garantir que:

- Visitantes não possam aprovar seus próprios cadastros.
- Uma solicitação pendente não conceda acesso à plataforma.
- Uma solicitação recusada ou expirada não permita login.
- Alterações de estado sejam validadas e persistidas pelo servidor.
- A expiração não dependa da interface do usuário.
- Credenciais sejam armazenadas de forma segura.
- O cargo de Administrador não possa ser atribuído pelo formulário público de cadastro.
- A aprovação de uma conta comum não conceda privilégios administrativos automaticamente.
- A reabertura do assistente de inicialização não permita criar administradores adicionais.
- Ações administrativas não possam aprovar solicitações já expiradas.
- Falhas de notificação ou de comunicação não liberem o acesso indevidamente.

A interface deverá apresentar mensagens claras sobre o estado da solicitação, sem expor informações sensíveis ou detalhes internos de segurança.

## 6. Experiência de login

A tela de login deverá ser simples, clara e coerente com a identidade visual do Atomix.

Ela deverá permitir que o usuário informe suas credenciais e receba mensagens compreensíveis em situações como:

- Campos obrigatórios não preenchidos.
- Credenciais inválidas.
- Falha temporária de comunicação com o servidor.
- Conta sem permissão para acessar determinada área.
- Sessão expirada.
- Cadastro ainda aguardando aprovação.
- Cadastro recusado ou expirado.

O sistema deverá verificar no servidor se a conta está autorizada a entrar. A existência de nome de usuário, e-mail ou senha cadastrados não será suficiente para conceder acesso.

Solicitações pendentes, recusadas ou expiradas não deverão iniciar uma sessão autenticada.

As mensagens não deverão revelar informações sensíveis, como senhas ou detalhes internos desnecessários da autenticação.

O comportamento de recuperação de senha, autenticação externa e outras opções de login deverá ser definido em especificações próprias, quando essas funcionalidades forem planejadas.

## 7. Experiência após entrar no Atomix

Depois de entrar na plataforma, o usuário deverá encontrar uma interface coerente com a configuração existente.

A experiência deverá considerar:

- Barra de navegação superior com as seções habilitadas.
- Páginas compostas conforme a estrutura configurada.
- Bibliotecas e conteúdos disponíveis para a conta.
- Componentes de descoberta, como prateleiras, filtros e áreas de destaque, quando configurados e disponíveis.
- Acesso às configurações conforme o cargo e as permissões do usuário.

O Atomix deverá evitar telas desnecessariamente vazias ou mensagens genéricas quando uma funcionalidade não estiver disponível.

Quando não houver conteúdo para exibir, a interface deverá explicar a situação e, quando apropriado, indicar a próxima ação possível, como adicionar uma biblioteca ou ajustar uma configuração.

A experiência de descoberta deverá ajudar o usuário a encontrar filmes e séries relevantes sem tornar a navegação repetitiva ou excessivamente complexa.

## 8. Personalização posterior

O assistente inicial deverá estabelecer apenas a configuração básica necessária para começar a usar o Atomix.

A personalização mais avançada deverá estar disponível posteriormente nas áreas apropriadas da plataforma.

Isso inclui, conforme as funcionalidades forem implementadas:

- Criar, editar, ordenar, habilitar e desabilitar seções de navegação.
- Configurar a composição das páginas.
- Adicionar, remover e reorganizar componentes.
- Criar e personalizar prateleiras.
- Ajustar filtros e critérios de descoberta.
- Modificar as configurações das bibliotecas.
- Gerenciar usuários e analisar solicitações de cadastro.
- Aprovar ou recusar solicitações de novos usuários, respeitando o prazo definido.

A alteração de uma configuração deverá produzir efeitos coerentes com o seu escopo, sem modificar indevidamente configurações independentes.

O gerenciamento de usuários deverá permanecer acessível aos administradores autorizados, mesmo quando o catálogo estiver indisponível ou quando houver falhas na identificação de mídia.

## 9. Princípios de experiência do usuário

Todos os fluxos do Atomix deverão seguir estes princípios:

1. **Clareza:** o usuário deve compreender o que está configurando e por quê.
2. **Progressão:** tarefas complexas devem ser divididas em etapas compreensíveis.
3. **Persistência:** dados salvos com sucesso não devem ser perdidos sem motivo.
4. **Recuperação:** erros e interrupções devem permitir uma retomada segura sempre que possível.
5. **Segurança:** operações sensíveis devem ser validadas no servidor.
6. **Independência:** uma falha no catálogo ou na identificação de mídia não deve bloquear configurações não relacionadas.
7. **Personalização:** a estrutura do Atomix deve poder evoluir sem obrigar o usuário a refazer toda a instalação.
8. **Consistência:** mensagens, formulários, navegação e estados vazios devem seguir os mesmos padrões de interface.
9. **Transparência:** o sistema deve diferenciar uma configuração salva de uma tarefa ainda em andamento.
10. **Simplicidade:** a interface deve evitar exigir conhecimentos técnicos quando puder orientar o usuário de maneira clara.
11. **Acesso controlado:** criar uma conta não deverá significar acesso imediato; o sistema deverá respeitar o estado de aprovação.
12. **Decisões com prazo:** solicitações pendentes deverão possuir um prazo definido e ser encerradas automaticamente quando esse prazo terminar sem aprovação.

## 10. Relação com outros documentos

Este documento complementa:

- `01-visao-geral.md`: apresenta a visão e os objetivos do Atomix.
- `02-conceitos-fundamentais.md`: define os conceitos usados nos fluxos, como biblioteca, seção de navegação, página e prateleira.

As regras detalhadas de autenticação, cargos, permissões, bibliotecas, catálogo, gerenciamento de usuários e personalização deverão ser aprofundadas nos documentos específicos dessas funcionalidades.

## 11. Observação sobre implementação

Este documento define o comportamento esperado da experiência do usuário. Ele não afirma que todos os fluxos descritos estejam implementados atualmente.

O prazo de expiração das solicitações de cadastro permanece uma decisão a ser definida antes da implementação final dessa regra.

Antes de implementar ou modificar qualquer parte do projeto, deve-se verificar a arquitetura e o código existentes, preservar os componentes e as regras já estabelecidos e propor as mudanças necessárias sem recriar o projeto nem substituir arquivos sem autorização.