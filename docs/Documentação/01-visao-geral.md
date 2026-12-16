# 01 — Visão geral do Atomix

## 1. O que é o Atomix?

O Atomix é uma plataforma de entretenimento pessoal em desenvolvimento, criada para organizar, explorar e reproduzir filmes, séries e outros conteúdos multimídia em uma experiência moderna, dinâmica e personalizável.

O projeto busca combinar a liberdade de gerenciar uma biblioteca própria, como nas plataformas Plex e Jellyfin, com uma experiência de descoberta de conteúdo inspirada em serviços como a Netflix.

Mais do que oferecer um lugar para armazenar e reproduzir arquivos, o Atomix pretende transformar a biblioteca em uma experiência de entretenimento na qual o usuário consiga encontrar conteúdos interessantes, explorar novas possibilidades e decidir o que assistir com mais facilidade.

## 2. O problema que o Atomix pretende resolver

Escolher algo para assistir nem sempre é uma tarefa simples.

Em bibliotecas pessoais, a navegação pode se tornar repetitiva. Os mesmos títulos aparecem constantemente, enquanto outros conteúdos permanecem esquecidos, mesmo quando o usuário possui uma biblioteca extensa.

Em contrapartida, catálogos muito grandes podem apresentar tantas opções que o usuário acaba sem saber por onde começar. Uma grande quantidade de pôsteres não significa necessariamente uma boa experiência de descoberta.

O Atomix busca enfrentar esses dois problemas:

- **Monotonia:** reduzir a repetição excessiva dos mesmos conteúdos durante a navegação.
- **Dificuldade de escolha:** ajudar o usuário a encontrar opções interessantes sem precisar percorrer inúmeras páginas ou prateleiras.
- **Conteúdos esquecidos:** dar visibilidade a filmes e séries que poderiam passar despercebidos.
- **Falta de personalização:** permitir que a organização da plataforma acompanhe as preferências de cada usuário.
- **Experiência rígida:** evitar que todos sejam obrigados a navegar pela mesma estrutura fixa de conteúdo.

## 3. Descoberta inteligente de filmes e séries

Um dos principais objetivos do Atomix é ajudar o usuário a descobrir bons conteúdos para assistir.

A proposta é desenvolver uma experiência de descoberta que vá além de apresentar títulos populares ou ordenar filmes por categorias. O sistema deverá buscar um equilíbrio entre qualidade, afinidade com os interesses do usuário, variedade e novidade.

Para isso, o Atomix pretende evoluir com recursos como:

- Prateleiras dinâmicas com diferentes critérios de seleção.
- Recomendações personalizadas de filmes e séries.
- Coleções temáticas e seleções por gênero.
- Descoberta de títulos pouco explorados ou esquecidos.
- Diferentes formas de organizar e explorar os conteúdos.
- Mecanismos para reduzir a repetição excessiva das mesmas recomendações.

A intenção é que o usuário não precise conhecer antecipadamente o título que deseja assistir. A própria plataforma deverá ajudá-lo a encontrar possibilidades relevantes.

Esses recursos representam objetivos do projeto e deverão ser implementados e aprimorados progressivamente.

## 4. Personalização da experiência

O Atomix tem como princípio permitir que o usuário personalize não apenas a aparência da plataforma, mas também sua estrutura e seu conteúdo.

A proposta contempla três dimensões principais.

### 4.1. Personalização estrutural

O usuário poderá definir as seções de navegação que deseja utilizar na barra de navegação superior, também chamada de Top Navbar.

Exemplos de seções incluem Filmes, Séries, Animes, Desenhos e Documentários. A estrutura não deverá depender exclusivamente de uma lista fixa de seções estabelecida pelos desenvolvedores.

### 4.2. Personalização do conteúdo

Cada seção poderá ter sua própria composição, permitindo definir quais prateleiras, filtros, coleções e outros componentes serão apresentados.

Assim, duas seções poderão ter finalidades e organizações completamente diferentes.

### 4.3. Personalização da apresentação

Além de escolher o que aparece, o usuário poderá configurar como os conteúdos e componentes são apresentados, conforme as opções disponibilizadas pelo Atomix.

O objetivo é oferecer uma plataforma adaptável, em vez de obrigar o usuário a utilizar uma organização única e imutável.

## 5. Uma biblioteca organizada e integrada

O Atomix busca centralizar o gerenciamento e a reprodução dos conteúdos disponíveis nas bibliotecas de mídia configuradas.

A plataforma pretende organizar os títulos e suas informações de maneira consistente, facilitando a navegação entre filmes, séries e outros tipos de conteúdo suportados.

Informações como imagens, sinopses, elenco, gêneros, temporadas e episódios poderão contribuir para uma experiência de exploração mais completa, de acordo com os recursos implementados.

O gerenciamento da biblioteca e os recursos de descoberta deverão trabalhar em conjunto para que o conteúdo disponível não seja apenas armazenado, mas também apresentado de forma útil e organizada.

## 6. Arquitetura e possibilidade de expansão

O Atomix está sendo desenvolvido com uma arquitetura que separa o servidor das interfaces utilizadas para acessar a plataforma.

A proposta é manter uma API central responsável pelos serviços e pelas regras de negócio, permitindo que diferentes clientes possam utilizar o mesmo núcleo do sistema.

Entre as possibilidades futuras estão interfaces para navegadores, computadores, dispositivos móveis e televisores, conforme o desenvolvimento do projeto.

Essa separação busca facilitar a manutenção, a expansão e a evolução da plataforma sem exigir que toda a lógica seja recriada para cada tipo de dispositivo.

## 7. Princípios fundamentais

O desenvolvimento do Atomix deverá ser orientado pelos seguintes princípios:

1. **Descoberta:** ajudar o usuário a encontrar conteúdos relevantes.
2. **Variedade:** evitar que a experiência fique limitada aos mesmos títulos e critérios de seleção.
3. **Personalização:** permitir que a experiência seja adaptada às preferências de cada usuário.
4. **Organização:** facilitar o gerenciamento e a exploração das bibliotecas.
5. **Liberdade:** oferecer controle sobre a estrutura de navegação e a apresentação dos conteúdos.
6. **Consistência:** manter uma experiência coerente entre os diferentes componentes e áreas da plataforma.
7. **Extensibilidade:** desenvolver uma base técnica que permita adicionar novos recursos e clientes.

## 8. Visão de futuro

A visão do Atomix é evoluir para uma plataforma de entretenimento pessoal completa, capaz de combinar gerenciamento de mídia, descoberta de conteúdo, personalização e recursos avançados de reprodução.

O projeto deverá crescer de maneira modular, incorporando novas funcionalidades conforme suas especificações forem definidas e implementadas.

O objetivo não é simplesmente reproduzir o funcionamento de outras plataformas, mas desenvolver uma experiência própria, orientada pela liberdade de personalização e pela facilidade de descobrir o que assistir.

**O Atomix deve ajudar o usuário não apenas a assistir ao que já conhece, mas também a descobrir o que ainda vale a pena conhecer.**

---

**Nota sobre o estado do projeto:** este documento descreve a visão e os objetivos do Atomix. A inclusão de uma funcionalidade nesta documentação não significa que ela já esteja implementada. O estado de cada recurso deverá ser registrado separadamente.