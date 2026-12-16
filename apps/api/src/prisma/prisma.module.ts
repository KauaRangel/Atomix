import { Global, Module } from '@nestjs/common';
import { PlaybackAvailabilityHub } from '../common/playback-availability-hub.js';
import { PrismaService } from './prisma.service.js';

@Global()
@Module({
  providers: [PrismaService, PlaybackAvailabilityHub],
  exports: [PrismaService, PlaybackAvailabilityHub],
})
export class PrismaModule {}
