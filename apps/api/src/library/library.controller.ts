import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Inject,
  MessageEvent,
  NotFoundException,
  Param,
  ParseFilePipe,
  Patch,
  Post,
  Query,
  Sse,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  forwardRef,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { MaxFileSizeValidator } from '@nestjs/common';
import {
  AuthorizeRootDto,
  CreateLibraryDto,
  FolderQueryDto,
  ImageAssignDto,
  ItemMetadataDto,
  TagNameDto,
  UpdateLibraryDto,
} from './dto/library.dto.js';
import { AdminGuard } from '../auth/admin.guard.js';
import { Public } from '../auth/public.decorator.js';
import { AuthService } from '../auth/auth.service.js';
import { currentAccountId } from '../auth/request-context.js';
import { LibraryActivity } from './library-activity.js';
import { LibraryFacetService } from './library-facet.service.js';
import { LibraryService } from './library.service.js';
import { MovieRemovalService } from './movie-removal.service.js';
import { MediaInfoService } from './media-info.service.js';
import { TagsService } from './tags.service.js';
import type { ImageKind } from './media-edit.js';

@ApiTags('libraries')
@Controller('libraries')
export class LibraryController {
  constructor(
    private readonly libraries: LibraryService,
    private readonly activity: LibraryActivity,
    private readonly facets: LibraryFacetService,
    private readonly mediaInfo: MediaInfoService,
    private readonly tags: TagsService,
    private readonly removals: MovieRemovalService,
    @Inject(forwardRef(() => AuthService))
    private readonly auth: AuthService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lista as bibliotecas locais cadastradas' })
  list() {
    return this.libraries.listPublic();
  }

  @Get('nav')
  @ApiOperation({ summary: 'Seções de navegação criadas por bibliotecas' })
  nav() {
    return this.libraries.navItems();
  }

  @Get('facets')
  @ApiOperation({
    summary: 'Valores distintos da biblioteca local para os filtros de prateleira',
  })
  facetsFor(@Query('media') media?: string) {
    return this.facets.facets(media);
  }

  @Get('metrics')
  @ApiOperation({ summary: 'Contagens reais da biblioteca, sem duplicar o mesmo título' })
  metrics() {
    return this.libraries.libraryMetrics();
  }

  @Get('random')
  @ApiOperation({ summary: 'Sorteia um título reproduzível da biblioteca' })
  random(@Query('type') type?: string, @Query('genreId') genreId?: string, @Query('exclude') exclude?: string) {
    const parsed = Number(genreId);
    const excludeId = exclude?.trim();
    return this.libraries.randomPick(
      type,
      Number.isInteger(parsed) ? parsed : undefined,
      excludeId && excludeId.length <= 400 ? excludeId : undefined,
    );
  }

  @Get('recent')
  @ApiOperation({ summary: 'Títulos que entraram na biblioteca com data registrada' })
  recent() {
    return this.libraries.recentAdditions();
  }

  @Public()
  @Get('wall')
  @Header('Cache-Control', 'public, max-age=600')
  @ApiOperation({ summary: 'Pôsteres locais já indexados para o fundo da tela de login' })
  loginWall() {
    return this.libraries.loginWall();
  }

  @Get('calendar')
  @ApiOperation({ summary: 'Lançamentos do mês que já estão na biblioteca' })
  calendar(@Query('month') month?: string) {
    const now = new Date();
    const fallback = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return this.libraries.calendar(month?.trim() || fallback);
  }

  @Get('kids')
  @ApiOperation({ summary: 'Títulos infantis com classificação salva na biblioteca' })
  kids() {
    return this.libraries.kidsItems();
  }

  @Get('tags')
  @ApiOperation({ summary: 'Busca tags reutilizáveis, separadas dos gêneros' })
  searchTags(@Query('q') query?: string) {
    return this.tags.search(query ?? '');
  }

  @Post('tags')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Cria ou reutiliza uma tag pelo nome normalizado' })
  createTag(@Body() body: TagNameDto) {
    return this.tags.create(body.name);
  }

  @Get('items/:itemId')
  @ApiOperation({ summary: 'Dados editáveis de um arquivo da biblioteca' })
  editor(@Param('itemId') itemId: string) {
    return this.libraries.editorState(itemId);
  }

  @Post('items/:itemId/metadata')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Identifica ou corrige metadados sem mover o arquivo' })
  updateItem(@Param('itemId') itemId: string, @Body() body: ItemMetadataDto) {
    return this.libraries.updateItemMetadata(itemId, body);
  }

  @Get('items/:itemId/images')
  @ApiOperation({ summary: 'Imagens disponíveis no TMDB para um tipo' })
  itemImages(
    @Param('itemId') itemId: string,
    @Query('kind') kind?: string,
    @Query('scope') scope?: string,
  ) {
    return this.libraries.listItemImages(itemId, this.imageKind(kind), scope);
  }

  @Post('items/:itemId/images')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Associa uma imagem do TMDB a um único tipo' })
  assignImage(@Param('itemId') itemId: string, @Body() body: ImageAssignDto) {
    return this.libraries.assignItemImage(itemId, body.kind, body.filePath, body.scope);
  }

  @Post('items/:itemId/images/upload')
  @UseGuards(AdminGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } }))
  @ApiOperation({ summary: 'Envia uma imagem local para um único tipo' })
  uploadImage(
    @Param('itemId') itemId: string,
    @UploadedFile(
      new ParseFilePipe({
        fileIsRequired: true,
        validators: [new MaxFileSizeValidator({ maxSize: 8 * 1024 * 1024 })],
      }),
    )
    file: { buffer: Buffer },
    @Query('kind') kind?: string,
    @Query('scope') scope?: string,
  ) {
    return this.libraries.uploadItemImage(itemId, this.imageKind(kind), file.buffer, scope);
  }

  @Get('items/:itemId/removal')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Mostra o que será apagado de um filme, sem excluir' })
  removalPlan(@Param('itemId') itemId: string) {
    return this.removals.plan(itemId);
  }

  @Post('items/:itemId/removal')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Apaga a pasta ou os arquivos exclusivos de um filme' })
  removeMovie(@Param('itemId') itemId: string) {
    return this.removals.remove(itemId);
  }

  @Get('slug/:slug')
  @ApiOperation({ summary: 'Localiza uma biblioteca pelo endereço da página própria' })
  bySlug(@Param('slug') slug: string) {
    return this.libraries.getBySlug(slug);
  }

  @Get('roots')
  @ApiOperation({ summary: 'Pastas autorizadas no servidor para bibliotecas' })
  roots() {
    return this.libraries.listRoots();
  }

  @Post('roots')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Autoriza uma pasta existente no servidor' })
  addRoot(@Body() body: AuthorizeRootDto) {
    return this.libraries.addRoot(body.path);
  }

  @Delete('roots')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Remove uma pasta autorizada salva (não altera o .env)' })
  removeRoot(@Query() query: AuthorizeRootDto) {
    return this.libraries.removeRoot(query.path);
  }

  @Get('folders')
  @ApiOperation({ summary: 'Lista subpastas autorizadas no servidor' })
  folders(@Query() query: FolderQueryDto) {
    return this.libraries.listFolders(query.path);
  }

  @Get('technical')
  @ApiOperation({ summary: 'Lê ou inicia a análise técnica do arquivo local' })
  technical(@Query('item') item?: string) {
    return this.mediaInfo.getForItem(this.itemId(item));
  }

  @Post('technical/refresh')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Analisa novamente o arquivo local e substitui o cache' })
  refreshTechnical(@Query('item') item?: string) {
    return this.mediaInfo.refreshItem(this.itemId(item));
  }

  @Get('metadata/diagnostics')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary: 'Diagnóstico de metadados incompletos ou identificação suspeita na biblioteca',
  })
  metadataDiagnostics() {
    return this.libraries.metadataDiagnostics();
  }

  @Post('metadata/refresh')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary:
      'Atualiza fichas TMDB das séries (force=1 recarrega mesmo com cache fresco)',
  })
  async refreshMetadata(@Query('force') force?: string) {
    await this.libraries.refreshSeriesCatalog({
      force: force === '1' || force === 'true',
    });
    return { ok: true, force: force === '1' || force === 'true' };
  }

  @Post('playback-sessions/:id/stop')
  @ApiOperation({ summary: 'Encerra uma conversão em andamento' })
  async stopPlayback(@Param('id') id: string) {
    const accountId = currentAccountId();
    if (!accountId) {
      throw new ForbiddenException({
        status: 'error',
        message: 'É preciso estar autenticado.',
      });
    }
    await this.auth.requireAdmin(accountId);
    const stopped = await this.libraries.stopPlaybackSession(id);
    if (!stopped) {
      throw new NotFoundException({
        status: 'error',
        message: 'Essa reprodução já não está ativa.',
      });
    }
    return { ok: true };
  }

  @Sse('events')
  @ApiOperation({ summary: 'Informa quando a biblioteca local muda, sem exigir uma nova varredura manual' })
  events(): Observable<MessageEvent> {
    return this.activity.stream();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalha uma biblioteca e os arquivos identificados' })
  get(@Param('id') id: string) {
    return this.libraries.getPublic(id);
  }

  @Post()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Cadastra uma biblioteca local e inicia a varredura' })
  create(@Body() body: CreateLibraryDto) {
    return this.libraries.create(body);
  }

  @Patch(':id')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Atualiza nome ou pasta de uma biblioteca' })
  update(@Param('id') id: string, @Body() body: UpdateLibraryDto) {
    return this.libraries.update(id, body);
  }

  @Delete(':id')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Remove o cadastro da biblioteca, sem apagar arquivos' })
  async remove(@Param('id') id: string) {
    await this.libraries.remove(id);
    return { ok: true };
  }

  @Post(':id/scan')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Inicia uma nova varredura da pasta' })
  scan(@Param('id') id: string, @Query('scope') scope?: string) {
    return this.libraries.requestScan(id, scope === 'new' ? 'new' : 'full');
  }

  private imageKind(kind?: string): ImageKind {
    const allowed: ImageKind[] = [
      'poster',
      'backdrop',
      'logo',
      'banner',
      'landscape',
      'still',
      'seasonPoster',
    ];
    if (!kind || !allowed.includes(kind as ImageKind)) {
      throw new BadRequestException({ status: 'error', message: 'Informe o tipo de imagem.' });
    }
    return kind as ImageKind;
  }

  private itemId(item?: string) {
    const value = item?.trim();
    if (!value) {
      throw new BadRequestException({
        status: 'error',
        message: 'Informe o arquivo que deve ser analisado.',
      });
    }
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
}
