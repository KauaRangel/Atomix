# Biblioteca do Atomix

## 1. Objetivo

A biblioteca é responsável por conectar o Atomix às pastas locais que contêm filmes, séries, temporadas, episódios e outros arquivos de mídia. Ela permite cadastrar múltiplas bibliotecas, identificar os conteúdos, organizar suas informações e manter o catálogo atualizado.

O sistema deve priorizar os dados e arquivos locais sempre que possível, reduzindo consultas externas desnecessárias e permitindo que conteúdos já identificados continuem sendo exibidos mesmo quando não houver conexão com a internet.

## 2. Cadastro de bibliotecas

O Atomix deverá permitir cadastrar mais de uma biblioteca.

Cada biblioteca deverá possuir:

- **Nome de identificação:** nome definido pelo usuário para reconhecer aquela biblioteca dentro do Atomix.
- **Caminho da pasta:** localização da pasta que contém os arquivos de mídia.
- **Estado da biblioteca:** informação sobre disponibilidade e situação da última varredura.
- **Ações de gerenciamento:** opções para iniciar uma varredura, buscar novos conteúdos e configurar a biblioteca.

O nome definido pelo usuário servirá apenas para identificar a biblioteca no Atomix. Ele não deverá substituir nem alterar os títulos reais dos filmes, séries, temporadas ou episódios.

## 3. Identificação dos conteúdos

O Atomix deverá analisar os arquivos e as pastas de cada biblioteca para identificar e organizar os conteúdos encontrados.

A identificação deverá considerar, quando disponíveis:

- Nome do arquivo e da pasta.
- Título do filme ou da série.
- Ano de lançamento.
- Temporada e número do episódio.
- Extensão e características do arquivo de mídia.
- Metadados e identificadores encontrados nos arquivos locais.

O sistema deverá tolerar variações comuns nos nomes dos arquivos, como pontos, hífens, resolução, qualidade, idioma e informações de lançamento.

Também deverá reconhecer a organização de séries por temporadas e episódios e relacionar os arquivos aos respectivos conteúdos.

Quando houver dúvidas ou correspondências ambíguas, o Atomix deverá evitar associar silenciosamente um arquivo ao conteúdo errado.

## 4. Imagens locais e integração com o TMDB

### 4.1. Verificação dos arquivos locais

Antes de consultar o TMDB, o Atomix deverá verificar se a pasta do conteúdo já possui imagens válidas e compatíveis.

Quando encontrar imagens locais adequadas, deverá aproveitá-las e evitar downloads ou consultas desnecessárias.

### 4.2. Busca de imagens ausentes

Quando uma imagem necessária não existir localmente, o Atomix poderá consultar o TMDB para tentar encontrá-la, desde que a integração esteja configurada e disponível.

A imagem obtida deverá corresponder ao conteúdo identificado. Se não for possível confirmar uma correspondência confiável, o sistema não deverá baixar uma imagem potencialmente incorreta.

### 4.3. Salvamento das imagens

Por padrão, as imagens obtidas deverão ser salvas na pasta correspondente ao conteúdo, seguindo convenções de nomes compatíveis com o Jellyfin.

Entre os tipos de imagem que poderão ser utilizados, conforme o conteúdo e a disponibilidade, estão:

- Poster ou capa.
- Imagem de fundo (*backdrop* ou *background*).
- Logo.
- Imagens específicas de temporadas e episódios, quando aplicável.

O Atomix deverá respeitar as convenções adequadas para filmes, séries, temporadas e episódios. Os nomes e os tipos de imagem aceitos devem ser confirmados na documentação oficial do Jellyfin durante a implementação.

O sistema deverá verificar o que já existe antes de baixar arquivos, evitando downloads duplicados. Também deverá tratar falhas de rede ou indisponibilidade do TMDB sem perder imagens locais válidas.

## 5. Metadados locais e arquivos NFO

O Atomix deverá oferecer suporte a arquivos `.nfo` para armazenar ou importar metadados localmente, seguindo convenções compatíveis com o Jellyfin.

Os metadados poderão incluir, quando disponíveis:

- Título e título original.
- Sinopse.
- Ano e data de lançamento.
- Gêneros.
- Classificação indicativa.
- Direção e elenco.
- Identificadores externos, como os utilizados para relacionar um título ao TMDB.
- Informações de temporadas e episódios, quando aplicável.

### 5.1. Prioridade dos metadados

Ao identificar um conteúdo, o Atomix deverá verificar se já existe um arquivo NFO válido e aproveitar seus dados quando forem compatíveis com o conteúdo.

Se faltarem informações necessárias, poderá consultar o TMDB e salvar localmente os metadados obtidos, de acordo com as configurações e as convenções adotadas.

O sistema deverá evitar substituir dados locais válidos sem necessidade. Quando houver conflito entre informações locais e externas, o comportamento deverá seguir uma regra de prioridade definida na implementação.

### 5.2. Relação com o banco de dados do Atomix

Os arquivos NFO deverão complementar o banco de dados do Atomix, não substituí-lo.

O banco de dados continuará responsável pelas informações necessárias ao funcionamento da aplicação. Os arquivos locais servirão para preservar metadados junto à mídia, facilitar o uso offline e favorecer a interoperabilidade com outros sistemas compatíveis.

## 6. Sistema de varredura

O Atomix deverá oferecer mecanismos de varredura para identificar conteúdos e manter o catálogo sincronizado com as pastas cadastradas.

### 6.1. Varredura completa

A varredura completa deverá percorrer a estrutura da biblioteca para verificar os arquivos e as pastas existentes, identificar conteúdos e conferir se as informações registradas continuam correspondendo ao estado atual da biblioteca.

A varredura deverá poder identificar:

- Arquivos novos.
- Arquivos alterados ou substituídos.
- Arquivos movidos ou renomeados.
- Arquivos removidos.
- Pastas de temporadas e episódios que tenham sido adicionadas, alteradas ou removidas.

A varredura completa não deverá refazer consultas ao TMDB nem baixar novamente imagens que já estejam corretas e disponíveis localmente sem uma necessidade identificada.

### 6.2. Busca por novos conteúdos

Além da varredura completa, deverá existir uma ação específica para buscar novos conteúdos na biblioteca.

Essa operação deverá priorizar arquivos que ainda não tenham sido registrados e processados pelo Atomix, evitando repetir desnecessariamente todo o trabalho realizado anteriormente.

Exemplo:

- A biblioteca já possui 1.000 conteúdos identificados.
- O usuário adiciona outros 100 arquivos.
- Ao executar a busca por novos conteúdos, o Atomix deverá priorizar a identificação e o processamento dos novos arquivos, sem repetir desnecessariamente todas as etapas dos 1.000 conteúdos anteriores.

Para isso, o sistema deverá manter registros que ajudem a reconhecer arquivos já analisados, como caminho, tamanho, data de modificação e outros identificadores técnicos adequados.

A otimização não deverá comprometer a detecção de arquivos alterados, substituídos ou movidos.

### 6.3. Progresso e resultado

Durante uma varredura, o Atomix deverá apresentar informações úteis sobre o andamento, como:

- Estado da tarefa.
- Quantidade de arquivos analisados.
- Conteúdos identificados.
- Novos conteúdos encontrados.
- Itens que precisam ser reavaliados.
- Erros ou arquivos que não puderam ser processados.

Ao terminar, deverá apresentar um resumo do resultado. Uma falha em um arquivo não deverá interromper toda a varredura quando for possível continuar com os demais.

## 7. Monitoramento automático da biblioteca

O Atomix deverá monitorar as pastas cadastradas para detectar alterações sem exigir que o usuário inicie manualmente uma varredura a cada inclusão.

Quando um novo conteúdo for adicionado, o comportamento esperado será:

1. Detectar a alteração na pasta.
2. Verificar se o arquivo está pronto para ser processado.
3. Identificar o filme, a série, a temporada ou o episódio.
4. Verificar imagens e metadados locais.
5. Buscar informações externas apenas quando necessário e possível.
6. Salvar localmente os arquivos auxiliares obtidos.
7. Atualizar o catálogo do Atomix para que o conteúdo apareça na interface.

O monitoramento deverá contemplar, quando tecnicamente possível:

- Novos arquivos e pastas.
- Arquivos renomeados ou movidos.
- Arquivos substituídos ou modificados.
- Arquivos removidos.

O sistema deverá lidar com cópias de arquivos que demorem a terminar. Não deverá tentar processar definitivamente um arquivo enquanto ele ainda estiver sendo copiado ou estiver indisponível.

O monitoramento em tempo real poderá depender do sistema operacional, do tipo de disco e de compartilhamentos de rede. Se não for possível monitorar uma localização de forma confiável, o Atomix deverá permitir recorrer a varreduras periódicas ou manuais.

## 8. Atualização e remoção de conteúdos

O catálogo deverá acompanhar as alterações detectadas na biblioteca.

- **Novo arquivo:** identificar e adicionar o conteúdo ao catálogo.
- **Arquivo modificado ou substituído:** reavaliar as informações afetadas.
- **Arquivo movido ou renomeado:** tentar reconhecer o conteúdo existente e atualizar sua localização, evitando criar duplicatas.
- **Arquivo removido:** atualizar o estado do conteúdo no catálogo conforme as regras de gerenciamento da biblioteca.
- **Conteúdo indisponível temporariamente:** evitar removê-lo imediatamente por causa de uma falha momentânea de acesso à pasta.

A remoção de um arquivo de mídia não deverá apagar automaticamente outros arquivos pessoais da pasta. A exclusão de imagens, NFOs ou outros arquivos auxiliares deverá seguir uma regra explícita e segura.

## 9. Funcionamento sem internet

O Atomix deverá continuar exibindo conteúdos já identificados quando estiver sem conexão com a internet, desde que os arquivos de mídia e os dados locais estejam acessíveis.

O funcionamento offline deverá aproveitar:

- Metadados registrados no banco de dados.
- Arquivos NFO existentes.
- Imagens e logos armazenados localmente.
- Relações entre séries, temporadas e episódios já identificadas.
- Caminhos locais dos arquivos de mídia.

Sem conexão, novas consultas ao TMDB não estarão disponíveis. O Atomix deverá preservar os dados existentes e não ocultar conteúdos já cadastrados apenas porque uma fonte externa está indisponível.

Quando a conexão voltar, o sistema poderá retomar as tarefas externas pendentes sem duplicar downloads ou perder informações locais válidas.

## 10. Otimização e prevenção de trabalho duplicado

O sistema de biblioteca deverá ser projetado para reduzir o processamento repetido e o uso desnecessário de recursos.

Deverá:

- Registrar o estado de processamento dos arquivos.
- Evitar identificar novamente, sem necessidade, arquivos que não mudaram.
- Evitar consultar o TMDB quando os metadados locais já forem suficientes.
- Evitar baixar novamente imagens que já estejam válidas.
- Processar novamente os itens quando houver sinais de alteração ou inconsistência.
- Permitir que uma varredura seja retomada ou continue após falhas, quando tecnicamente possível.
- Registrar erros para que possam ser analisados sem bloquear o processamento dos demais arquivos.

Os critérios exatos de comparação de arquivos e de invalidação de dados deverão ser definidos durante a implementação, equilibrando desempenho e confiabilidade.

## 11. Configurações e controles da biblioteca

A interface de gerenciamento deverá permitir ao usuário:

- Cadastrar uma biblioteca.
- Definir seu nome de identificação.
- Selecionar ou informar o caminho da pasta.
- Consultar o estado da biblioteca.
- Iniciar uma varredura completa.
- Buscar novos conteúdos.
- Consultar o progresso e o resultado das tarefas.
- Visualizar erros encontrados durante o processamento.

Configurações adicionais, como frequência de varreduras periódicas, comportamento de atualização de metadados e tratamento de arquivos ausentes, poderão ser detalhadas em uma etapa posterior.

## 12. Critérios de aceitação

A implementação da biblioteca será considerada alinhada a esta especificação quando:

- [ ] O usuário puder cadastrar mais de uma biblioteca.
- [ ] O nome personalizado servir apenas para identificar a biblioteca.
- [ ] O Atomix identificar filmes, séries, temporadas e episódios nas pastas cadastradas.
- [ ] O sistema aproveitar imagens locais válidas antes de buscar imagens externas.
- [ ] As imagens ausentes puderem ser obtidas do TMDB e salvas localmente, seguindo as convenções definidas.
- [ ] O sistema oferecer suporte a metadados locais por meio de arquivos NFO.
- [ ] O catálogo puder ser atualizado por varredura completa.
- [ ] Houver uma ação para buscar novos conteúdos sem repetir desnecessariamente o processamento de todos os itens existentes.
- [ ] O monitoramento automático puder detectar novos conteúdos nas localizações compatíveis.
- [ ] Alterações, movimentações e remoções forem tratadas sem criar duplicatas desnecessárias.
- [ ] Conteúdos já identificados continuarem visíveis quando a internet estiver indisponível, desde que os dados e arquivos locais estejam acessíveis.
- [ ] Falhas em arquivos ou fontes externas não interromperem desnecessariamente o processamento do restante da biblioteca.
- [ ] O usuário puder consultar o progresso e o resultado das varreduras.

## 13. Relação com outras funcionalidades

A biblioteca fornece os conteúdos locais utilizados pelas demais áreas do Atomix.

- **Prateleiras:** utilizam o catálogo local para exibir filmes e séries que atendam aos critérios configurados.
- **Hero:** poderá utilizar os conteúdos identificados na biblioteca e os metadados disponíveis para selecionar títulos e associar trailers.
- **Cards:** utilizam títulos, imagens, logos e outras informações do conteúdo.
- **Página de detalhes:** utiliza sinopse, ano, gêneros, elenco, informações técnicas e demais metadados disponíveis.
- **Player:** utiliza os caminhos dos arquivos de mídia identificados pela biblioteca.
- **Administração:** poderá apresentar o estado das bibliotecas, o progresso das varreduras e os erros de processamento.

A biblioteca é responsável por identificar e manter os conteúdos locais organizados; cada funcionalidade consumidora será responsável pela forma como apresenta ou utiliza esses dados.
