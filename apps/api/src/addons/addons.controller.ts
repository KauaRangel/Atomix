import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '../auth/admin.guard.js';
import { AddonStoreService } from './addon-store.service.js';
import { AddonCatalogService } from './addon-catalog.service.js';

@ApiTags('addons')
@Controller('addons')
export class AddonsController {
  constructor(
    private readonly store: AddonStoreService,
    private readonly catalogs: AddonCatalogService,
  ) {}

  @Get()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Lista addons Stremio instalados' })
  list() {
    return this.store.list();
  }

  @Get('discover')
  @ApiOperation({ summary: 'Catálogos dos addons ativos (somente leitura, sem gravar na biblioteca)' })
  discover() {
    return this.catalogs.discoverEnabled();
  }

  @Get('search')
  @ApiOperation({
    summary:
      'Pesquisa títulos nos catálogos dos addons ativos (sem gravar na biblioteca)',
  })
  search(@Query('q') query?: string) {
    return this.catalogs.search(query ?? '');
  }

  @Post('preview')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Valida a URL e lê o manifesto sem instalar' })
  preview(@Body() body: { url?: string }) {
    return this.store.preview(body.url ?? '');
  }

  @Post()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Instala um addon a partir da URL do manifesto' })
  install(@Body() body: { url?: string }) {
    return this.store.install(body.url ?? '');
  }

  @Get(':id')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Detalhe de um addon instalado' })
  get(@Param('id') id: string) {
    return this.store.get(id);
  }

  @Post(':id/refresh')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Atualiza o manifesto do addon' })
  refresh(@Param('id') id: string) {
    return this.store.refresh(id);
  }

  @Patch(':id')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Ativa ou desativa um addon' })
  patch(@Param('id') id: string, @Body() body: { enabled?: boolean }) {
    return this.store.setEnabled(id, body.enabled !== false);
  }

  @Delete(':id')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Remove um addon instalado' })
  remove(@Param('id') id: string) {
    return this.store.remove(id);
  }

  @Get(':id/catalogs')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Lista catálogos expostos pelo addon' })
  addonCatalogs(@Param('id') id: string) {
    return this.catalogs.listCatalogs(id);
  }

  @Get(':id/catalog/:type/:catalogId')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Consulta um catálogo do addon (sem gravar na biblioteca)' })
  readCatalog(
    @Param('id') id: string,
    @Param('type') type: string,
    @Param('catalogId') catalogId: string,
  ) {
    return this.catalogs.readCatalog(id, type, catalogId);
  }
}
