export const mainNav = [
  { href: "/", label: "Início" },
  { href: "/series", label: "Séries" },
  { href: "/filmes", label: "Filmes" },
  { href: "/tv", label: "TV ao Vivo" },
] as const;

export const utilityNav = {
  search: { href: "/pesquisa", label: "Pesquisa" },
  account: { href: "/conta", label: "Conta" },
  settings: { href: "/configuracoes", label: "Configurações" },
} as const;
