# Atomix Desktop (Windows)

Cliente Windows do Atomix feito com **Tauri 2**. É uma janela nativa (WebView2) que carrega a mesma interface web e usa a API central — sem duplicar regras de negócio.

## O que este app faz

- Abre o Atomix em uma janela desktop.
- Em desenvolvimento: `http://localhost:3000`
- Em release: `http://127.0.0.1:3000` (ou a URL em `ATOMIX_WEB_URL`)

O app **não** sobe API, PostgreSQL nem FFmpeg. Suba o servidor Atomix antes (Docker ou dev local).

## Pré-requisitos

1. **Node.js 24** e npm  
2. **Rust** (stable) — [rustup](https://rustup.rs/)  
3. **Visual Studio Build Tools** com workload “Desktop development with C++” (MSVC)  
4. **WebView2 Runtime** — costuma já vir no Windows 10/11; se faltar, o instalador NSIS pode baixar o bootstrapper  
5. **Atomix no ar** — web na porta 3000 e API na 3001

## Configuração

```powershell
cd apps\desktop
npm install
```

## Desenvolvimento

1. Na raiz do repositório:

```powershell
docker compose up -d
```

2. No cliente:

```powershell
cd apps\desktop
npm run dev
```

A janela “Atomix” deve abrir com a home.

URL customizada (opcional):

```powershell
$env:ATOMIX_WEB_URL = "http://127.0.0.1:3000"
npm run dev
```

## Build / instalador

Com o MSVC no PATH (Developer PowerShell / VsDevCmd):

```powershell
cd apps\desktop
npm run build
```

Artefatos típicos:

- `src-tauri\target\release\atomix-desktop.exe`
- `src-tauri\target\release\bundle\nsis\Atomix_0.1.0_x64-setup.exe`
- `src-tauri\target\release\bundle\msi\Atomix_0.1.0_x64_en-US.msi`

## Ícones

Fonte: `icons/app-icon.png`. Para regenerar:

```powershell
npm run icon
```

## Limitações desta etapa

- Não empacota API, banco ou bibliotecas de mídia.
- Sem auto-update, tray ou deep links.
- Foco em Windows; macOS/Linux podem vir depois na mesma base Tauri.
