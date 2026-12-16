# Atomix TV (Android TV / Fire TV)

Cliente de televisão do Atomix. É um app nativo (Kotlin) com WebView que abre a mesma interface web em **modo TV** (`?client=tv`).

## O que este app faz

- Abre o Atomix na TV (controle remoto / D-pad).
- Pede o endereço do servidor na primeira vez (IP do PC na rede, porta **3000**).
- **Não tem opção Admin** — mesmo com conta administrador, neste aparelho você só assiste.
- Trocar perfil e sair da conta continuam disponíveis.

O app **não** sobe API nem banco. O Atomix precisa estar no ar no computador (Docker ou dev).

## Pré-requisitos no PC

1. Atomix rodando: interface em `http://SEU_IP:3000` (acessível na rede local).
2. Firewall do Windows liberando a porta 3000 (e a API, se não estiver só via proxy da web).
3. Fire TV e PC na **mesma Wi‑Fi**.

No `docker-compose` / `.env`, a web precisa escutar de forma que outros aparelhos alcancem o host (não só `127.0.0.1` no browser do PC). Em geral `http://IP-DO-PC:3000` na TV.

## Atualização pelo próprio app

A partir da versão **0.2.0**, o Atomix TV consulta os Releases do GitHub.

1. Na tela do endereço (Menu no controle), use **Buscar atualização**.
2. Se houver versão nova, o APK baixa e a TV pede para confirmar a instalação.
3. Na primeira vez, permita “fontes desconhecidas” / instalar apps deste app.

A **primeira** instalação (ou troca da versão antiga `.debug`) ainda é pelo Downloader.
As seguintes podem ser só pelo botão no app.

## Build do APK (GitHub Actions)

No repositório GitHub → **Actions** → workflow **Atomix TV APK** → *Run workflow*.

Gera Release com tag `tv-…`, asset `atomix-tv.apk`, e no texto:

```
versionCode: N
versionName: x.y.z
```

O app usa essas linhas para saber se precisa atualizar.

## Build local (opcional)

Com Android Studio / SDK:

```powershell
cd apps\tv
# Gere o wrapper uma vez, se ainda não existir gradlew:
gradle wrapper
.\gradlew.bat assembleDebug
```

APK: `apps/tv/app/build/outputs/apk/release/app-release.apk`

## Instalar no Fire TV (passo a passo)

### Jeito mais fácil — app Downloader

1. No Fire TV, abra a loja e instale **Downloader** (by AFTVnews).
2. Em **Configurações → Minha Fire TV → Opções do desenvolvedor**, ative **Apps de fontes desconhecidas** (e permita o Downloader, se pedir).
3. No PC, copie o link direto do APK (Release no GitHub ou arquivo hospedado).
4. No Downloader, digite o código/URL e baixe.
5. Abra o APK instalado → **Atomix TV**.
6. Informe o endereço e confirme:
   - Site online: `https://kauazinlab.online` (ou o seu domínio)
   - PC na rede: `http://IP-DO-SEU-PC:3000`

### Pelo cabo / ADB (avançado)

1. Ative **ADB** nas opções do desenvolvedor do Fire TV.
2. No PC: `adb connect IP-DO-FIRE:5555`
3. `adb install -r atomix-tv-debug.apk`

## Controles

| Controle | Ação |
|---|---|
| Voltar | Histórico da web; na home do app, volta ao endereço do servidor |
| Menu / Info | Reabre a tela do endereço do servidor |

## Segurança

- O modo TV só esconde Admin na interface. A API no servidor continua exigindo login.
- Não publique no GitHub arquivos `.env` com senhas.
