import { assertPublicHttp, redactUrlForLog } from './public-http.js';
import type { IptvIntegrityProbeResult, IptvIntegrityStatus } from './iptv-integrity-types.js';

const DEFAULT_TIMEOUT_MS = 8_000;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_REDIRECTS = 5;
const HLS_SEGMENT_SAMPLE = 2;

const VIDEO_HINT = /^(video\/|audio\/)/i;
const HLS_TYPE = /mpegurl|m3u8|dash\+xml/i;
const GENERIC_BINARY = /^application\/octet-stream/i;
const HTML_HINT = /text\/html|application\/xhtml/i;
const JSON_HINT = /json|javascript/i;
const TEXT_PLAIN = /^text\/plain/i;

export type ProbeOptions = {
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Evita recursão ao inspecionar segmentos HLS. */
  depth?: number;
};

export type ProbeStage =
  | 'url'
  | 'connect'
  | 'http'
  | 'payload'
  | 'manifest'
  | 'segment'
  | 'media';

export type ProbeResponseKind =
  | 'media'
  | 'hls'
  | 'json'
  | 'html'
  | 'empty'
  | 'text'
  | 'unknown';

/** Analisa uma URL de stream sem baixar o conteúdo completo. */
export async function probeStreamUrl(
  rawUrl: string,
  options: ProbeOptions = {},
): Promise<IptvIntegrityProbeResult> {
  const started = Date.now();
  const depth = options.depth ?? 0;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return finish('invalid', {
      httpCode: null,
      reason: 'URL malformada.',
      started,
      stage: 'url',
      responseKind: 'unknown',
    });
  }

  try {
    await assertPublicHttpHost(parsed);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'host';
    return finish(reason === 'rede' || reason === 'host' ? 'unchecked' : 'invalid', {
      httpCode: null,
      reason: `Destino bloqueado por segurança (${reason}).`,
      started,
      stage: 'connect',
      responseKind: 'unknown',
      finalUrl: redactUrlForLog(parsed.toString()),
    });
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const signal = options.signal;

  try {
    // Nunca confiar só em HEAD: provedores IPTV frequentemente respondem 200
    // com Content-Type de mídia e corpo JSON de erro no GET.
    const first = await limitedFetch(parsed.toString(), {
      method: 'GET',
      timeoutMs,
      signal,
      headers: { Range: `bytes=0-${MAX_BODY_BYTES - 1}` },
    });

    let response = first;
    if (shouldRetryTemporary(first)) {
      await sleep(350, signal);
      response =
        (await limitedFetch(parsed.toString(), {
          method: 'GET',
          timeoutMs,
          signal,
          headers: { Range: `bytes=0-${MAX_BODY_BYTES - 1}` },
        })) ?? first;
    }

    if (!response) {
      return finish('temporary', {
        httpCode: null,
        reason: 'Sem resposta do servidor.',
        started,
        stage: 'connect',
        responseKind: 'empty',
        finalUrl: redactUrlForLog(parsed.toString()),
      });
    }

    if (response.error && !response.snippet && response.status === 0) {
      const temporary = /abort|timeout|etimedout|econnreset|econnrefused|enotfound|network/i.test(
        response.error,
      );
      return finish(temporary ? 'temporary' : 'unchecked', {
        httpCode: null,
        reason: temporary
          ? `Falha temporária de rede (${shortReason(response.error)}).`
          : `Não foi possível verificar (${shortReason(response.error)}).`,
        started,
        stage: 'connect',
        responseKind: 'empty',
        finalUrl: redactUrlForLog(response.finalUrl ?? parsed.toString()),
      });
    }

    const body = response.snippet;
    const classified = classifyResponse(
      response.status,
      response.contentType,
      body,
      response.error,
      response.finalUrl ?? parsed.toString(),
    );

    if (classified.status !== 'ok') {
      return { ...classified, elapsedMs: Date.now() - started };
    }

    // Manifesto HLS: Content-Type/corpo só confirmam o manifesto, não o filme.
    if (depth === 0 && isHlsManifest(classified.contentType, body, parsed.toString())) {
      const hls = await probeHlsPlaylist(parsed.toString(), body ?? '', {
        timeoutMs,
        signal,
        depth: depth + 1,
      });
      return { ...hls, elapsedMs: Date.now() - started };
    }

    return { ...classified, elapsedMs: Date.now() - started };
  } catch (error) {
    if (signal?.aborted) {
      return finish('unchecked', {
        httpCode: null,
        reason: 'Verificação cancelada.',
        started,
        stage: 'connect',
        responseKind: 'unknown',
      });
    }
    const message = error instanceof Error ? error.message : 'falha de rede';
    if (/abort|timeout|etimedout|econnreset|econnrefused|enotfound|network/i.test(message)) {
      return finish('temporary', {
        httpCode: null,
        reason: `Falha temporária de rede (${shortReason(message)}).`,
        started,
        stage: 'connect',
        responseKind: 'empty',
      });
    }
    return finish('unchecked', {
      httpCode: null,
      reason: `Não foi possível verificar (${shortReason(message)}).`,
      started,
      stage: 'connect',
      responseKind: 'unknown',
    });
  }
}

export function classifyHttpStatus(status: number): IptvIntegrityStatus | null {
  if (status === 401 || status === 403 || status === 407) {
    return 'auth';
  }
  if (status === 404 || status === 410 || status === 451) {
    return 'invalid';
  }
  if (
    status === 408 ||
    status === 425 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504
  ) {
    return 'temporary';
  }
  if (status >= 400 && status < 500) {
    return 'invalid';
  }
  if (status >= 500) {
    return 'temporary';
  }
  return null;
}

export function classifyResponse(
  status: number,
  contentType: string | null,
  snippet: string | null,
  transportError?: string | null,
  finalUrl?: string | null,
): Omit<IptvIntegrityProbeResult, 'elapsedMs'> {
  const type = (contentType ?? '').trim();
  const body = snippet ?? '';
  const redactedFinal = finalUrl ? redactUrlForLog(finalUrl) : null;

  if (transportError && !body) {
    if (/abort|timeout|etimedout|econnreset|econnrefused|enotfound|network/i.test(transportError)) {
      return base('temporary', {
        httpCode: status || null,
        reason: `Falha temporária de rede (${shortReason(transportError)}).`,
        contentType: type || null,
        stage: 'connect',
        responseKind: 'empty',
        finalUrl: redactedFinal,
      });
    }
  }

  const byStatus = classifyHttpStatus(status);
  if (byStatus === 'auth' || byStatus === 'invalid' || byStatus === 'temporary') {
    return base(byStatus, {
      httpCode: status,
      reason: reasonForStatus(byStatus, status),
      contentType: type || null,
      stage: 'http',
      responseKind: inferKind(type, body),
      finalUrl: redactedFinal,
      serverMessage: extractServerMessage(body),
    });
  }

  if (status !== 200 && status !== 206) {
    return base('unchecked', {
      httpCode: status || null,
      reason: status ? `Resposta HTTP ${status} insuficiente para classificar.` : 'Sem código HTTP.',
      contentType: type || null,
      stage: 'http',
      responseKind: inferKind(type, body),
      finalUrl: redactedFinal,
    });
  }

  if (!body || !body.trim()) {
    return base('unchecked', {
      httpCode: status,
      reason:
        'HTTP 200/206 sem corpo útil. Content-Type sozinho não prova que o stream existe.',
      contentType: type || null,
      stage: 'payload',
      responseKind: 'empty',
      finalUrl: redactedFinal,
    });
  }

  const errorPayload = detectErrorPayload(body, type);
  if (errorPayload) {
    return base('invalid', {
      httpCode: status,
      reason: buildJsonErrorReason(errorPayload, status),
      contentType: type || null,
      stage: 'payload',
      responseKind: errorPayload.kind,
      serverMessage: errorPayload.message,
      finalUrl: redactedFinal,
    });
  }

  if (HTML_HINT.test(type) || looksLikeHtml(body)) {
    return base('incompatible', {
      httpCode: status,
      reason: 'O servidor respondeu com HTML em vez de um stream de mídia.',
      contentType: type || null,
      stage: 'payload',
      responseKind: 'html',
      finalUrl: redactedFinal,
    });
  }

  if (isHlsBody(body) || HLS_TYPE.test(type)) {
    if (!isHlsBody(body)) {
      return base('invalid', {
        httpCode: status,
        reason: 'Content-Type indica HLS/M3U8, mas o corpo não é um manifesto válido.',
        contentType: type || null,
        stage: 'manifest',
        responseKind: 'text',
        finalUrl: redactedFinal,
      });
    }
    return base('ok', {
      httpCode: status,
      reason: 'Manifesto HLS/M3U8 acessível (segmentos serão verificados em seguida).',
      contentType: type || null,
      stage: 'manifest',
      responseKind: 'hls',
      finalUrl: redactedFinal,
    });
  }

  if (looksLikeBinaryMedia(body)) {
    return base('ok', {
      httpCode: status,
      reason: 'Amostra de mídia binária válida recebida (não é download completo).',
      contentType: type || null,
      stage: 'media',
      responseKind: 'media',
      finalUrl: redactedFinal,
    });
  }

  if (VIDEO_HINT.test(type) || GENERIC_BINARY.test(type)) {
    // Content-Type de mídia sem assinatura reconhecível no trecho → não afirmar ok.
    return base('unchecked', {
      httpCode: status,
      reason:
        'Content-Type sugere mídia, mas a amostra não contém evidência binária suficiente.',
      contentType: type || null,
      stage: 'payload',
      responseKind: 'unknown',
      finalUrl: redactedFinal,
    });
  }

  if (TEXT_PLAIN.test(type) || type === '' || JSON_HINT.test(type)) {
    return base('unchecked', {
      httpCode: status,
      reason: 'Resposta recebida, mas sem evidência suficiente de stream reproduzível.',
      contentType: type || null,
      stage: 'payload',
      responseKind: inferKind(type, body),
      finalUrl: redactedFinal,
    });
  }

  return base('incompatible', {
    httpCode: status,
    reason: `Content-Type incompatível (${type || 'desconhecido'}).`,
    contentType: type || null,
    stage: 'payload',
    responseKind: inferKind(type, body),
    finalUrl: redactedFinal,
  });
}

/**
 * Detecta erros disfarçados de HTTP 200 (JSON/texto).
 * Exportado para testes.
 */
export function detectErrorPayload(
  body: string,
  contentType: string | null,
): { kind: ProbeResponseKind; message: string; code?: string } | null {
  const trimmed = body.trim();
  if (!trimmed) {
    return null;
  }

  const type = (contentType ?? '').toLowerCase();
  const looksJson =
    JSON_HINT.test(type) ||
    ((trimmed.startsWith('{') || trimmed.startsWith('[')) && /[{[]/.test(trimmed[0]));

  if (looksJson) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const message = extractJsonErrorMessage(parsed);
      if (message) {
        return { kind: 'json', message, code: extractJsonErrorCode(parsed) ?? undefined };
      }
      // JSON sem erro explícito ainda não é mídia.
      if (isPlainJsonObject(parsed) && !looksLikeMediaJson(parsed)) {
        return {
          kind: 'json',
          message: summarizeJson(parsed) || 'Resposta JSON sem payload de mídia.',
        };
      }
    } catch {
      // JSON truncado pela amostra — ainda assim procurar mensagens conhecidas.
      const soft = matchErrorPhrase(trimmed);
      if (soft) {
        return { kind: 'json', message: soft };
      }
    }
  }

  const phrase = matchErrorPhrase(trimmed);
  if (phrase && !isHlsBody(trimmed) && !looksLikeBinaryMedia(trimmed)) {
    return { kind: TEXT_PLAIN.test(type) || !type ? 'text' : 'unknown', message: phrase };
  }

  return null;
}

export function matchErrorPhrase(text: string): string | null {
  const lower = text.toLowerCase();
  const patterns: Array<{ re: RegExp; label: string }> = [
    { re: /stream\s+not\s+found/i, label: 'Stream not found' },
    { re: /content\s+(?:id\s+)?(?:.+?\s+)?(?:does\s+not\s+exist|not\s+found)/i, label: 'Content not found' },
    { re: /movie\s+(?:does\s+not\s+exist|not\s+found)/i, label: 'Movie does not exist' },
    { re: /episode\s+(?:does\s+not\s+exist|not\s+found)/i, label: 'Episode not found' },
    { re: /channel\s+(?:unavailable|not\s+found|offline)/i, label: 'Channel unavailable' },
    { re: /invalid\s+stream/i, label: 'Invalid stream' },
    { re: /file\s+not\s+found/i, label: 'File not found' },
    { re: /not\s+found\s+on\s+server/i, label: 'Not found on server' },
    { re: /access\s+denied/i, label: 'Access denied' },
    { re: /\bunauthorized\b/i, label: 'Unauthorized' },
    { re: /forbidden/i, label: 'Forbidden' },
    { re: /expired\s+(?:token|link|url)/i, label: 'Expired link' },
    { re: /no\s+longer\s+available/i, label: 'No longer available' },
  ];
  for (const item of patterns) {
    if (item.re.test(lower)) {
      return item.label;
    }
  }
  return null;
}

export function redactStreamUrl(value: string) {
  return redactUrlForLog(value);
}

export function formatProbeDiagnosis(result: IptvIntegrityProbeResult): string {
  const lines = [
    `Etapa: ${result.stage ?? 'payload'}`,
    result.httpCode != null ? `HTTP ${result.httpCode}` : 'Sem código HTTP',
    result.responseKind ? `Tipo de resposta: ${result.responseKind}` : null,
    result.serverMessage ? `Mensagem do servidor: ${result.serverMessage}` : null,
    result.reason,
  ].filter(Boolean);
  return lines.join(' · ').slice(0, 1500);
}

async function probeHlsPlaylist(
  manifestUrl: string,
  body: string,
  options: ProbeOptions,
): Promise<Omit<IptvIntegrityProbeResult, 'elapsedMs'>> {
  const refs = extractHlsMediaRefs(body, manifestUrl);
  if (refs.length === 0) {
    return base('invalid', {
      httpCode: 200,
      reason: 'Manifesto M3U8 sem referências de mídia utilizáveis.',
      contentType: 'application/vnd.apple.mpegurl',
      stage: 'manifest',
      responseKind: 'hls',
      finalUrl: redactUrlForLog(manifestUrl),
    });
  }

  // Preferir segmentos (.ts/.m4s) a playlists filhas; senão inspecionar variantes.
  const segments = refs.filter((item) => item.kind === 'segment').slice(0, HLS_SEGMENT_SAMPLE);
  const playlists = refs.filter((item) => item.kind === 'playlist').slice(0, 1);
  const targets = segments.length > 0 ? segments : playlists;

  let okCount = 0;
  let lastFailure: Omit<IptvIntegrityProbeResult, 'elapsedMs'> | null = null;

  for (const target of targets) {
    if (options.signal?.aborted) {
      break;
    }
    if (target.kind === 'playlist') {
      const nested = await probeStreamUrl(target.url, {
        ...options,
        depth: (options.depth ?? 0) + 1,
      });
      if (nested.status === 'ok') {
        okCount += 1;
      } else {
        lastFailure = nested;
      }
      continue;
    }

    const sample = await limitedFetch(target.url, {
      method: 'GET',
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      signal: options.signal,
      headers: { Range: `bytes=0-${Math.min(MAX_BODY_BYTES, 32 * 1024) - 1}` },
    });
    if (!sample) {
      lastFailure = base('temporary', {
        httpCode: null,
        reason: 'Segmento HLS sem resposta.',
        contentType: null,
        stage: 'segment',
        responseKind: 'empty',
        finalUrl: redactUrlForLog(target.url),
      });
      continue;
    }
    const classified = classifyResponse(
      sample.status,
      sample.contentType,
      sample.snippet,
      sample.error,
      sample.finalUrl ?? target.url,
    );
    if (classified.status === 'ok' || looksLikeBinaryMedia(sample.snippet ?? '')) {
      okCount += 1;
    } else if (classified.status === 'invalid' || classified.status === 'incompatible') {
      lastFailure = {
        ...classified,
        stage: 'segment',
        reason: `Segmento HLS indisponível: ${classified.reason}`,
      };
    } else {
      lastFailure = {
        ...classified,
        stage: 'segment',
        reason: `Segmento HLS não confirmado: ${classified.reason}`,
      };
    }
  }

  if (okCount > 0) {
    return base('ok', {
      httpCode: 200,
      reason: `Manifesto HLS válido e ${okCount} recurso(s) de mídia acessível(is) na amostra.`,
      contentType: 'application/vnd.apple.mpegurl',
      stage: 'segment',
      responseKind: 'hls',
      finalUrl: redactUrlForLog(manifestUrl),
    });
  }

  return (
    lastFailure ??
    base('invalid', {
      httpCode: 200,
      reason: 'Manifesto HLS acessível, mas nenhum segmento/amostra de mídia respondeu.',
      contentType: 'application/vnd.apple.mpegurl',
      stage: 'segment',
      responseKind: 'hls',
      finalUrl: redactUrlForLog(manifestUrl),
    })
  );
}

export function extractHlsMediaRefs(
  body: string,
  baseUrl: string,
): Array<{ url: string; kind: 'segment' | 'playlist' | 'init' }> {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const refs: Array<{ url: string; kind: 'segment' | 'playlist' | 'init' }> = [];
  let expectUri: 'playlist' | 'init' | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      continue;
    }
    if (line.startsWith('#EXT-X-STREAM-INF')) {
      expectUri = 'playlist';
      continue;
    }
    if (line.startsWith('#EXT-X-MAP:')) {
      const uri = /URI="([^"]+)"/i.exec(line)?.[1];
      if (uri) {
        refs.push({ url: resolveMaybeRelative(baseUrl, uri), kind: 'init' });
      }
      continue;
    }
    if (line.startsWith('#')) {
      continue;
    }
    const url = resolveMaybeRelative(baseUrl, line);
    if (expectUri === 'playlist' || /\.m3u8($|\?)/i.test(line)) {
      refs.push({ url, kind: 'playlist' });
    } else {
      refs.push({ url, kind: 'segment' });
    }
    expectUri = null;
  }
  return refs;
}

function resolveMaybeRelative(baseUrl: string, ref: string) {
  try {
    return new URL(ref, baseUrl).toString();
  } catch {
    return ref;
  }
}

function isHlsManifest(contentType: string | null, body: string | null | undefined, url: string) {
  if (isHlsBody(body ?? '')) {
    return true;
  }
  if (HLS_TYPE.test(contentType ?? '') && isHlsBody(body ?? '')) {
    return true;
  }
  return /\.m3u8($|\?)/i.test(url) && isHlsBody(body ?? '');
}

function isHlsBody(body: string) {
  return /#EXTM3U/i.test(body);
}

function looksLikeBinaryMedia(body: string) {
  if (!body || body.length < 16) {
    return false;
  }
  if (body.length >= 188) {
    const bytes = Buffer.from(body, 'binary');
    let sync = 0;
    for (let i = 0; i + 188 <= Math.min(bytes.length, 188 * 8); i += 188) {
      if (bytes[i] === 0x47) {
        sync += 1;
      }
    }
    if (sync >= 3) {
      return true;
    }
  }
  if (body.includes('ftyp') || body.includes('moov') || body.includes('mdat')) {
    return true;
  }
  // ID3 / AAC / MP3 sync
  if (body.startsWith('ID3') || body.charCodeAt(0) === 0xff) {
    return true;
  }
  return false;
}

function looksLikeHtml(body: string) {
  const sample = body.slice(0, 256).toLowerCase();
  return sample.includes('<!doctype html') || sample.includes('<html') || sample.includes('<head');
}

function extractJsonErrorMessage(value: unknown): string | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const record = value as Record<string, unknown>;
  const candidates = [
    record.error,
    record.message,
    record.msg,
    record.detail,
    record.description,
    typeof record.data === 'object' && record.data
      ? (record.data as Record<string, unknown>).message
      : null,
  ];
  for (const item of candidates) {
    if (typeof item === 'string' && item.trim()) {
      const phrase = matchErrorPhrase(item) ?? item.trim();
      if (matchErrorPhrase(item) || /not\s+found|does\s+not\s+exist|unavailable|denied|invalid/i.test(item)) {
        return phrase.slice(0, 240);
      }
    }
  }
  // Qualquer JSON com error=string conta como erro de aplicação.
  if (typeof record.error === 'string' && record.error.trim()) {
    return record.error.trim().slice(0, 240);
  }
  if (typeof record.message === 'string' && /exist|found|unavailable|denied|invalid|error/i.test(record.message)) {
    return record.message.trim().slice(0, 240);
  }
  return null;
}

function extractJsonErrorCode(value: unknown): string | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const record = value as Record<string, unknown>;
  for (const key of ['code', 'error_code', 'status', 'error']) {
    const item = record[key];
    if (typeof item === 'string' || typeof item === 'number') {
      return String(item).slice(0, 80);
    }
  }
  return null;
}

function isPlainJsonObject(value: unknown) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function looksLikeMediaJson(value: unknown) {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return Boolean(record.segments || record.playlist || record.stream || record.sources || record.manifest);
}

function summarizeJson(value: unknown) {
  try {
    return JSON.stringify(value).slice(0, 180);
  } catch {
    return null;
  }
}

function extractServerMessage(body: string) {
  const detected = detectErrorPayload(body, null);
  return detected?.message ?? null;
}

function buildJsonErrorReason(
  error: { kind: ProbeResponseKind; message: string },
  status: number,
) {
  return [
    `Servidor respondeu HTTP ${status}.`,
    `Resposta em formato ${error.kind === 'json' ? 'JSON' : 'texto'} com erro de aplicação.`,
    `Erro identificado: ${error.message}.`,
    'O conteúdo não está disponível para reprodução.',
  ].join(' ');
}

function inferKind(contentType: string, body: string): ProbeResponseKind {
  if (!body.trim()) {
    return 'empty';
  }
  if (JSON_HINT.test(contentType) || body.trim().startsWith('{')) {
    return 'json';
  }
  if (HTML_HINT.test(contentType) || looksLikeHtml(body)) {
    return 'html';
  }
  if (isHlsBody(body) || HLS_TYPE.test(contentType)) {
    return 'hls';
  }
  if (VIDEO_HINT.test(contentType) || looksLikeBinaryMedia(body)) {
    return 'media';
  }
  if (TEXT_PLAIN.test(contentType)) {
    return 'text';
  }
  return 'unknown';
}

function reasonForStatus(status: IptvIntegrityStatus, httpCode: number) {
  switch (status) {
    case 'auth':
      return `Autenticação rejeitada (HTTP ${httpCode}).`;
    case 'invalid':
      return `Recurso ausente ou removido (HTTP ${httpCode}).`;
    case 'temporary':
      return `Indisponibilidade temporária (HTTP ${httpCode}).`;
    default:
      return `HTTP ${httpCode}.`;
  }
}

function shouldRetryTemporary(response: LimitedResponse | null) {
  if (!response) {
    return true;
  }
  if (response.status === 408 || response.status === 429 || response.status === 503) {
    return true;
  }
  if (response.error && /timeout|econnreset|econnrefused|aborted/i.test(response.error)) {
    return true;
  }
  return false;
}

function shortReason(message: string) {
  return message.replace(/\s+/g, ' ').trim().slice(0, 120);
}

function finish(
  status: IptvIntegrityStatus,
  input: {
    httpCode: number | null;
    reason: string;
    started: number;
    stage: ProbeStage;
    responseKind: ProbeResponseKind;
    serverMessage?: string | null;
    finalUrl?: string | null;
  },
): IptvIntegrityProbeResult {
  return {
    ...base(status, input),
    elapsedMs: Date.now() - input.started,
  };
}

function base(
  status: IptvIntegrityStatus,
  input: {
    httpCode: number | null;
    reason: string;
    contentType?: string | null;
    stage: ProbeStage;
    responseKind: ProbeResponseKind;
    serverMessage?: string | null;
    finalUrl?: string | null;
  },
): Omit<IptvIntegrityProbeResult, 'elapsedMs'> {
  return {
    status,
    httpCode: input.httpCode,
    reason: input.reason,
    contentType: input.contentType ?? null,
    stage: input.stage,
    responseKind: input.responseKind,
    serverMessage: input.serverMessage ?? null,
    finalUrl: input.finalUrl ?? null,
  };
}

async function sleep(ms: number, signal?: AbortSignal) {
  if (signal?.aborted) {
    return;
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

type LimitedResponse = {
  status: number;
  contentType: string | null;
  snippet: string | null;
  error?: string | null;
  finalUrl?: string;
};

async function limitedFetch(
  url: string,
  input: {
    method: 'GET' | 'HEAD';
    timeoutMs: number;
    signal?: AbortSignal;
    headers?: Record<string, string>;
  },
): Promise<LimitedResponse | null> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const parsed = new URL(current);
    await assertPublicHttpHost(parsed);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), input.timeoutMs);
    const onAbort = () => controller.abort();
    input.signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const response = await fetch(current, {
        method: input.method,
        redirect: 'manual',
        headers: {
          Accept: '*/*',
          ...(input.headers ?? {}),
        },
        signal: controller.signal,
      });

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) {
          return {
            status: response.status,
            contentType: response.headers.get('content-type'),
            snippet: null,
            error: 'redirect-sem-location',
            finalUrl: current,
          };
        }
        current = new URL(location, current).toString();
        continue;
      }

      const contentType = response.headers.get('content-type');
      let snippet: string | null = null;
      if (input.method === 'GET' && response.body) {
        snippet = await readSnippet(response, MAX_BODY_BYTES);
      }
      return { status: response.status, contentType, snippet, finalUrl: current };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'fetch-failed';
      return { status: 0, contentType: null, snippet: null, error: message, finalUrl: current };
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener('abort', onAbort);
    }
  }

  return {
    status: 0,
    contentType: null,
    snippet: null,
    error: 'too-many-redirects',
    finalUrl: url,
  };
}

async function assertPublicHttpHost(url: URL) {
  const cleaned = new URL(url.toString());
  cleaned.username = '';
  cleaned.password = '';
  await assertPublicHttp(cleaned);
}

async function readSnippet(response: Response, maxBytes: number) {
  const reader = response.body?.getReader();
  if (!reader) {
    return null;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) {
        break;
      }
      const remaining = maxBytes - total;
      const slice = value.byteLength > remaining ? value.slice(0, remaining) : value;
      chunks.push(slice);
      total += slice.byteLength;
      if (value.byteLength > remaining) {
        break;
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* ignore */
    }
  }
  if (chunks.length === 0) {
    return null;
  }
  const merged = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
  return merged.toString('latin1');
}
