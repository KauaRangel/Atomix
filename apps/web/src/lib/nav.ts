export const mainNav = [
  { href: "/", label: "Início" },
  { href: "/filmes", label: "Filmes" },
  { href: "/series", label: "Séries" },
  { href: "/animes", label: "Animes" },
  { href: "/biblioteca", label: "Minha biblioteca" },
] as const;

export const utilityNav = {
  search: { href: "/pesquisa", label: "Pesquisa" },
  settings: { href: "/configuracoes", label: "Configurações" },
} as const;
