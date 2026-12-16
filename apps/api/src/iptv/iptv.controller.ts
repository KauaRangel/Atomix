import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { AdminGuard } from '../auth/admin.guard.js';
import { IptvService } from './iptv.service.js';
import { IptvImportService } from './iptv-import.service.js';
import { IptvIntegrityService } from './iptv-integrity.service.js';
import { IPTV_INTEGRITY_STATUSES } from './iptv-integrity-types.js';
import { iptvUploadMulterOptions } from './iptv-upload.storage.js';

class CreateManagedListDto {
  @IsString()
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

class CreateUrlSourceDto {
  @IsString()
  @MaxLength(200)
  name!: string;

  @IsString()
  @MaxLength(4000)
  url!: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

class ImportUrlDto {
  @IsString()
  @MaxLength(4000)
  url!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  feedName?: string;

  @IsOptional()
  @IsUUID()
  feedId?: string;
}

class PreviewUrlDto {
  @IsString()
  @MaxLength(4000)
  url!: string;
}

class UpdateFeedDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

class RescanActionsDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5_000)
  @IsUUID('4', { each: true })
  removeEntryIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5_000)
  @IsUUID('4', { each: true })
  hideEntryIds?: string[];

  @IsOptional()
  @IsIn(['unavailable', 'manual'])
  hideReason?: 'unavailable' | 'manual';
}

class UpdateSourceDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  url?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

class UpdateEntryDto {
  @IsOptional()
  @IsIn(['live', 'movie', 'series', 'unknown'])
  contentType?: 'live' | 'movie' | 'series' | 'unknown';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  name?: string;
}

class AssignTmdbDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  tmdbId!: number;
}

class CleanupIntegrityDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5_000)
  @IsUUID('4', { each: true })
  entryIds?: string[];
}

@ApiTags('iptv')
@Controller('iptv')
export class IptvController {
  constructor(
    private readonly iptv: IptvService,
    private readonly imports: IptvImportService,
    private readonly integrity: IptvIntegrityService,
  ) {}

  @Get('sources')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Lista próprias e fontes M3U' })
  listSources() {
    return this.iptv.listSources();
  }

  @Post('sources')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary: 'Cria lista própria Atomix (apenas nome). Importação é etapa seguinte.',
  })
  createManagedList(@Body() body: CreateManagedListDto) {
    return this.iptv.createManagedList(body);
  }

  @Post('sources/from-url')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary: 'Desativado: origem M3U não é cadastrada. Use lista própria + import/url',
  })
  createSource(@Body() body: CreateUrlSourceDto) {
    return this.iptv.createUrlSource(body);
  }

  @Get('sources/:id/playlist')
  @UseGuards(AdminGuard)
  @Header('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8')
  @ApiOperation({
    summary:
      'M3U próprio gerado pelo Atomix a partir do banco (não é a lista original do usuário)',
  })
  async ownedPlaylist(@Param('id') id: string) {
    return this.iptv.getOwnedPlaylistText(id);
  }

  @Get('import/limits')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Limites públicos de upload/importação M3U' })
  importLimits() {
    return this.imports.importLimits();
  }

  @Get('sources/:id/summary')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Resumo da lista própria (conteúdos, fontes, pendências, histórico)' })
  sourceSummary(@Param('id') id: string) {
    return this.imports.sourceSummary(id);
  }

  @Post('sources/:id/import/preview-url')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Analisa uma URL M3U sem gravar (contagem e amostra)' })
  previewImportUrl(@Param('id') id: string, @Body() body: PreviewUrlDto) {
    return this.imports.previewImport(id, { kind: 'url', url: body.url });
  }

  @Post('sources/:id/import/preview-file')
  @UseGuards(AdminGuard)
  @UseInterceptors(FileInterceptor('file', iptvUploadMulterOptions()))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Analisa um arquivo M3U sem gravar (contagem e amostra)' })
  async previewImportFile(
    @Param('id') id: string,
    @UploadedFile()
    file: { path?: string; originalname?: string; size?: number; buffer?: Buffer } | undefined,
  ) {
    if (file?.path) {
      return this.imports.previewImport(id, {
        kind: 'filePath',
        filePath: file.path,
        fileName: file.originalname,
        byteSize: file.size,
      });
    }
    if (!file?.buffer?.byteLength) {
      throw new BadRequestException({
        status: 'error',
        message: 'Envie um arquivo M3U válido.',
      });
    }
    return this.imports.previewImport(id, {
      kind: 'file',
      content: file.buffer,
      fileName: file.originalname,
    });
  }

  @Post('sources/:id/import/url')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary:
      'Adiciona fonte M3U por URL à lista própria (verifica streams e grava apenas aprovados)',
  })
  importFromUrl(@Param('id') id: string, @Body() body: ImportUrlDto) {
    return this.imports.startImport(
      id,
      { kind: 'url', url: body.url },
      { feedName: body.feedName, feedId: body.feedId },
    );
  }

  @Post('sources/:id/import/file')
  @UseGuards(AdminGuard)
  @UseInterceptors(FileInterceptor('file', iptvUploadMulterOptions()))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Adiciona fonte M3U por arquivo (streaming em disco; identificação TMDB em fila separada)',
  })
  async importIntoList(
    @Param('id') id: string,
    @UploadedFile()
    file: { path?: string; originalname?: string; size?: number; buffer?: Buffer } | undefined,
    @Body('feedName') feedName?: string,
    @Body('feedId') feedId?: string,
  ) {
    if (file?.path) {
      return this.imports.startImport(
        id,
        {
          kind: 'filePath',
          filePath: file.path,
          fileName: file.originalname,
          byteSize: file.size,
        },
        { feedName, feedId },
      );
    }
    if (!file?.buffer?.byteLength) {
      throw new BadRequestException({
        status: 'error',
        message: 'Envie um arquivo M3U válido.',
      });
    }
    return this.imports.startImport(
      id,
      {
        kind: 'file',
        content: file.buffer,
        fileName: file.originalname,
      },
      { feedName, feedId },
    );
  }

  @Get('sources/:id/feeds')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Fontes M3U agregadas na lista própria' })
  listFeeds(@Param('id') id: string) {
    return this.imports.listFeeds(id);
  }

  @Get('feeds/:feedId')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Detalhe e relatório de uma fonte M3U' })
  getFeed(@Param('feedId') feedId: string) {
    return this.imports.getFeed(feedId);
  }

  @Patch('feeds/:feedId')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Renomeia ou ativa/desativa uma fonte M3U' })
  updateFeed(@Param('feedId') feedId: string, @Body() body: UpdateFeedDto) {
    return this.imports.updateFeed(feedId, body);
  }

  @Post('feeds/:feedId/refresh')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Atualiza individualmente uma fonte importada por URL' })
  refreshFeed(@Param('feedId') feedId: string) {
    return this.imports.refreshFeed(feedId);
  }

  @Delete('feeds/:feedId')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary:
      'Remove a fonte e suas entradas; conteúdos ainda presentes em outras fontes permanecem',
  })
  deleteFeed(@Param('feedId') feedId: string) {
    return this.imports.deleteFeed(feedId);
  }

  @Get('sources/:id/imports')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Histórico de importações da lista' })
  listImports(@Param('id') id: string) {
    return this.imports.listImportRuns(id);
  }

  @Get('imports/:runId')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Detalhe de uma importação' })
  getImport(@Param('runId') runId: string) {
    return this.imports.getImportRun(runId);
  }

  @Get('sources/:id/pending')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Conteúdos com fonte ok aguardando identificação TMDB' })
  listPending(@Param('id') id: string, @Query('limit') limit?: string) {
    const parsed = limit ? Number(limit) : undefined;
    return this.imports.listPending(id, Number.isFinite(parsed) ? parsed : undefined);
  }

  @Delete('entries/:id/pending')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Remove entrada pendente de identificação' })
  removePending(@Param('id') id: string) {
    return this.imports.removePendingEntry(id);
  }

  @Get('sources/:id/rescan-report')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Relatório pós-varredura (sem remover/ocultar automaticamente)' })
  rescanReport(@Param('id') id: string) {
    return this.integrity.rescanReport(id);
  }

  @Post('sources/:id/rescan-actions')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary: 'Aplica remoção/ocultação confirmada pelo usuário após a varredura',
  })
  rescanActions(@Param('id') id: string, @Body() body: RescanActionsDto) {
    return this.integrity.applyRescanActions(id, body);
  }

  @Post('sources/import-file')
  @UseGuards(AdminGuard)
  @UseInterceptors(FileInterceptor('file', iptvUploadMulterOptions()))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOperation({
    summary:
      'Desativado: arquivo original não vira lista permanente. Crie uma lista própria e use POST .../import/file',
  })
  async importFile(
    @UploadedFile() file: { buffer?: Buffer; originalname?: string } | undefined,
    @Body('name') name?: string,
  ) {
    return this.iptv.importFileSource({
      name: name || file?.originalname || 'Lista importada',
      content: file?.buffer ?? '',
    });
  }

  @Patch('sources/:id')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Atualiza fonte IPTV' })
  updateSource(@Param('id') id: string, @Body() body: UpdateSourceDto) {
    return this.iptv.updateSource(id, body);
  }

  @Delete('sources/:id')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Remove fonte e entradas associadas' })
  deleteSource(@Param('id') id: string) {
    return this.iptv.deleteSource(id);
  }

  @Post('sources/:id/sync')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Enfileira sincronização da lista em segundo plano' })
  syncSource(@Param('id') id: string) {
    return this.iptv.syncSource(id);
  }

  @Get('channels')
  @ApiOperation({ summary: 'Canais ao vivo disponíveis' })
  channels(
    @Query('q') q?: string,
    @Query('group') group?: string,
    @Query('limit') limit?: string,
  ) {
    const parsed = limit ? Number(limit) : undefined;
    return this.iptv.channels({
      q,
      group,
      limit: Number.isFinite(parsed) ? parsed : undefined,
    });
  }

  @Patch('entries/:id')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Corrige tipo ou nome de uma entrada' })
  updateEntry(@Param('id') id: string, @Body() body: UpdateEntryDto) {
    return this.iptv.updateEntry(id, body);
  }

  @Post('identify')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary: 'Identifica VOD IPTV no TMDB (lote). Use retryMisses para reprocessar falhas.',
  })
  identify(
    @Query('retryMisses') retryMisses?: string,
    @Query('moviesOnly') moviesOnly?: string,
    @Query('seriesOnly') seriesOnly?: string,
  ) {
    return this.iptv.identifyPending({
      retryMisses: retryMisses === '1' || retryMisses === 'true',
      moviesOnly: moviesOnly === '1' || moviesOnly === 'true',
      seriesOnly: seriesOnly === '1' || seriesOnly === 'true',
    });
  }

  @Post('identify/movies/reprocess')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary:
      'Reprocessa filmes M3U pendentes em segundo plano (novas estratégias, sem reimportar)',
  })
  reprocessMovies(@Query('sourceId') sourceId?: string) {
    return this.iptv.startMovieReprocess(sourceId?.trim() || undefined);
  }

  @Post('sources/:id/identify/movies/reprocess')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary: 'Reprocessa filmes pendentes de uma lista própria em segundo plano',
  })
  reprocessSourceMovies(@Param('id') id: string) {
    return this.iptv.startMovieReprocess(id);
  }

  @Get('identify/stats')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Diagnóstico de classificação e identificação IPTV' })
  identifyStats() {
    return this.iptv.identificationStats();
  }

  @Post('entries/:id/identify')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary:
      'Identificação manual IPTV: associa TMDB à entrada (e ao grupo da série) sem alterar streams',
  })
  async assignEntryTmdb(@Param('id') id: string, @Body() body: AssignTmdbDto) {
    try {
      return await this.iptv.assignEntryTmdb(id, body.tmdbId);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha na identificação.';
      if (message.includes('não encontrada')) {
        throw new NotFoundException({ status: 'error', message });
      }
      throw new BadRequestException({ status: 'error', message });
    }
  }

  @Post('sources/:id/integrity/check')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary: 'Inicia verificação de disponibilidade das entradas M3U em segundo plano',
  })
  startIntegrityCheck(@Param('id') id: string) {
    return this.integrity.startCheck(id);
  }

  @Get('sources/:id/integrity')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Resumo da última verificação de integridade da lista' })
  integritySummary(@Param('id') id: string) {
    return this.integrity.latestSummary(id);
  }

  @Get('sources/:id/integrity/runs')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Histórico de verificações de integridade' })
  integrityRuns(@Param('id') id: string) {
    return this.integrity.listRuns(id);
  }

  @Get('integrity/runs/:runId')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Detalhe de uma execução de verificação' })
  integrityRun(@Param('runId') runId: string) {
    return this.integrity.getRun(runId);
  }

  @Get('sources/:id/integrity/entries')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Lista entradas com status de integridade (filtrável)' })
  integrityEntries(
    @Param('id') id: string,
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const allowed = new Set<string>(['all', 'unverified', ...IPTV_INTEGRITY_STATUSES]);
    const normalized = status && allowed.has(status) ? status : 'all';
    return this.integrity.listEntries(id, {
      status: normalized,
      q,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get('sources/:id/integrity/cleanup-preview')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Resumo antes de limpar entradas inválidas do arquivo M3U' })
  cleanupPreview(@Param('id') id: string) {
    return this.integrity.cleanupPreview(id);
  }

  @Post('sources/:id/integrity/cleanup')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary:
      'Remove entradas comprovadamente inválidas do arquivo M3U gerenciado (somente kind=file)',
  })
  cleanupInvalid(@Param('id') id: string, @Body() body: CleanupIntegrityDto) {
    return this.integrity.cleanupInvalid(id, body?.entryIds);
  }
}
