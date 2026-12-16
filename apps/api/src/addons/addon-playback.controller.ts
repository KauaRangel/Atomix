import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AddonPlaybackService } from './addon-playback.service.js';

@ApiTags('playback')
@Controller('playback/addon')
export class AddonPlaybackController {
  constructor(private readonly playback: AddonPlaybackService) {}

  @Get(':cacheId')
  @ApiOperation({ summary: 'Proxy autenticado do stream de addon (com suporte a Range)' })
  proxy(
    @Param('cacheId') cacheId: string,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return this.playback.proxyStream(cacheId, request, response);
  }
}
