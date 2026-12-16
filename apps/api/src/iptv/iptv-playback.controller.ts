import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { IptvPlaybackService } from './iptv-playback.service.js';

@ApiTags('playback')
@Controller('playback/iptv')
export class IptvPlaybackController {
  constructor(private readonly playback: IptvPlaybackService) {}

  @Get(':entryId')
  @ApiOperation({ summary: 'Proxy autenticado do stream IPTV (com suporte a Range)' })
  proxy(
    @Param('entryId') entryId: string,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return this.playback.proxyStream(entryId, request, response);
  }
}
