export type TraktListKind = 'user' | 'official' | 'smart-official' | 'smart-user';

export type TraktMediaType = 'movie' | 'series';

export type TraktListRef = {
  kind: TraktListKind;
  username: string | null;
  listId: string;
  listUrl: string;
};

export type TraktListItem = {
  type: TraktMediaType;
  tmdbId: number;
  traktId: number | null;
  title: string | null;
  year: number | null;
  rank: number;
};

export type TraktListSnapshot = {
  ref: TraktListRef;
  listName: string;
  privacy: string | null;
  itemCount: number;
  fetchedAt: string;
  items: TraktListItem[];
};

export type ShelfExternalSource = {
  provider: 'trakt';
  listUrl: string;
  listKind: TraktListKind;
  username: string | null;
  listId: string;
  listName: string;
  /** true = usuário editou o nome; syncs não sobrescrevem. */
  nameEditedByUser: boolean;
  itemCount: number | null;
  lastSyncedAt: string | null;
  availableCount?: number | null;
};
