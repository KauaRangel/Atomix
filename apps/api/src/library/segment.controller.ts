import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '../auth/admin.guard.js';
import {
  AnalyzeItemDto,
  AnalyzeSeriesDto,
  CreateSegmentDto,
  SegmentSettingsDto,
  UpdateSegmentDto,
} from './dto/segment.dto.js';
import { nextEpisodeId, seriesKey, validSpan } from './segment-plan.js';
import { SegmentToolError } from './segment-media.js';
import { SegmentStoreService } from './segment-store.service.js';
import { SegmentTaskService } from './segment-task.service.js';
import { LibraryStoreService } from './library-store.service.js';

@ApiTags('segments')
@Controller('segments')
export class SegmentController {
  constructor(
    private readonly store: SegmentStoreService,
    private readonly tasks: SegmentTaskService,
    private readonly libraries: LibraryStoreService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Segmentos de um arquivo para o player' })
  async forItem(@Query('item') item?: string) {
    if (!item?.trim()) {
      throw new BadRequestException({ status: 'error', message: 'Informe o item.' });
    }
    const settings = await this.store.settings();
    const segments = await this.store.segmentsFor(item);
    const libraries = await this.libraries.list();
    const nextItemId = nextEpisodeId(
      libraries.flatMap((library) => library.items),
      item,
    );
    return {
      introSkip: settings.introSkip,
      introSkipSeconds: settings.introSkipSeconds,
      creditsSkip: settings.creditsSkip,
      creditsSkipSeconds: settings.creditsSkipSeconds,
      autoSkipIntro: settings.autoSkipIntro,
      autoSkipCredits: settings.autoSkipCredits,
      nextItemId,
      segments: segments.map((segment) => ({
        id: segment.id,
        itemId: segment.itemId,
        type: segment.type,
        startMs: segment.startMs,
        endMs: segment.endMs,
        method: segment.method,
        confidence: segment.confidence,
        origin: segment.origin,
        fileName: segment.fileName,
      })),
    };
  }

  @Post()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Cria um segmento manual' })
  async create(@Body() body: CreateSegmentDto) {
    try {
      return await this.tasks.createManual(body);
    } catch (error) {
      if (error instanceof SegmentToolError) {
        throw new BadRequestException({ status: 'error', message: error.message });
      }
      throw error;
    }
  }

  @Patch(':id')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Corrige manualmente um segmento' })
  async update(@Param('id') id: string, @Body() body: UpdateSegmentDto) {
    const current = (await this.store.segments()).find((segment) => segment.id === id);
    if (!current) {
      throw new NotFoundException({ status: 'error', message: 'Segmento não encontrado.' });
    }
    const startMs = body.startMs ?? current.startMs;
    const endMs = body.endMs ?? current.endMs;
    if (!validSpan(startMs, endMs, current.durationMs)) {
      throw new BadRequestException({
        status: 'error',
        message: 'O fim do segmento precisa ser posterior ao início e caber na duração do arquivo.',
      });
    }
    const saved = await this.store.updateSegment(id, body);
    if (saved) {
      await this.tasks.rememberCorrection(body.taskId, saved.itemId, saved.type, {
        status: 'manual',
        startMs: saved.rejected ? null : saved.startMs,
        endMs: saved.rejected ? null : saved.endMs,
        method: saved.method,
        confidence: saved.confidence,
        reason: saved.rejected ? 'Detecção rejeitada manualmente.' : 'Correção manual preservada.',
        segmentId: saved.id,
      });
    }
    return saved;
  }
}

@ApiTags('activities')
@Controller('activities')
@UseGuards(AdminGuard)
export class ActivityController {
  constructor(
    private readonly tasks: SegmentTaskService,
    private readonly store: SegmentStoreService,
    private readonly libraries: LibraryStoreService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lista as tarefas reais de análise' })
  list(
    @Query('status') status?: string,
    @Query('type') type?: string,
    @Query('item') item?: string,
    @Query('from') from?: string,
  ) {
    return this.tasks.list({ status, type, itemId: item, from });
  }

  @Get('summary')
  @ApiOperation({ summary: 'Quantidade de atividades em execução' })
  summary() {
    return this.tasks.runningCount();
  }

  @Get('settings')
  @ApiOperation({ summary: 'Configuração da análise de segmentos' })
  settings() {
    return this.store.settings();
  }

  @Patch('settings')
  @ApiOperation({ summary: 'Atualiza a análise automática e o pulo automático' })
  saveSettings(@Body() body: SegmentSettingsDto) {
    return this.store.saveSettings(body);
  }

  @Get('targets')
  @ApiOperation({ summary: 'Séries disponíveis para análise, sem caminhos de arquivo' })
  async targets() {
    const libraries = await this.libraries.list();
    return libraries.map((library) => {
      const seen = new Map<string, { key: string; title: string; episodes: number }>();
      for (const item of library.items) {
        if (item.season == null) {
          continue;
        }
        const key = seriesKey(item);
        const current = seen.get(key) ?? { key, title: item.title, episodes: 0 };
        current.episodes += 1;
        seen.set(key, current);
      }
      return {
        id: library.id,
        name: library.name,
        kind: library.kind,
        series: [...seen.values()],
        movies: library.items.filter((item) => item.season == null).length,
      };
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhe de uma tarefa' })
  async get(@Param('id') id: string) {
    const task = await this.tasks.get(id);
    if (!task) {
      throw new NotFoundException({ status: 'error', message: 'Tarefa não encontrada.' });
    }
    return task;
  }

  @Post('episode')
  @ApiOperation({ summary: 'Enfileira a análise de um episódio' })
  episode(@Body() body: AnalyzeItemDto) {
    return this.tasks.enqueue({
      type: 'analyze-episode',
      name: 'Análise de um episódio',
      itemId: body.itemId,
    });
  }

  @Post('series')
  @ApiOperation({ summary: 'Enfileira a detecção de introduções de uma série' })
  series(@Body() body: AnalyzeSeriesDto) {
    return this.tasks.enqueue({
      type: 'analyze-series',
      name: 'Detecção de introduções da série',
      libraryId: body.libraryId,
      seriesKey: body.seriesKey,
    });
  }

  @Post('movie')
  @ApiOperation({ summary: 'Enfileira a análise de créditos de um filme' })
  movie(@Body() body: AnalyzeItemDto) {
    return this.tasks.enqueue({
      type: 'analyze-movie-credits',
      name: 'Análise de créditos do filme',
      itemId: body.itemId,
    });
  }

  @Post('retry')
  @ApiOperation({ summary: 'Recoloca na fila as análises que falharam' })
  retry() {
    return this.tasks.retryFailed();
  }

  @Post('verify')
  @ApiOperation({ summary: 'Confere se os tempos dos segmentos são válidos' })
  verify() {
    return this.tasks.enqueue({
      type: 'verify-segments',
      name: 'Verificação dos segmentos',
    });
  }

  @Post('sync')
  @ApiOperation({ summary: 'Confirma os segmentos que o player pode usar' })
  sync() {
    return this.tasks.enqueue({
      type: 'sync-segments',
      name: 'Sincronização dos segmentos com o player',
    });
  }

  @Post(':id/cancel')
  @ApiOperation({ summary: 'Cancela uma tarefa em execução ou na fila' })
  async cancel(@Param('id') id: string) {
    const task = await this.tasks.cancel(id);
    if (!task) {
      throw new NotFoundException({ status: 'error', message: 'Tarefa não encontrada.' });
    }
    return task;
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove o histórico da tarefa, sem apagar segmentos' })
  async remove(@Param('id') id: string) {
    const removed = await this.tasks.removeHistory(id);
    if (!removed) {
      throw new BadRequestException({
        status: 'error',
        message: 'Essa tarefa não pode ser removida agora.',
      });
    }
    return { ok: true };
  }
}
