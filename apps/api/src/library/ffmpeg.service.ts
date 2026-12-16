import {
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { spawn } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  decidePlayback,
  listAudioTracks,
  parseProbePayload,
  videoHeightOf,
  videoSizeOf,
  type AudioTrackInfo,
  type PlaybackDecision,
  type ProbeResult,
} from './media-probe.js';
import { buildExternalSubtitleArgs, buildHlsArgs, buildSubtitleArgs, hlsSessionMatchesStart } from './ffmpeg-args.js';
import { matchExternalSubtitles } from './media-info.js';
import {
  embeddedSubtitles,
  externalSubtitles,
  preferredSubtitleId,
  subtitleFileName,
  type SubtitleTrackInfo,
} from './playback-tracks.js';
import { clipStartSeconds } from './preview-window.js';

const require = createRequire(import.meta.url);

export type PlaybackPlan = {
  mode: 'direct' | 'hls' | 'remote-hls' | 'remote-direct';
  strategy: PlaybackDecision['strategy'] | 'remote';
  sessionId: string | null;
  durationSeconds: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  container: string;
  ffmpegAvailable: boolean;
  subtitleUrl: string | null;
  audioTracks: AudioTrackInfo[];
  audioIndex: number | null;
  subtitles: SubtitleTrackInfo[];
  preferredSubtitleId: string | null;
  startSeconds: number;
  videoWidth: number | null;
  videoHeight: number | null;
  streamUrl?: string;
  live?: boolean;
  iptvEntryId?: string;
  title?: string;
};

type SessionRecord = {
  id: string;
  accountId: string;
  itemId: string;
  dir: string;
  decision: PlaybackDecision;
  durationSeconds: number | null;
  inputPath: string;
  audioTracks: AudioTrackInfo[];
  subtitles: SubtitleTrackInfo[];
  startSeconds: number;
  videoWidth: number | null;
  videoHeight: number | null;
  process: ReturnType<typeof spawn> | null;
  ready: Promise<void>;
  lastAccess: number;
  startedAt: number;
  stderr: string;
  /** Entrada HTTP/IPTV: transmux MPEG-TS → HLS para o navegador. */
  remoteLive?: boolean;
  iptvEntryId?: string;
};

const MAX_SESSIONS = 2;
const IDLE_MS = 12 * 60 * 1000;

@Injectable()
export class FfmpegService implements OnModuleDestroy {
  private readonly logger = new Logger(FfmpegService.name);
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly openings = new Map<string, { play: string; seek: number }>();
  private readonly previews = new Map<string, Promise<string | null>>();
  private cleaner: ReturnType<typeof setInterval> | null = null;
  private ffmpegPath: string | null = null;
  private ffprobePath: string | null = null;

  constructor(private readonly config: ConfigService) {
    this.ffmpegPath = this.resolveBinary('ffmpeg');
    this.ffprobePath = this.resolveBinary('ffprobe');
    this.cleaner = setInterval(() => {
      void this.reapIdle();
    }, 60_000);
    this.cleaner.unref?.();
  }

  available() {
    return Boolean(this.ffmpegPath && this.ffprobePath);
  }

  activeSessions() {
    return this.runningSessions().length;
  }

  listActive() {
    return this.runningSessions().map((session) => ({
      id: session.id,
      accountId: session.accountId,
      itemId: session.itemId,
      strategy: session.decision.strategy,
      mode: 'hls' as const,
      startedAt: new Date(session.startedAt).toISOString(),
      durationSeconds: session.durationSeconds,
    }));
  }

  async stopById(id: string) {
    if (!this.sessions.has(id)) {
      return false;
    }
    await this.stopSession(id);
    return true;
  }

  private runningSessions() {
    return [...this.sessions.values()].filter(
      (session) => session.process && session.process.exitCode == null,
    );
  }

  ffprobeAvailable() {
    return Boolean(this.ffprobePath);
  }

  toolPath(kind: 'ffmpeg' | 'ffprobe') {
    return kind === 'ffmpeg' ? this.ffmpegPath : this.ffprobePath;
  }

  async probeDocument(filePath: string): Promise<unknown> {
    const ffprobe = this.ffprobePath;
    if (!ffprobe) {
      throw new ServiceUnavailableException({
        status: 'error',
        message: 'O FFprobe não está disponível neste servidor.',
      });
    }
    const stdout = await this.run(ffprobe, [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_streams',
      '-show_format',
      filePath,
    ]);
    return JSON.parse(stdout) as unknown;
  }

  async probeFile(filePath: string): Promise<ProbeResult> {
    return parseProbePayload(await this.probeDocument(filePath));
  }

  async extractAttachedPicture(filePath: string, destination: string) {
    if (!this.ffmpegPath) {
      return false;
    }
    let payload: {
      streams?: Array<{
        index?: number;
        codec_name?: string;
        disposition?: { attached_pic?: number };
      }>;
    };
    try {
      payload = (await this.probeDocument(filePath)) as typeof payload;
    } catch {
      return false;
    }
    const attached = (payload.streams ?? []).find(
      (stream) =>
        stream.disposition?.attached_pic === 1 &&
        (stream.codec_name === 'mjpeg' || stream.codec_name === 'png') &&
        typeof stream.index === 'number',
    );
    if (!attached || typeof attached.index !== 'number') {
      return false;
    }
    try {
      await this.run(this.ffmpegPath, [
        '-y',
        '-i',
        filePath,
        '-map',
        `0:${attached.index}`,
        '-frames:v',
        '1',
        destination,
      ]);
      return true;
    } catch {
      return false;
    }
  }

  async previewFile(filePath: string, windowSeconds: number) {
    if (!this.ffmpegPath) {
      return null;
    }
    try {
      return await this.preparePreview(filePath, windowSeconds);
    } catch {
      return null;
    }
  }

  /**
   * Trecho curto a partir de URL HTTP/HLS (addons), sem baixar o filme inteiro.
   * Usa o mesmo cache de preview-clips da biblioteca local.
   */
  async previewFromRemote(
    sourceUrl: string,
    proxyHeaders: Record<string, string> = {},
    windowSeconds: number,
  ) {
    if (!this.ffmpegPath || !/^https?:\/\//i.test(sourceUrl)) {
      return null;
    }
    try {
      const window = clipStartSeconds(null, windowSeconds);
      const headerFingerprint = Object.keys(proxyHeaders)
        .sort()
        .map((key) => `${key}=${proxyHeaders[key]?.length ?? 0}`)
        .join('&');
      const key = createHash('sha1')
        .update(`remote|${sourceUrl}|${headerFingerprint}|${window.start}|${window.span}`)
        .digest('hex');
      const target = path.join(this.previewDir(), `${key}.mp4`);
      if (existsSync(target)) {
        const ready = await stat(target).catch(() => null);
        if (ready && ready.size > 1024) {
          return target;
        }
      }
      const running = this.previews.get(key);
      if (running) {
        return running;
      }
      const job = this.encodeRemotePreview(
        sourceUrl,
        proxyHeaders,
        target,
        window.start,
        window.span,
      ).finally(() => {
        this.previews.delete(key);
      });
      this.previews.set(key, job);
      return job;
    } catch {
      return null;
    }
  }

  private async preparePreview(filePath: string, windowSeconds: number) {
    if (!this.ffmpegPath) {
      return null;
    }
    const info = await stat(filePath);
    const probe = await this.probeFile(filePath);
    const window = clipStartSeconds(probe.durationSeconds, windowSeconds);
    const key = createHash('sha1')
      .update(`${filePath}|${info.size}|${info.mtimeMs}|${window.start}|${window.span}`)
      .digest('hex');
    const target = path.join(this.previewDir(), `${key}.mp4`);
    if (existsSync(target)) {
      const ready = await stat(target).catch(() => null);
      if (ready && ready.size > 1024) {
        return target;
      }
    }
    const running = this.previews.get(key);
    if (running) {
      return running;
    }
    const job = this.encodePreview(filePath, target, window.start, window.span, probe).finally(() => {
      this.previews.delete(key);
    });
    this.previews.set(key, job);
    return job;
  }

  private encodeRemotePreview(
    sourceUrl: string,
    proxyHeaders: Record<string, string>,
    target: string,
    start: number,
    span: number,
  ) {
    return (async () => {
      if (!this.ffmpegPath) {
        return null;
      }
      await mkdir(path.dirname(target), { recursive: true });
      const temporary = target.replace(/\.mp4$/, '.part.mp4');
      await rm(temporary, { force: true }).catch(() => undefined);
      // Remoto: transcode curto (copy em HTTP costuma falhar).
      let status = await this.runRemotePreview(
        sourceUrl,
        proxyHeaders,
        temporary,
        start,
        span,
        'full',
      );
      // HLS/CDN frágil: uma retomada mais leve (só vídeo, janela curta).
      if (status !== 0 || !existsSync(temporary)) {
        await rm(temporary, { force: true }).catch(() => undefined);
        const lightSpan = Math.min(12, Math.max(8, span));
        status = await this.runRemotePreview(
          sourceUrl,
          proxyHeaders,
          temporary,
          0,
          lightSpan,
          'light',
        );
      }
      if (status !== 0 || !existsSync(temporary)) {
        await rm(temporary, { force: true }).catch(() => undefined);
        this.logger.warn(
          `trecho remoto indisponível início=${start} duração=${span}`,
        );
        return null;
      }
      const ready = await stat(temporary).catch(() => null);
      if (!ready || ready.size < 1024) {
        await rm(temporary, { force: true }).catch(() => undefined);
        return null;
      }
      await rename(temporary, target);
      return target;
    })().catch(() => null);
  }

  private runRemotePreview(
    sourceUrl: string,
    proxyHeaders: Record<string, string>,
    destination: string,
    start: number,
    span: number,
    profile: 'full' | 'light' = 'full',
  ) {
    const headerLines = Object.entries(proxyHeaders)
      .filter(([, value]) => typeof value === 'string' && value.trim())
      .map(([key, value]) => `${key}: ${value.trim()}`);
    const light = profile === 'light';
    const args = [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      ...(headerLines.length > 0
        ? ['-headers', `${headerLines.join('\r\n')}\r\n`]
        : []),
      '-user_agent',
      proxyHeaders['User-Agent'] || 'Atomix/1.0 (+hero-preview)',
      '-ss',
      String(Math.max(0, start)),
      '-i',
      sourceUrl,
      '-t',
      String(span),
      '-map',
      '0:v:0',
      ...(light ? [] : ['-map', '0:a:0?']),
      '-vf',
      light ? 'scale=-2:min(480\\,ih)' : 'scale=-2:min(720\\,ih)',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-crf',
      light ? '30' : '28',
      '-pix_fmt',
      'yuv420p',
      ...(light
        ? ['-an']
        : ['-c:a', 'aac', '-ac', '2', '-b:a', '128k']),
      '-movflags',
      '+faststart',
      destination,
    ];
    return new Promise<number | null>((resolve) => {
      const child = spawn(this.ffmpegPath as string, args, {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      child.stderr?.on('data', () => undefined);
      // Remoto precisa responder rápido o bastante para o Hero.
      const timer = setTimeout(
        () => child.kill('SIGTERM'),
        light ? 35_000 : 55_000,
      );
      child.on('error', () => {
        clearTimeout(timer);
        resolve(null);
      });
      child.on('close', (status) => {
        clearTimeout(timer);
        resolve(status);
      });
    });
  }

  private previewDir() {
    return path.join(
      this.config.get<string>('ATOMIX_DATA_DIR')?.trim() || path.join(process.cwd(), 'data'),
      'preview-clips',
    );
  }

  private encodePreview(
    filePath: string,
    target: string,
    start: number,
    span: number,
    probe: ProbeResult,
  ) {
    return (async () => {
      if (!this.ffmpegPath) {
        return null;
      }
      await mkdir(path.dirname(target), { recursive: true });
      const temporary = target.replace(/\.mp4$/, '.part.mp4');
      const decision = decidePlayback(probe);
      const copy =
        decision?.strategy === 'direct' || decision?.strategy === 'remux';
      const copied = copy
        ? await this.runPreview(filePath, temporary, start, span, 'copy')
        : 1;
      if (copied === 0 && existsSync(temporary)) {
        await rename(temporary, target);
        return target;
      }
      await rm(temporary, { force: true }).catch(() => undefined);
      const transcoded = await this.runPreview(
        filePath,
        temporary,
        start,
        span,
        'transcode',
      );
      if (transcoded !== 0 || !existsSync(temporary)) {
        await rm(temporary, { force: true }).catch(() => undefined);
        this.logger.warn(
          `trecho indisponível arquivo=${path.basename(filePath)} início=${start} duração=${span}`,
        );
        return null;
      }
      await rename(temporary, target);
      return target;
    })().catch(() => null);
  }

  private runPreview(
    filePath: string,
    destination: string,
    start: number,
    span: number,
    mode: 'copy' | 'transcode',
  ) {
    const args = [
      '-y',
      '-ss',
      String(start),
      '-i',
      filePath,
      '-t',
      String(span),
      '-map',
      '0:v:0',
      '-map',
      '0:a:0?',
      ...(mode === 'copy'
        ? ['-c', 'copy', '-avoid_negative_ts', 'make_zero']
        : [
            '-vf',
            'scale=-2:min(720\\,ih)',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '28',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-ac',
            '2',
            '-b:a',
            '128k',
          ]),
      '-movflags',
      '+faststart',
      destination,
    ];
    return new Promise<number | null>((resolve) => {
      const child = spawn(this.ffmpegPath as string, args, {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      child.stderr?.on('data', () => undefined);
      const timer = setTimeout(() => child.kill('SIGTERM'), 120_000);
      child.on('error', () => {
        clearTimeout(timer);
        resolve(null);
      });
      child.on('close', (status) => {
        clearTimeout(timer);
        resolve(status);
      });
    });
  }

  async openSession(input: {
    accountId: string;
    itemId: string;
    filePath: string;
    audioIndex?: number | null;
    startSeconds?: number | null;
    playId?: string | null;
    seekToken?: number | null;
  }): Promise<PlaybackPlan> {
    const probe = await this.probeFile(input.filePath);
    const decision = this.withAudioChoice(decidePlayback(probe), probe, input.audioIndex);
    if (!decision) {
      throw new ServiceUnavailableException({
        status: 'error',
        message: 'Este arquivo não contém um vídeo reproduzível.',
      });
    }
    const subtitles = await this.subtitleTracks(input.filePath, probe);
    const audioTracks = listAudioTracks(probe);
    const startSeconds = Math.max(0, input.startSeconds ?? 0);
    this.logger.log(
      `reprodução arquivo=${path.basename(input.filePath)} container=${decision.container || 'desconhecido'} modo=${decision.strategy} áudio=${decision.audioIndex ?? 'nenhum'} faixas=${audioTracks.length} legendas=${subtitles.length} duraçãoAnalise=${probe.durationSeconds ?? 'indisponível'} início=${startSeconds}`,
    );
    if (decision.strategy === 'direct') {
      return this.directPlan(decision, probe, audioTracks, subtitles, startSeconds);
    }
    if (!this.ffmpegPath) {
      throw new ServiceUnavailableException({
        status: 'error',
        message:
          'Este arquivo precisa de conversão, mas o FFmpeg não está instalado no servidor.',
      });
    }
    return this.openHlsSession({
      accountId: input.accountId,
      itemId: input.itemId,
      inputPath: input.filePath,
      decision,
      probe,
      audioTracks,
      subtitles,
      startSeconds,
      playId: input.playId,
      seekToken: input.seekToken,
    });
  }

  /**
   * Transmux/transcode de URL HTTP remota (ex.: MPEG-TS .ts de lista M3U)
   * para HLS consumível pelo player web (hls.js).
   */
  async openRemoteUrlSession(input: {
    accountId: string;
    itemId: string;
    streamUrl: string;
    iptvEntryId?: string;
    title?: string;
    startSeconds?: number | null;
    playId?: string | null;
    seekToken?: number | null;
    live?: boolean;
  }): Promise<PlaybackPlan> {
    if (!this.available()) {
      throw new ServiceUnavailableException({
        status: 'error',
        message:
          'Este stream MPEG-TS precisa de conversão no servidor, mas o FFmpeg não está disponível.',
      });
    }
    const startSeconds = Math.max(0, input.startSeconds ?? 0);
    let probe: ProbeResult | null = null;
    let decision: PlaybackDecision | null = null;
    try {
      probe = await this.probeUrl(input.streamUrl);
      decision = decidePlayback(probe);
    } catch (error) {
      this.logger.warn(
        `ffprobe remoto falhou (${input.iptvEntryId ?? 'n/a'}): ${
          error instanceof Error ? error.message : 'erro'
        }`,
      );
    }
    // Contêiner TS nunca é “direct” no browser — força remux → HLS.
    // Se o probe falhar (comum em live IPTV), assume H.264+AAC e tenta remux.
    if (decision?.strategy === 'direct') {
      decision = { ...decision, strategy: 'remux' };
    }
    if (!decision || !probe) {
      decision = {
        strategy: 'remux',
        videoIndex: 0,
        audioIndex: 1,
        subtitleIndex: null,
        subtitleLanguage: null,
        videoCodec: 'h264',
        audioCodec: 'aac',
        container: 'mpegts',
      };
      probe = {
        formatName: 'mpegts',
        durationSeconds: null,
        streams: [
          {
            index: 0,
            codecType: 'video',
            codecName: 'h264',
            pixelFormat: null,
            channels: null,
            language: null,
            isDefault: true,
            width: null,
            height: null,
          },
          {
            index: 1,
            codecType: 'audio',
            codecName: 'aac',
            pixelFormat: null,
            channels: 2,
            language: null,
            isDefault: true,
            width: null,
            height: null,
          },
        ],
      };
    }
    const resolvedProbe = probe;
    const resolvedDecision = decision;
    const audioTracks = listAudioTracks(resolvedProbe);
    const live =
      input.live === true ||
      resolvedProbe.durationSeconds == null ||
      !(resolvedProbe.durationSeconds > 0);
    this.logger.log(
      `reprodução remota iptv=${input.iptvEntryId ?? 'n/a'} bin=${kindName(this.ffprobePath ?? '')}/${kindName(this.ffmpegPath ?? '')} container=${resolvedDecision.container || 'desconhecido'} modo=${resolvedDecision.strategy} live=${live} início=${startSeconds}`,
    );
    try {
      const plan = await this.openHlsSession({
        accountId: input.accountId,
        itemId: input.itemId,
        inputPath: input.streamUrl,
        decision: resolvedDecision,
        probe: resolvedProbe,
        audioTracks,
        subtitles: [],
        startSeconds,
        playId: input.playId,
        seekToken: input.seekToken,
        remoteLive: live,
        iptvEntryId: input.iptvEntryId,
      });
      return {
        ...plan,
        live,
        iptvEntryId: input.iptvEntryId,
        title: input.title,
      };
    } catch (error) {
      // Remux copy falhou (codec incompatível) — tenta transcodificar.
      if (
        resolvedDecision.strategy === 'remux' ||
        resolvedDecision.strategy === 'transcode-audio'
      ) {
        this.logger.warn(
          `remux remoto falhou, tentando transcode (${input.iptvEntryId ?? 'n/a'})`,
        );
        const transcode: PlaybackDecision = {
          ...resolvedDecision,
          strategy: 'transcode',
        };
        const plan = await this.openHlsSession({
          accountId: input.accountId,
          itemId: input.itemId,
          inputPath: input.streamUrl,
          decision: transcode,
          probe: resolvedProbe,
          audioTracks,
          subtitles: [],
          startSeconds,
          playId: input.playId,
          seekToken: input.seekToken,
          remoteLive: live,
          iptvEntryId: input.iptvEntryId,
        });
        return {
          ...plan,
          live,
          iptvEntryId: input.iptvEntryId,
          title: input.title,
        };
      }
      throw error;
    }
  }

  async probeUrl(streamUrl: string): Promise<ProbeResult> {
    const ffprobe = this.ffprobePath;
    if (!ffprobe) {
      throw new ServiceUnavailableException({
        status: 'error',
        message: 'O FFprobe não está disponível neste servidor.',
      });
    }
    const stdout = await this.run(
      ffprobe,
      [
        '-v',
        'error',
        '-rw_timeout',
        '15000000',
        '-probesize',
        '5000000',
        '-analyzeduration',
        '10000000',
        '-print_format',
        'json',
        '-show_streams',
        '-show_format',
        streamUrl,
      ],
      25_000,
    );
    return parseProbePayload(JSON.parse(stdout) as unknown);
  }

  private async openHlsSession(input: {
    accountId: string;
    itemId: string;
    inputPath: string;
    decision: PlaybackDecision;
    probe: ProbeResult;
    audioTracks: AudioTrackInfo[];
    subtitles: SubtitleTrackInfo[];
    startSeconds: number;
    playId?: string | null;
    seekToken?: number | null;
    remoteLive?: boolean;
    iptvEntryId?: string;
  }): Promise<PlaybackPlan> {
    const key = `${input.accountId}:${input.itemId}`;
    const claim = this.claimOpen(key, input.playId ?? null, input.seekToken ?? null);
    if (!claim) {
      return this.replacedPlan(input.accountId, input.itemId);
    }
    const existing = [...this.sessions.values()].find(
      (session) =>
        session.accountId === input.accountId && session.itemId === input.itemId,
    );
    if (
      existing &&
      existing.decision.audioIndex === input.decision.audioIndex &&
      existing.inputPath === input.inputPath &&
      hlsSessionMatchesStart(existing.startSeconds, input.startSeconds)
    ) {
      if (!this.ownsOpen(key, claim)) {
        return this.currentPlan(input.accountId, input.itemId) ?? this.toPlan(existing);
      }
      existing.lastAccess = Date.now();
      await existing.ready;
      return this.toPlan(existing);
    }
    if (existing && this.ownsOpen(key, claim)) {
      await this.stopSession(existing.id);
    }
    if (!this.ownsOpen(key, claim)) {
      return this.replacedPlan(input.accountId, input.itemId);
    }
    await this.ensureCapacity();
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atomix-hls-'));
    const id = randomUUID();
    const session: SessionRecord = {
      id,
      accountId: input.accountId,
      itemId: input.itemId,
      dir,
      decision: input.decision,
      durationSeconds: input.probe.durationSeconds,
      inputPath: input.inputPath,
      audioTracks: input.audioTracks,
      subtitles: input.subtitles,
      startSeconds: input.startSeconds,
      videoWidth: videoSizeOf(input.probe).width,
      videoHeight: videoHeightOf(input.probe),
      process: null,
      ready: Promise.resolve(),
      lastAccess: Date.now(),
      startedAt: Date.now(),
      stderr: '',
      remoteLive: input.remoteLive === true,
      iptvEntryId: input.iptvEntryId,
    };
    if (!this.ownsOpen(key, claim)) {
      await rm(dir, { recursive: true, force: true });
      return this.replacedPlan(input.accountId, input.itemId);
    }
    session.ready = this.startSession(session);
    this.sessions.set(id, session);
    try {
      await session.ready;
    } catch (error) {
      this.sessions.delete(id);
      await this.removeSessionDir(dir);
      throw error;
    }
    if (!this.ownsOpen(key, claim)) {
      await this.stopSession(id);
      return this.replacedPlan(input.accountId, input.itemId);
    }
    return this.toPlan(session);
  }

  private claimOpen(key: string, playId: string | null, seekToken: number | null) {
    const current = this.openings.get(key);
    if (playId && current?.play === playId && (seekToken ?? 0) < current.seek) {
      return null;
    }
    const claim = playId
      ? { play: playId, seek: seekToken ?? 0 }
      : { play: current?.play ?? `local-${randomUUID()}`, seek: (current?.seek ?? 0) + 1 };
    this.openings.set(key, claim);
    return claim;
  }

  private ownsOpen(key: string, claim: { play: string; seek: number }) {
    const current = this.openings.get(key);
    return current?.play === claim.play && current.seek === claim.seek;
  }

  private replacedPlan(accountId: string, itemId: string) {
    const winner = this.currentPlan(accountId, itemId);
    if (winner) {
      return winner;
    }
    throw new ServiceUnavailableException({
      status: 'error',
      message: 'A busca foi substituída por outra.',
    });
  }

  private currentPlan(accountId: string, itemId: string) {
    const session = [...this.sessions.values()].find(
      (item) => item.accountId === accountId && item.itemId === itemId,
    );
    return session ? this.toPlan(session) : null;
  }

  async selectAudio(
    sessionId: string,
    accountId: string,
    audioIndex: number,
    positionSeconds: number,
    playId?: string | null,
    seekToken?: number | null,
  ) {
    const session = this.getSession(sessionId, accountId);
    if (!session) {
      return null;
    }
    if (session.decision.audioIndex === audioIndex) {
      return this.toPlan(session);
    }
    return this.openSession({
      accountId,
      itemId: session.itemId,
      filePath: session.inputPath,
      audioIndex,
      startSeconds: positionSeconds,
      playId,
      seekToken,
    });
  }

  async ensureSessionSubtitle(session: SessionRecord, asset: string) {
    const trackId = asset.match(/^sub_([a-z0-9]+)\.vtt$/i)?.[1];
    if (!trackId) {
      return false;
    }
    const target = path.join(session.dir, asset);
    if (existsSync(target)) {
      return true;
    }
    return this.writeSubtitle(session.inputPath, session.subtitles, trackId, target);
  }

  async readDirectSubtitle(filePath: string, trackId: string) {
    const probe = await this.probeFile(filePath);
    const tracks = await this.subtitleTracks(filePath, probe);
    const dir = path.join(os.tmpdir(), 'atomix-subs');
    await mkdir(dir, { recursive: true });
    const name = subtitleFileName(trackId);
    if (!name) {
      return null;
    }
    const target = path.join(dir, name);
    const written = await this.writeSubtitle(filePath, tracks, trackId, target);
    if (!written) {
      return null;
    }
    return readFile(target);
  }

  getSession(sessionId: string, accountId: string) {
    const session = this.sessions.get(sessionId);
    if (!session || session.accountId !== accountId) {
      return null;
    }
    session.lastAccess = Date.now();
    return session;
  }

  async readAsset(session: SessionRecord, asset: string) {
    const full = path.join(session.dir, asset);
    if (!full.startsWith(session.dir) || !existsSync(full)) {
      return null;
    }
    return readFile(full);
  }

  async onModuleDestroy() {
    if (this.cleaner) {
      clearInterval(this.cleaner);
    }
    await Promise.all(
      [...this.sessions.keys()].map((id) => this.stopSession(id)),
    );
  }

  private async startSession(session: SessionRecord) {
    const ffmpeg = this.ffmpegPath;
    if (!ffmpeg) {
      throw new ServiceUnavailableException({
        status: 'error',
        message: 'FFmpeg indisponível.',
      });
    }
    const remoteHttp = /^https?:\/\//i.test(session.inputPath);
    const slidingWindow = session.remoteLive === true;
    const canRetryAccurate =
      !remoteHttp &&
      session.startSeconds > 0.5 &&
      (session.decision.strategy === 'remux' ||
        session.decision.strategy === 'transcode-audio');

    const preferred = session.subtitles.find(
      (track) => track.id === preferredSubtitleId(session.subtitles) && track.supported,
    );
    if (preferred && !session.remoteLive) {
      void this.writeSubtitle(
        session.inputPath,
        session.subtitles,
        preferred.id,
        path.join(session.dir, `sub_${preferred.id}.vtt`),
      );
    }

    const launch = async (accurateSeek: boolean) => {
      const args = buildHlsArgs(
        session.inputPath,
        session.dir,
        session.decision,
        session.startSeconds,
        { remoteHttp, slidingWindow, accurateSeek },
      );
      session.process = this.spawnLogged(ffmpeg, args, session);
      await this.waitForPlaylist(session, this.playlistTimeoutMs(session, accurateSeek));
    };

    try {
      await launch(false);
    } catch (error) {
      if (!canRetryAccurate) {
        if (session.stderr.trim()) {
          this.logger.warn(`ffmpeg stderr: ${session.stderr.trim().slice(-800)}`);
        }
        throw error;
      }
      this.logger.warn(
        `seek rápido falhou em ${Math.round(session.startSeconds)}s; tentando seek preciso`,
      );
      if (session.process && session.process.exitCode == null) {
        try {
          session.process.kill('SIGKILL');
        } catch {
          /* já encerrou */
        }
      }
      session.process = null;
      session.stderr = '';
      await this.clearSessionOutputs(session.dir);
      await launch(true);
    }
  }

  private playlistTimeoutMs(session: SessionRecord, accurateSeek: boolean) {
    if (!accurateSeek || session.startSeconds < 1) {
      return 45_000;
    }
    // Seek preciso precisa ler até o ponto: dá margem em arquivos longos.
    return Math.min(180_000, 60_000 + Math.floor(session.startSeconds * 20));
  }

  private spawnLogged(
    binary: string,
    args: string[],
    session: SessionRecord,
  ) {
    const child = spawn(binary, args, {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      session.stderr = `${session.stderr}${chunk.toString('utf8')}`.slice(-4000);
    });
    child.on('exit', (code) => {
      if (code && code !== 0 && !existsSync(path.join(session.dir, 'index.m3u8'))) {
        this.logger.warn(`FFmpeg encerrou com código ${code}`);
      }
    });
    return child;
  }

  private async waitForPlaylist(session: SessionRecord, timeoutMs = 45_000) {
    const playlist = path.join(session.dir, 'index.m3u8');
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (existsSync(playlist)) {
        const names = await readdir(session.dir);
        if (
          names.some(
            (name) =>
              name.endsWith('.m4s') ||
              name.endsWith('.ts') ||
              name === 'init.mp4',
          )
        ) {
          return;
        }
      }
      const proc = session.process;
      if (proc && proc.exitCode != null && proc.exitCode !== 0) {
        throw new ServiceUnavailableException({
          status: 'error',
          message:
            'Não foi possível iniciar a conversão deste arquivo. Consulte os logs do servidor.',
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new ServiceUnavailableException({
      status: 'error',
      message: 'A conversão demorou demais para gerar o primeiro trecho de vídeo.',
    });
  }

  private toPlan(session: SessionRecord): PlaybackPlan {
    const preferred = preferredSubtitleId(session.subtitles);
    return {
      mode: 'hls',
      strategy: session.decision.strategy,
      sessionId: session.id,
      durationSeconds: session.durationSeconds,
      videoCodec: session.decision.videoCodec,
      audioCodec: session.decision.audioCodec,
      container: session.decision.container,
      ffmpegAvailable: true,
      subtitleUrl: preferred && !session.remoteLive ? `sub_${preferred}.vtt` : null,
      audioTracks: session.audioTracks,
      audioIndex: session.decision.audioIndex,
      subtitles: session.subtitles,
      preferredSubtitleId: preferred,
      startSeconds: session.startSeconds,
      videoWidth: session.videoWidth,
      videoHeight: session.videoHeight,
      live: session.remoteLive === true,
      iptvEntryId: session.iptvEntryId,
    };
  }

  private directPlan(
    decision: PlaybackDecision,
    probe: ProbeResult,
    audioTracks: AudioTrackInfo[],
    subtitles: SubtitleTrackInfo[],
    startSeconds = 0,
  ): PlaybackPlan {
    return {
      mode: 'direct',
      strategy: decision.strategy,
      sessionId: null,
      durationSeconds: probe.durationSeconds,
      videoCodec: decision.videoCodec,
      audioCodec: decision.audioCodec,
      container: decision.container,
      ffmpegAvailable: this.available(),
      subtitleUrl: null,
      audioTracks,
      audioIndex: decision.audioIndex,
      subtitles,
      preferredSubtitleId: preferredSubtitleId(subtitles),
      startSeconds: Math.max(0, startSeconds),
      videoWidth: videoSizeOf(probe).width,
      videoHeight: videoHeightOf(probe),
    };
  }

  private withAudioChoice(
    decision: PlaybackDecision | null,
    probe: ProbeResult,
    audioIndex?: number | null,
  ) {
    if (!decision || audioIndex == null) {
      return decision;
    }
    const track = probe.streams.find(
      (stream) => stream.codecType === 'audio' && stream.index === audioIndex,
    );
    if (!track) {
      return decision;
    }
    const next: PlaybackDecision = {
      ...decision,
      audioIndex: track.index,
      audioCodec: track.codecName,
    };
    if (next.strategy === 'direct' && next.audioIndex !== decision.audioIndex) {
      next.strategy = 'remux';
    }
    return next;
  }

  private async subtitleTracks(filePath: string, probe: ProbeResult) {
    let siblings: string[] = [];
    try {
      siblings = await readdir(path.dirname(filePath));
    } catch {
      siblings = [];
    }
    const external = matchExternalSubtitles(path.basename(filePath), siblings);
    return [
      ...embeddedSubtitles(probe.streams),
      ...externalSubtitles(external),
    ];
  }

  private async writeSubtitle(
    filePath: string,
    tracks: SubtitleTrackInfo[],
    trackId: string,
    target: string,
  ) {
    const ffmpeg = this.ffmpegPath;
    const track = tracks.find((item) => item.id === trackId && item.supported);
    if (!ffmpeg || !track) {
      return false;
    }
    if (existsSync(target)) {
      return true;
    }
    try {
      if (track.source === 'embedded' && track.index != null) {
        await this.run(ffmpeg, buildSubtitleArgs(filePath, target, track.index));
      } else if (track.fileName) {
        const root = path.dirname(filePath);
        const sidecar = path.join(root, track.fileName);
        const relative = path.relative(root, sidecar);
        if (relative.startsWith('..') || path.isAbsolute(relative)) {
          return false;
        }
        await this.run(ffmpeg, buildExternalSubtitleArgs(sidecar, target));
      } else {
        return false;
      }
      return existsSync(target);
    } catch (error) {
      this.logger.warn(
        error instanceof Error ? error.message : `falha ao extrair a legenda ${trackId}`,
      );
      return false;
    }
  }

  private async ensureCapacity() {
    const running = [...this.sessions.values()].filter(
      (session) => session.process && session.process.exitCode == null,
    );
    if (running.length < MAX_SESSIONS) {
      return;
    }
    const oldest = running.sort((left, right) => left.lastAccess - right.lastAccess)[0];
    if (oldest && Date.now() - oldest.lastAccess > 15_000) {
      await this.stopSession(oldest.id);
      return;
    }
    throw new ServiceUnavailableException({
      status: 'error',
      message: 'Há conversões em andamento. Tente novamente em instantes.',
    });
  }

  private async reapIdle() {
    const now = Date.now();
    for (const session of this.sessions.values()) {
      if (now - session.lastAccess > IDLE_MS) {
        await this.stopSession(session.id);
      }
    }
  }

  private async stopSession(id: string) {
    const session = this.sessions.get(id);
    if (!session) {
      return;
    }
    this.sessions.delete(id);
    const proc = session.process;
    if (proc && proc.exitCode == null && proc.signalCode == null) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) {
            return;
          }
          settled = true;
          resolve();
        };
        proc.once('exit', finish);
        try {
          proc.kill('SIGTERM');
        } catch {
          finish();
          return;
        }
        const killTimer = setTimeout(() => {
          try {
            if (proc.exitCode == null && proc.signalCode == null) {
              proc.kill('SIGKILL');
            }
          } catch {
            /* processo já saiu */
          }
        }, 1_500);
        const giveUp = setTimeout(finish, 3_000);
        proc.once('exit', () => {
          clearTimeout(killTimer);
          clearTimeout(giveUp);
        });
      });
    }
    await this.removeSessionDir(session.dir);
  }

  private async clearSessionOutputs(dir: string) {
    try {
      const names = await readdir(dir);
      await Promise.all(
        names.map((name) => rm(path.join(dir, name), { recursive: true, force: true })),
      );
    } catch {
      /* pasta ainda vazia / já limpa */
    }
  }

  private async removeSessionDir(dir: string) {
    // FFmpeg ainda pode soltar segmento no disco — tenta de novo se ENOTEMPTY/EBUSY.
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        await rm(dir, { recursive: true, force: true });
        return;
      } catch (error) {
        const code =
          error && typeof error === 'object' && 'code' in error
            ? String((error as { code?: string }).code)
            : '';
        if (code !== 'ENOTEMPTY' && code !== 'EBUSY') {
          this.logger.warn(
            `falha ao limpar pasta HLS: ${
              error instanceof Error ? error.message : 'erro'
            }`,
          );
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
      }
    }
    this.logger.warn(`pasta HLS não removida: ${dir}`);
  }

  private resolveBinary(kind: 'ffmpeg' | 'ffprobe') {
    const envKey = kind === 'ffmpeg' ? 'FFMPEG_PATH' : 'FFPROBE_PATH';
    const fromEnv = this.config.get<string>(envKey)?.trim();
    if (fromEnv && existsSync(fromEnv)) {
      return fromEnv;
    }
    // Preferir binários do sistema (Docker: apt ffmpeg 5.x). Os pacotes
    // *-static (ex.: ffprobe 4.0.2) segfaultam em streams MPEG-TS de rede.
    const fromPath = resolveOnPath(kind);
    if (fromPath) {
      return fromPath;
    }
    try {
      if (kind === 'ffmpeg') {
        const packed = require('ffmpeg-static') as string | null;
        if (packed && existsSync(packed)) {
          return packed;
        }
      } else {
        const packed = require('ffprobe-static') as { path?: string };
        if (packed.path && existsSync(packed.path)) {
          return packed.path;
        }
      }
    } catch (error) {
      this.logger.debug(`Pacote ${kind}-static indisponível`);
      void error;
    }
    return null;
  }

  private run(binary: string, args: string[], timeoutMs = 0) {
    return new Promise<string>((resolve, reject) => {
      const child = spawn(binary, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              child.kill('SIGKILL');
              reject(
                new ServiceUnavailableException({
                  status: 'error',
                  message: 'A análise do vídeo demorou demais.',
                }),
              );
            }, timeoutMs)
          : null;
      child.stdout?.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });
      child.on('error', (error) => {
        if (timer) {
          clearTimeout(timer);
        }
        reject(error);
      });
      child.on('close', (code) => {
        if (timer) {
          clearTimeout(timer);
        }
        if (code === 0) {
          resolve(stdout);
          return;
        }
        this.logger.warn(`Comando ${kindName(binary)} falhou (${code})`);
        reject(
          new ServiceUnavailableException({
            status: 'error',
            message: 'Não foi possível analisar o arquivo de vídeo.',
          }),
        );
        void stderr;
      });
    });
  }
}

function kindName(binary: string) {
  return path.basename(binary).replace(/\.exe$/i, '');
}

function resolveOnPath(kind: 'ffmpeg' | 'ffprobe') {
  const names =
    process.platform === 'win32' ? [`${kind}.exe`, kind] : [kind];
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  const extras =
    process.platform === 'win32'
      ? []
      : ['/usr/bin', '/usr/local/bin', '/bin'];
  for (const dir of [...extras, ...dirs]) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}
