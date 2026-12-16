import type { TraktListKind, TraktListRef } from './trakt.types.js';

export type TraktUrlParseResult =
  | { ok: true; ref: TraktListRef }
  | { ok: false; code: TraktUrlErrorCode; message: string };

export type TraktUrlErrorCode =
  | 'empty'
  | 'invalid_host'
  | 'unsupported_path'
  | 'smart_list_user_auth'
  | 'not_a_list';

const TRAKT_HOSTS = new Set(['trakt.tv', 'www.trakt.tv']);

/**
 * Aceita só URLs públicas de lista do Trakt.
 * Não faz request — só valida/parsing local (anti-SSRF).
 */
export function parseTraktListUrl(raw: string): TraktUrlParseResult {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) {
    return {
      ok: false,
      code: 'empty',
      message: 'Informe a URL de uma lista do Trakt.',
    };
  }

  let url: URL;
  try {
    url = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
  } catch {
    return {
      ok: false,
      code: 'invalid_host',
      message: 'URL inválida. Use um endereço https://trakt.tv/...',
    };
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return {
      ok: false,
      code: 'invalid_host',
      message: 'Use apenas URLs http(s) do site Trakt.',
    };
  }

  const host = url.hostname.toLowerCase();
  if (!TRAKT_HOSTS.has(host)) {
    return {
      ok: false,
      code: 'invalid_host',
      message: 'Só são aceitas URLs do domínio trakt.tv.',
    };
  }

  const parts = url.pathname
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);

  // /users/{user}/watchlist|collection|history|ratings|...
  if (parts[0] === 'users' && parts.length >= 3) {
    const username = decodeURIComponent(parts[1]!);
    const section = parts[2]!.toLowerCase();

    if (section === 'lists' && parts[3]) {
      const listId = decodeURIComponent(parts[3]);
      return {
        ok: true,
        ref: {
          kind: 'user',
          username,
          listId,
          listUrl: canonicalListUrl('user', username, listId),
        },
      };
    }

    if (
      (section === 'smartlists' || section === 'smart-lists') &&
      parts[3]
    ) {
      return {
        ok: false,
        code: 'smart_list_user_auth',
        message:
          'Smart lists de usuário exigem autenticação OAuth no Trakt. O Atomix só consulta listas públicas pela API oficial, sem login Trakt.',
      };
    }

    if (
      [
        'watchlist',
        'collection',
        'history',
        'ratings',
        'favorites',
        'progress',
        'calendar',
      ].includes(section)
    ) {
      return {
        ok: false,
        code: 'not_a_list',
        message:
          'Esta URL não é uma lista personalizada. Use o link de uma lista em /users/…/lists/…',
      };
    }
  }

  // /lists/official/{slug-or-id}
  if (parts[0] === 'lists' && parts[1] === 'official' && parts[2]) {
    const listId = decodeURIComponent(parts[2]);
    return {
      ok: true,
      ref: {
        kind: 'official',
        username: null,
        listId,
        listUrl: canonicalListUrl('official', null, listId),
      },
    };
  }

  // /lists/smart/create?... — montador do site, não é lista da API
  if (
    parts[0] === 'lists' &&
    parts[1]?.toLowerCase() === 'smart' &&
    (parts[2]?.toLowerCase() === 'create' || !parts[2])
  ) {
    return {
      ok: false,
      code: 'unsupported_path',
      message:
        'Esta URL é o criador de smart list do Trakt, não uma lista salva. Salve a lista na sua conta e use o link público em /users/seu-usuario/lists/nome-da-lista.',
    };
  }

  // /lists/smart/view/{slug} — Smart List do site → API /smart-lists/{slug}
  if (
    parts[0] === 'lists' &&
    parts[1]?.toLowerCase() === 'smart' &&
    parts[2]?.toLowerCase() === 'view' &&
    parts[3]
  ) {
    const listId = decodeURIComponent(parts[3]);
    return {
      ok: true,
      ref: {
        kind: 'smart-official',
        username: null,
        listId,
        listUrl: canonicalListUrl('smart-official', null, listId),
      },
    };
  }

  // /smart-lists/{id} (templates/oficiais na API)
  if (
    (parts[0] === 'smart-lists' || parts[0] === 'smartlists') &&
    parts[1]
  ) {
    const listId = decodeURIComponent(parts[1]);
    return {
      ok: true,
      ref: {
        kind: 'smart-official',
        username: null,
        listId,
        listUrl: canonicalListUrl('smart-official', null, listId),
      },
    };
  }

  // /lists/{id} — lista pública indexada (id numérico ou slug)
  if (
    parts[0] === 'lists' &&
    parts[1] &&
    parts[1] !== 'official' &&
    parts[1].toLowerCase() !== 'smart'
  ) {
    const listId = decodeURIComponent(parts[1]);
    return {
      ok: true,
      ref: {
        kind: 'official',
        username: null,
        listId,
        listUrl: canonicalListUrl('official', null, listId),
      },
    };
  }

  return {
    ok: false,
    code: 'unsupported_path',
    message:
      'URL de lista não reconhecida. Exemplos: https://trakt.tv/users/alguem/lists/minha-lista ou https://trakt.tv/lists/official/…',
  };
}

export function canonicalListUrl(
  kind: TraktListKind,
  username: string | null,
  listId: string,
) {
  if (kind === 'user' && username) {
    return `https://trakt.tv/users/${encodeURIComponent(username)}/lists/${encodeURIComponent(listId)}`;
  }
  if (kind === 'smart-official') {
    return `https://trakt.tv/smart-lists/${encodeURIComponent(listId)}`;
  }
  if (kind === 'smart-user' && username) {
    return `https://trakt.tv/users/${encodeURIComponent(username)}/smartlists/${encodeURIComponent(listId)}`;
  }
  return `https://trakt.tv/lists/${encodeURIComponent(listId)}`;
}

export function traktCacheKey(ref: Pick<TraktListRef, 'kind' | 'username' | 'listId'>) {
  const user = ref.username?.toLowerCase() || '-';
  return `${ref.kind}:${user}:${ref.listId.toLowerCase()}`;
}
