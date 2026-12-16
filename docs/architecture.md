# Arquitetura do Atomix

O Atomix separa a interface, a API e os dados. Qualquer cliente futuro (web, desktop, celular ou TV) deve usar a mesma API NestJS. Regras de negócio não ficam duplicadas no frontend.

```text
[Clientes: web / desktop Windows (Tauri) / TV Android·Fire TV]
                 |
                 v
         NestJS API (:3001)
    /docs  /health  /browse  /hero  /settings
                 |
      +----------+-----------+
      |                      |
 PostgreSQL (:5432)   data/cache (hero e imagens)
```

## Serviços

- **web (`apps/web`)**: interface Next.js. Não acessa o banco nem o TMDB diretamente.
- **desktop (`apps/desktop`)**: cliente Windows (Tauri 2 + WebView2). Carrega a UI web e usa a mesma API; não empacota PostgreSQL/API nesta etapa.
- **tv (`apps/tv`)**: cliente Android TV / Fire TV (Kotlin + WebView). Abre a web com `?client=tv`. **Sem Admin** na interface, mesmo com conta administrador. APK via GitHub Actions.
- **api (`apps/api`)**: catálogo, hero, prateleiras, filtros e cache de mídia. Swagger em `/docs`.
- **db**: PostgreSQL no Docker, reservado para usuários e biblioteca local.
- **cache em disco**: até 5 trailers da hero e imagens de cards, em `apps/api/data` (ou `ATOMIX_DATA_DIR`). Não versionar.
- **configurações**: hero, filtros e prateleiras ficam no PostgreSQL (`AppSetting`) e, se o banco estiver indisponível, em `data/app-state.json`.

## Regras atuais da interface

- A hero só mostra trailer dublado em português do Brasil. Sem biblioteca local, a busca usa o TMDB.
- Cards usam arte local do título se existir; senão baixam da fonte configurada (hoje TMDB) para o cache.
- Filtros e prateleiras são gravados em `data/app-state.json` e editados em Configurações.

## Desenvolvimento diário

1. Subir só o banco: `docker compose up -d`
2. API no Windows: `npm run start:dev` em `apps/api`
3. Web no Windows: `npm run dev` em `apps/web`

A execução completa em contêineres (`docker compose --profile apps up --build`) é opcional. Nesse modo, o Windows é montado em `/media/library-1` via `ATOMIX_MEDIA_HOST_1` no `.env` da raiz. A API no contêiner só autoriza `/media/library-1` e `/media/library-2`.

## Análise de introduções e créditos

A API analisa trechos no próprio servidor, sem enviar áudio para fora. A imagem da API instala o FFmpeg e o `fpcalc` (Chromaprint, licença MIT) com `libchromaprint-tools`. No Windows, a API usa `FFMPEG_PATH`, `FFPROBE_PATH` e `FPCALC_PATH` quando existirem. A abertura compara sequências da impressão digital entre episódios da mesma temporada e edição e fica com o trecho recorrente mais longo, para uma vinheta curta não esconder a abertura. Sem o `fpcalc`, a comparação usa o espectro calculado pelo FFmpeg. A confiança combina o quanto a semelhança passou do limite com a fração de episódios que concordaram; não é uma probabilidade. Créditos podem vir dessa impressão no final ou, na falta dela, de um final escuro com silêncio ou áudio estável. Nenhum dos dois atravessa uma cena posterior. Um resumo não é marcado só por áudio, porque o conteúdo muda a cada episódio.

Os resultados ficam em `data/segments.json` e as tarefas em `data/activities.json`. O PostgreSQL recebe as tabelas aditivas `MediaSegment` e `ActivityTask` na inicialização, sem apagar dados existentes. A página administrativa é Configurações → Atividades (`/configuracoes?secao=atividades`). A biblioteca já cadastrada não é analisada sozinha; arquivos novos podem entrar na fila se a opção estiver ligada.

## Cliente desktop (Windows)

Pré-requisitos, `npm run dev` e build do instalador estão em `apps/desktop/README.md`. O app aponta para a web em `localhost:3000` (dev) ou `127.0.0.1:3000` / `ATOMIX_WEB_URL` (release).

## Fora do escopo nesta etapa

Login Google, scanner completo da biblioteca, IMDb, download automático de arquivo `.mp4` do YouTube, empacotar API/banco no `.exe` e cliente mobile phone nativo.
