---
name: atomix-visual-guidelines
description: Diretrizes visuais oficiais do Atomix (identidade, tokens, tipografia, componentes e padrões de UI/UX). Use quando houver identidade aprovada e ao criar ou alterar interfaces do Atomix. Enquanto a identidade global não estiver aprovada, trate o tema opcional Órbita como proposta isolada — não a force no app inteiro.
---

# Atomix — diretrizes visuais

> **Status:** identidade **global** ainda não aprovada como padrão do produto.
> Existe um **tema opcional isolado** chamado **Órbita** (`orbit`) — proposta completa, desativada por padrão.
> Não invente outra identidade global nem substitua o tema padrão Atomix sem aprovação explícita do Kauá.

## Enquanto a identidade global estiver aberta

- O default do app continua sendo **Padrão Atomix** (sem `data-theme`), tokens em `apps/web/src/app/globals.css`, fonte Outfit.
- Temas opcionais existentes: `crimson`, `glass`, **`orbit` (Órbita)**.
- Não altere `globals.css` de forma que mude o visual padrão só para “alinhar” com Órbita.
- Trate Órbita como **sugestão de identidade premium azul**, não como decisão oficial forçada.

---

## Tema opcional: Órbita (`orbit`)

> Fonte de implementação: `apps/web/src/app/theme-orbit.css` sob `[data-theme="orbit"]`.
> Ativação: Configurações → Aparência → **Órbita** (localStorage `atomix.theme` por perfil).

### 1. Marca e personalidade

- **Nome:** Órbita · **id:** `orbit`
- **Personalidade:** moderno, elegante, tecnológico, premium, organizado; azul como assinatura.
- **Não é:** Netflix / Plex / Jellyfin; glassmorphism quente; identidade global obrigatória.
- **Símbolo:** núcleo + três elipses orbitais + satélite pontual (variante em `site-logo.tsx`, só no tema).

### 2. Cores e tokens (HEX + função)

| Função | Token / uso | HEX |
| --- | --- | --- |
| Fundo | `--atomix-bg` | `#050a12` |
| Secundário | `--orbit-secondary` | `#0c1626` |
| Raised | `--atomix-bg-raised` | `#0a1220` |
| Surface / cards | `--atomix-surface` | `#111b2c` |
| Surface elevada | `--orbit-surface-elevated` | `#162338` |
| Bordas | `--atomix-line` | `#243247` |
| Bordas fortes | `--orbit-line-strong` | `#33465f` |
| Texto | `--atomix-text` | `#e8eef8` |
| Muted | `--atomix-muted` | `#8496ad` |
| Interactive / botões | `--atomix-accent` | `#3b82f6` |
| Accent hover | `--atomix-accent-hover` | `#5b9aff` |
| On accent | `--atomix-on-accent` | `#061018` |
| Selection | `--orbit-selection` | `#1a3f73` |
| Focus | `--orbit-focus` | `#7eb6ff` |
| Highlight pontual | `--orbit-highlight` | `#a8cfff` |
| Success | `--orbit-success` | `#3dcf8e` |
| Warning | `--orbit-warning` | `#e6b84d` |
| Error / danger | `--atomix-danger` / `--orbit-error` | `#e25a6a` |

### 3. Tipografia e hierarquia

- **Tema padrão:** Outfit (`--font-outfit`) — não trocar.
- **Órbita:** Plus Jakarta Sans (`--font-orbit`), aplicada só em `[data-theme="orbit"] body`.
- Hierarquia: títulos com letter-spacing negativo e peso 700; UI densa e legível; wordmark com leve gradiente gelo → texto.

### 4. Espaçamento, raio e elevação

- Raios: `--atomix-radius: 1rem`, `--atomix-radius-sm: 0.7rem`, controles `0.75rem` (mais precisos que o padrão).
- Elevação: glow azul suave + inset highlight (`--orbit-glow`, `--orbit-inset`).

### 5. Componentes e padrões de UI

- Botões primários: gradiente azul + borda clara pontual.
- Secundários / menus / settings: surface densa, borda `#243247`, hover com azul translúcido.
- Cards de mídia: lift + anel azul no hover (sem card “generico” com sombra exagerada).
- Header: blur leve + linha inferior; nav ativa com fill azul 14%.
- Ícones do app: permanecem em `icons.tsx` (custom). Hugeicons só como referência de símbolo; não migrar a lib no tema padrão.

### 6. Motion e microinterações

- Transições curtas (140–180ms) em botões, nav e cards.
- Respeita `prefers-reduced-motion` e `prefers-reduced-transparency`.
- Sem React Bits obrigatório; `TargetCursor` **não** global.

### 7. Layouts por dispositivo

- Mesma estrutura responsiva do app; tema só troca tokens/estilos.
- Evitar blobs animados de fundo (diferente do tema glass) — mais estável em TV/mobile.

### 8. Referências e anti-padrões

- **Mobbin:** na sessão de criação, o MCP exigiu plano pago — referências não puderam ser puxadas via MCP. Revalidar com Mobbin quando o plano estiver ativo.
- **Hugeicons (exploração de símbolo):** `atom-01`, `orbit-01`/`orbit-02`, `play`, `library`, `satellite` — informaram a marca orbital; não substituem `icons.tsx`.
- **Anti-padrões:** roxo genérico, cream+serif, glassmorphism laranja do glass como default, copiar UI de streaming mainstream.

## Relacionados

- Regras do projeto: `.cursor/rules/atomix1.mdc`
- Subagente: `.cursor/agents/designer.md`
- Temas: `apps/web/src/lib/theme.ts`, `theme-orbit.css`, `theme-crimson.css`, `theme-glass.css`
