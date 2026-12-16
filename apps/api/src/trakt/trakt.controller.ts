import { Body, Controller, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { TraktService } from './trakt.service.js';

class ResolveTraktListDto {
  @IsString()
  url!: string;

  @IsOptional()
  @IsBoolean()
  force?: boolean;
}

@ApiTags('trakt')
@Controller('trakt')
export class TraktController {
  constructor(private readonly trakt: TraktService) {}

  @Post('lists/resolve')
  @ApiOperation({
    summary: 'Valida URL de lista Trakt e retorna metadados + amostra de itens',
  })
  resolve(@Body() body: ResolveTraktListDto) {
    return this.trakt.resolveListUrl(body.url, { force: body.force === true });
  }

  @Post('lists/sync')
  @ApiOperation({ summary: 'Força sincronização de uma lista Trakt (atualiza cache)' })
  sync(@Body() body: ResolveTraktListDto) {
    return this.trakt.resolveListUrl(body.url, { force: true });
  }
}
