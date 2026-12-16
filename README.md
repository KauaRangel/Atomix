# Atomix

Aplicativo de streaming para organizar e reproduzir filmes e séries. Esta etapa contém apenas a estrutura inicial: interface web, API central, PostgreSQL e documentação OpenAPI.

## Arquitetura

| Serviço | Pasta | Porta | Função |
|---|---|---|---|
| Web | `apps/web` | 3000 | Interface Next.js |
| Desktop | `apps/desktop` | — | Cliente Windows (Tauri; carrega a web) |
| API | `apps/api` | 3001 | Regras de negócio (NestJS) |
| Banco | Docker (`db`) | 5432 | PostgreSQL |

Documentação interativa da API: [http://localhost:3001/docs](http://localhost:3001/docs)  
Health check: [http://localhost:3001/health](http://localhost:3001/health)

Detalhes em `docs/architecture.md`.

## Pré-requisitos

- Node.js 24
- npm
- Docker Desktop (para o site, a API e o PostgreSQL)
- Git

## Configuração

1. Copie os arquivos de exemplo (não versionamos credenciais reais):

```powershell
Copy-Item .env.example .env
Copy-Item apps\api\.env.example apps\api\.env
Copy-Item apps\web\.env.example apps\web\.env
```

2. Ajuste as senhas nos arquivos `.env` locais, se quiser.

3. Instale as dependências:

```powershell
cd apps\api
npm install
npx prisma generate

cd ..\web
npm install
```

## Como executar no dia a dia

Na raiz do repositório, um comando sobe o frontend, a API e o PostgreSQL:

```powershell
docker compose up -d
```

Na primeira vez, ou depois de mudar código que entra na imagem, reconstrua:

```powershell
docker compose up -d --build
```

- Interface: http://localhost:3000
- API neste computador: http://127.0.0.1:3001
- Swagger: http://127.0.0.1:3001/docs

O PostgreSQL e a API escutam só em `127.0.0.1`. A interface na porta 3000 encaminha os pedidos e os WebSockets da API para o NestJS dentro da rede do Docker. Quem abre `http://localhost:3000`, ou um domínio apontando para essa porta, não chama a porta 3001 no navegador. O `npm run dev` em `apps/web` continua usando o `NEXT_PUBLIC_API_URL` do `.env`, em geral `http://localhost:3001`.

Para ver os logs e parar:

```powershell
docker compose logs -f
docker compose down
```

O PostgreSQL permanece no volume `atomix_postgres_data`. Contas, configurações e bibliotecas permanecem em `apps/api/data`. Não use `docker compose down -v`: a opção `-v` apaga o volume do banco.

A API no Docker não vê letras de disco do Windows. A mídia entra pelos volumes `/media/library-1` e `/media/library-2`. No `.env` da raiz, `ATOMIX_MEDIA_HOST_1` deve apontar para a pasta real, com barras `/`:

```text
ATOMIX_MEDIA_HOST_1=LETRA:/SUBSTITUA/PELO/CAMINHO/REAL/DA/SUA/PASTA
```

O arquivo `apps/api/data/libraries.json` pode guardar caminhos do Windows. Eles funcionam quando a API roda no Windows. No Docker, cadastre a biblioteca com `/media/library-1` ou uma subpasta.

## Desenvolvimento no Cursor

Para editar com recarga automática, suba só o banco e deixe as portas `3000` e `3001` livres:

```powershell
docker compose up db -d

# terminal 1
cd apps\api
npm run start:dev

# terminal 2
cd apps\web
npm run dev
```

Se o frontend e a API já estiverem em contêineres, pare esses dois antes:

```powershell
docker compose stop web api
```

A porta oficial do painel é **3000**. Não use 3010.

## Cliente Windows (Tauri)

Com a web e a API no ar:

```powershell
cd apps\desktop
npm install
npm run dev
```

Pré-requisitos (Rust, MSVC, WebView2) e build do instalador: `apps/desktop/README.md`.

## Cliente TV (Android TV / Fire TV)

App em `apps/tv` — WebView em modo `?client=tv`, **sem opção Admin**.

1. Gere o APK em GitHub → **Actions** → **Atomix TV APK** (ou baixe o Release).
2. Instale no Fire TV com o app **Downloader**.
3. Informe `http://IP-DO-PC:3000`.

Detalhes: `apps/tv/README.md`.

Se a 3000 estiver ocupada pelo contêiner `atomix-web` e você quiser o `next dev` local, pare o contêiner antes:

```powershell
docker compose stop web
cd apps\web
npm run dev
```

Só em caso excepcional use outra porta (ex.: 3002) e inclua a origem em `apps/api/.env`:

`CORS_ORIGIN=http://localhost:3000,http://localhost:3002`

Com a API no Windows, defina `ATOMIX_LIBRARY_ROOTS` em `apps/api/.env` com o caminho Windows real.

## Testes

```powershell
cd apps\api
npm test
npm run test:e2e

cd ..\web
npm run lint
```

O frontend ainda não possui suíte de testes automatizados nesta etapa.

## Git e GitHub

O repositório Git já existe localmente. Ainda não há remoto configurado.

Quando quiser publicar (não execute isto sem decidir o repositório):

```powershell
git remote add origin https://github.com/SEU_USUARIO/Atomix.git
git add .
git commit -m "Inicializa a estrutura do Atomix com web, API e Postgres."
git push -u origin master
```

Arquivos `.env`, `node_modules`, mídia local e pastas de build estão no `.gitignore`.
