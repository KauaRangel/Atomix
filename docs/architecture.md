# Arquitetura do Atomix

O Atomix separa a interface, a API e os dados. Qualquer cliente futuro (web, desktop, celular ou TV) deve usar a mesma API NestJS. Regras de negócio não ficam duplicadas no frontend.

```text
[Clientes: web / futuro desktop, mobile, TV]
                 |
                 v
         NestJS API (:3001)
           /docs  /health
                 |
                 v
         PostgreSQL (:5432)
```

## Serviços

- **web (`apps/web`)**: interface Next.js. Não acessa o banco diretamente.
- **api (`apps/api`)**: autenticação, biblioteca, prateleiras e progresso (quando existirem). Swagger em `/docs`.
- **db**: PostgreSQL no Docker. Persistência de usuários, configurações, metadados e prateleiras.

## Desenvolvimento diário

1. Subir só o banco: `docker compose up -d`
2. API no Windows: `npm run start:dev` em `apps/api`
3. Web no Windows: `npm run dev` em `apps/web`

A execução completa em contêineres (`docker compose --profile apps up --build`) é opcional.

## Fora do escopo desta etapa

Autenticação, login Google, TMDB, scanner de mídia, prateleiras, player e clientes nativos.
