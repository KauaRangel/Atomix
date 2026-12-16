/** Playlist HLS (não confundir com segmento .ts isolado). */
export function looksLikeHls(streamUrl: string) {
  return /\.m3u8(\?|$)/i.test(streamUrl) || /\/hls\//i.test(streamUrl);
}

/** Contêineres que o <video> do navegador costuma abrir via progressive download. */
export function looksLikeBrowserDirect(streamUrl: string) {
  return /\.(mp4|webm|ogg|ogv|m4v)(\?|$)/i.test(streamUrl);
}

/**
 * MPEG Transport Stream contínuo (Xtream Codes / VOD .ts).
 * Não é playlist HLS — um único arquivo/stream .ts.
 */
export function looksLikeMpegTs(streamUrl: string) {
  if (looksLikeHls(streamUrl)) {
    return false;
  }
  return /\.(ts|m2ts|mts)(\?|$)/i.test(streamUrl);
}

/** Precisa de transmux/transcode no servidor para o player web. */
export function needsRemoteRemux(streamUrl: string) {
  if (looksLikeHls(streamUrl) || looksLikeBrowserDirect(streamUrl)) {
    return false;
  }
  return looksLikeMpegTs(streamUrl);
}
