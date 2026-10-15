# Atomix

Aplicativo de streaming para organizar e reproduzir filmes e séries. Esta etapa contém apenas a estrutura inicial: interface web, API central, PostgreSQL e documentação OpenAPI.

## Arquitetura

| Serviço | Pasta | Porta | Função |
|---|---|---|---|
| Web | `apps/web` | 3000 | Interface Next.js |
| API | `apps/api` | 3001 | Regras de negócio (NestJS) |
| Banco | Docker (`db`) | 5432 | PostgreSQL |

Documentação interativa da API: [http://localhost:3001/docs](http://localhost:3001/docs)  
Health check: [http://localhost:3001/health](http://localhost:3001/health)

Detalhes em `docs/architecture.md`.

## Pré-requisitos

- Node.js 24
- npm
- Docker Desktop (para o PostgreSQL)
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

O banco fica no Docker. Frontend e backend rodam no Windows.

```powershell
# na raiz do repositório
docker compose up -d

# terminal 1
cd apps\api
npm run start:dev

# terminal 2
cd apps\web
npm run dev
```

- Interface: http://localhost:3000
- API: http://localhost:3001
- Swagger: http://localhost:3001/docs

Se a porta 3000 já estiver em uso (por exemplo pelo Docker Desktop), suba o frontend em outra porta:

```powershell
cd apps\web
npx next dev --port 3002
```

Nesse caso, inclua a origem extra em `apps/api/.env`:

`CORS_ORIGIN=http://localhost:3000,http://localhost:3002`

Para parar o banco: `docker compose down`  
O volume `atomix_postgres_data` guarda os dados. Não use `docker compose down -v` a menos que queira apagar o banco.

## Execução completa em contêineres (opcional)

```powershell
docker compose --profile apps up --build
```

`docker compose up` **não** sobe web e API; eles usam o profile `apps`.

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
