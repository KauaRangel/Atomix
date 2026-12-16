export type GenreIconId =
  | "swords"
  | "compass"
  | "laugh"
  | "ghost"
  | "heart"
  | "orbit"
  | "theater"
  | "wand"
  | "search"
  | "clapperboard"
  | "fingerprint"
  | "book"
  | "users"
  | "landmark"
  | "music"
  | "eye"
  | "shield"
  | "hat"
  | "tv"
  | "tag";

export type GenreVisual = {
  icon: GenreIconId;
  color: string;
};

/** Identidade visual dos gêneros principais (IDs TMDB). */
const GENRE_BY_ID: Record<number, GenreVisual> = {
  28: { icon: "swords", color: "#E54848" }, // Ação
  12: { icon: "compass", color: "#D99A36" }, // Aventura
  35: { icon: "laugh", color: "#E9C84A" }, // Comédia
  27: { icon: "ghost", color: "#873DAB" }, // Terror
  10749: { icon: "heart", color: "#E879A8" }, // Romance
  878: { icon: "orbit", color: "#36A9D6" }, // Ficção científica
  18: { icon: "theater", color: "#6385B8" }, // Drama
  14: { icon: "wand", color: "#A77BE8" }, // Fantasia
  9648: { icon: "search", color: "#668B80" }, // Mistério
  16: { icon: "clapperboard", color: "#36B994" }, // Animação
  80: { icon: "fingerprint", color: "#7A8FA3" }, // Crime
  99: { icon: "book", color: "#6B9B7A" }, // Documentário
  10751: { icon: "users", color: "#5BA3C9" }, // Família
  36: { icon: "landmark", color: "#B8956C" }, // História
  10402: { icon: "music", color: "#D16BA5" }, // Música
  53: { icon: "eye", color: "#8B6B9E" }, // Suspense / Thriller
  10752: { icon: "shield", color: "#8B6F4E" }, // Guerra
  37: { icon: "hat", color: "#C4A35A" }, // Faroeste
  10770: { icon: "tv", color: "#7A8BA3" }, // Cinema TV
  10759: { icon: "swords", color: "#E54848" }, // Ação e aventura (TV)
  10765: { icon: "orbit", color: "#36A9D6" }, // Sci-Fi & Fantasy (TV)
  10762: { icon: "users", color: "#5BA3C9" }, // Kids
  10763: { icon: "book", color: "#6B9B7A" }, // News
  10764: { icon: "tv", color: "#7A8BA3" }, // Reality
  10766: { icon: "heart", color: "#E879A8" }, // Soap
  10767: { icon: "laugh", color: "#E9C84A" }, // Talk
  10768: { icon: "shield", color: "#8B6F4E" }, // War & Politics
};

const GENRE_BY_NAME: Record<string, GenreVisual> = {
  acao: GENRE_BY_ID[28],
  action: GENRE_BY_ID[28],
  aventura: GENRE_BY_ID[12],
  adventure: GENRE_BY_ID[12],
  "acao e aventura": GENRE_BY_ID[10759],
  "action & adventure": GENRE_BY_ID[10759],
  "action and adventure": GENRE_BY_ID[10759],
  comedia: GENRE_BY_ID[35],
  comedy: GENRE_BY_ID[35],
  terror: GENRE_BY_ID[27],
  horror: GENRE_BY_ID[27],
  romance: GENRE_BY_ID[10749],
  "ficcao cientifica": GENRE_BY_ID[878],
  "science fiction": GENRE_BY_ID[878],
  "sci-fi": GENRE_BY_ID[878],
  scifi: GENRE_BY_ID[878],
  "sci fi": GENRE_BY_ID[878],
  drama: GENRE_BY_ID[18],
  fantasia: GENRE_BY_ID[14],
  fantasy: GENRE_BY_ID[14],
  "ficcao cientifica e fantasia": GENRE_BY_ID[10765],
  "sci-fi & fantasy": GENRE_BY_ID[10765],
  "science fiction & fantasy": GENRE_BY_ID[10765],
  misterio: GENRE_BY_ID[9648],
  mystery: GENRE_BY_ID[9648],
  animacao: GENRE_BY_ID[16],
  animation: GENRE_BY_ID[16],
  crime: GENRE_BY_ID[80],
  documentario: GENRE_BY_ID[99],
  documentary: GENRE_BY_ID[99],
  familia: GENRE_BY_ID[10751],
  family: GENRE_BY_ID[10751],
  historia: GENRE_BY_ID[36],
  history: GENRE_BY_ID[36],
  musica: GENRE_BY_ID[10402],
  music: GENRE_BY_ID[10402],
  suspense: GENRE_BY_ID[53],
  thriller: GENRE_BY_ID[53],
  guerra: GENRE_BY_ID[10752],
  war: GENRE_BY_ID[10752],
  "guerra e politica": GENRE_BY_ID[10768],
  "war & politics": GENRE_BY_ID[10768],
  faroeste: GENRE_BY_ID[37],
  western: GENRE_BY_ID[37],
  "cinema tv": GENRE_BY_ID[10770],
  "tv movie": GENRE_BY_ID[10770],
  infantil: GENRE_BY_ID[10762],
  kids: GENRE_BY_ID[10762],
  noticias: GENRE_BY_ID[10763],
  news: GENRE_BY_ID[10763],
  reality: GENRE_BY_ID[10764],
  "reality show": GENRE_BY_ID[10764],
  novelas: GENRE_BY_ID[10766],
  soap: GENRE_BY_ID[10766],
  talk: GENRE_BY_ID[10767],
  "talk show": GENRE_BY_ID[10767],
};

const FALLBACK_VISUAL: GenreVisual = {
  icon: "tag",
  color: "#8b99ad",
};

export function normalizeGenreName(name: string) {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " e ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function resolveGenreVisual(genreId: number, genreName: string): GenreVisual {
  const byId = GENRE_BY_ID[genreId];
  if (byId) {
    return byId;
  }
  const byName = GENRE_BY_NAME[normalizeGenreName(genreName)];
  if (byName) {
    return byName;
  }
  return FALLBACK_VISUAL;
}
