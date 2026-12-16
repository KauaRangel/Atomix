/**
 * Nomes de listas em português para a descoberta.
 * Dicionário para títulos comuns + tradução sob demanda com cache.
 */

const KNOWN: Record<string, string> = {
  'imdb: top rated movies': 'IMDb: Filmes mais bem avaliados',
  'imdb: top rated tv shows': 'IMDb: Séries mais bem avaliadas',
  'imdb: popular movies': 'IMDb: Filmes populares',
  'imdb: popular tv shows': 'IMDb: Séries populares',
  'marvel cinematic universe': 'Universo Cinematográfico Marvel',
  'marvel: the ultimate release order (mcu, multiverse & legacy)':
    'Marvel: ordem definitiva de lançamento (UCM, Multiverso e legado)',
  'marvel cinematic universe - movies (release order)':
    'Universo Cinematográfico Marvel — filmes (ordem de lançamento)',
  'best mindfucks': 'Melhores filmes que mexem com a mente',
  '1001 greatest movies of all time': '1001 maiores filmes de todos os tempos',
  '1001 movies you must see before you die':
    '1001 filmes para ver antes de morrer',
  'christmas movies': 'Filmes de Natal',
  'true crime documentary series & film':
    'Documentários e séries de crimes reais',
  'what the fuck is going on': 'Que porra está acontecendo',
  'top rated movies': 'Filmes mais bem avaliados',
  'top rated shows': 'Séries mais bem avaliadas',
  'trending movies': 'Filmes em alta',
  'trending shows': 'Séries em alta',
  'popular movies': 'Filmes populares',
  'popular shows': 'Séries populares',
  'oscar winners': 'Vencedores do Oscar',
  'best of netflix': 'Melhores da Netflix',
  'animated movies': 'Filmes de animação',
  'horror movies': 'Filmes de terror',
  'comedy movies': 'Filmes de comédia',
  'action movies': 'Filmes de ação',
  'sci-fi movies': 'Filmes de ficção científica',
  'science fiction': 'Ficção científica',
};

const cache = new Map<string, string>();

function normalizeKey(value: string) {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function looksPortuguese(value: string) {
  if (/[áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ]/.test(value)) {
    return true;
  }
  return /\b(filmes|séries|series|melhores|lista|universos?|natal|terror|comédia|comedia)\b/i.test(
    value,
  );
}

export function knownListTitlePt(name: string): string | null {
  const key = normalizeKey(name);
  if (KNOWN[key]) {
    return KNOWN[key];
  }
  // Prefixos IMDb / MCU parciais
  if (key.startsWith('imdb: top rated movie')) {
    return 'IMDb: Filmes mais bem avaliados';
  }
  if (key.startsWith('imdb: top rated tv') || key.startsWith('imdb: top rated show')) {
    return 'IMDb: Séries mais bem avaliadas';
  }
  if (key.startsWith('imdb: popular movie')) {
    return 'IMDb: Filmes populares';
  }
  if (key.includes('marvel cinematic universe') && key.includes('release')) {
    return 'Universo Cinematográfico Marvel (ordem de lançamento)';
  }
  return null;
}

/**
 * Traduz título de lista para pt-BR. Sem dependência nova:
 * dicionário local + MyMemory (gratuito, com cache em memória).
 */
export async function listTitleToPt(name: string): Promise<string> {
  const trimmed = name?.trim() || '';
  if (!trimmed) {
    return trimmed;
  }
  if (looksPortuguese(trimmed)) {
    return trimmed;
  }
  const known = knownListTitlePt(trimmed);
  if (known) {
    return known;
  }
  const cacheKey = normalizeKey(trimmed);
  const hit = cache.get(cacheKey);
  if (hit) {
    return hit;
  }

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(trimmed.slice(0, 180))}&langpair=en|pt-BR`;
    const response = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(4500),
      headers: { Accept: 'application/json', 'User-Agent': 'Atomix/1.0' },
    });
    if (!response.ok) {
      return trimmed;
    }
    const body = (await response.json()) as {
      responseData?: { translatedText?: string };
    };
    const translated = body.responseData?.translatedText?.trim();
    if (!translated || /MYMEMORY WARNING/i.test(translated)) {
      return trimmed;
    }
    cache.set(cacheKey, translated);
    return translated;
  } catch {
    return trimmed;
  }
}

export async function listDescriptionToPt(
  description: string | null,
): Promise<string | null> {
  if (!description?.trim()) {
    return description;
  }
  const text = description.trim();
  if (looksPortuguese(text)) {
    return text;
  }
  // Descrições longas: só a primeira frase/linha, para não estourar limite.
  const short = text.split(/\n+/)[0]?.slice(0, 160) ?? text.slice(0, 160);
  const translated = await listTitleToPt(short);
  return translated === short ? text : translated;
}
