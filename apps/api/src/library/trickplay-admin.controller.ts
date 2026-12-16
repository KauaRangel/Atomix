import { Body, BadRequestException, Controller, Get, NotFoundException, Post, Put, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '../auth/admin.guard.js';
import { SegmentTaskService } from './segment-task.service.js';
import { TrickplaySettingsService } from './trickplay-settings.service.js';
import type { TrickplaySettings } from './trickplay-plan.js';

@ApiTags('trickplay')
@Controller('trickplay')
@UseGuards(AdminGuard)
export class TrickplayAdminController {
  constructor(
    private readonly settings: TrickplaySettingsService,
    private readonly tasks: SegmentTaskService,
  ) {}

  @Get('settings')
  @ApiOperation({ summary: 'Configuração global da geração de miniaturas' })
  getSettings() {
    return this.settings.get();
  }

  @Put('settings')
  @ApiOperation({ summary: 'Salva a configuração global da geração de miniaturas' })
  saveSettings(@Body() body: Partial<TrickplaySettings>) {
    return this.settings.save(body ?? {});
  }

  @Get('library')
  @ApiOperation({ summary: 'Situação das miniaturas na biblioteca, sem caminhos de arquivo' })
  library() {
    return this.tasks.trickplayLibrary();
  }

  @Post('generate')
  @ApiOperation({ summary: 'Coloca miniaturas pendentes na fila de atividades' })
  async generate(@Body() body: { scope?: string; itemId?: string; seriesKey?: string; season?: number }) {
    if (body?.scope === 'failed') {
      return this.tasks.retryFailedTrickplay();
    }
    if (body?.scope === 'season') {
      const season = Number(body.season);
      if (!body.seriesKey?.trim() || !Number.isInteger(season) || season < 0 || season > 200) {
        throw new BadRequestException({ status: 'error', message: 'Escolha uma temporada para gerar.' });
      }
      const result = await this.tasks.requestTrickplaySeason(body.seriesKey.trim(), season);
      if (result.episodes === 0) {
        throw new NotFoundException({ status: 'error', message: 'Temporada não encontrada na biblioteca.' });
      }
      return result;
    }
    if (body?.scope === 'item') {
      if (!body.itemId?.trim()) {
        throw new BadRequestException({ status: 'error', message: 'Escolha uma mídia para gerar.' });
      }
      const result = await this.tasks.requestTrickplay(body.itemId);
      if (result.status === 'missing') {
        throw new NotFoundException({ status: 'error', message: 'Mídia não encontrada.' });
      }
      return result;
    }
    return this.tasks.enqueuePendingTrickplay();
  }

  @Post('clear')
  @ApiOperation({
    summary: 'Remove apenas arquivos Trickplay (cache e sidecar), sem tocar na mídia original',
  })
  async clear(
    @Body() body: { scope?: string; itemId?: string; seriesKey?: string; season?: number },
  ) {
    const scope = body?.scope;
    if (scope === 'item') {
      if (!body.itemId?.trim()) {
        throw new BadRequestException({ status: 'error', message: 'Escolha uma mídia para limpar.' });
      }
      const result = await this.tasks.clearTrickplay({ scope: 'item', itemId: body.itemId.trim() });
      if (result.status === 'missing') {
        throw new NotFoundException({ status: 'error', message: 'Mídia não encontrada.' });
      }
      return result;
    }
    if (scope === 'season') {
      const season = Number(body.season);
      if (!body.seriesKey?.trim() || !Number.isInteger(season) || season < 0 || season > 200) {
        throw new BadRequestException({ status: 'error', message: 'Escolha uma temporada para limpar.' });
      }
      return this.tasks.clearTrickplay({
        scope: 'season',
        seriesKey: body.seriesKey.trim(),
        season,
      });
    }
    if (scope === 'series') {
      if (!body.seriesKey?.trim()) {
        throw new BadRequestException({ status: 'error', message: 'Escolha uma série para limpar.' });
      }
      return this.tasks.clearTrickplay({ scope: 'series', seriesKey: body.seriesKey.trim() });
    }
    throw new BadRequestException({
      status: 'error',
      message: 'Informe o escopo da remoção: item, season ou series.',
    });
  }
}
