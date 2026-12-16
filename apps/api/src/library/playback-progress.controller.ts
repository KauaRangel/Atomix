import { Body, Controller, Get, Param, Post, Put, UnauthorizedException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsNumber, IsString, Min } from 'class-validator';
import { parseAddonPlayItem, parseAddonPlayItemId } from '../addons/addon-ids.js';
import { AddonStreamService } from '../addons/addon-stream.service.js';
import { currentProfileId } from '../auth/request-context.js';
import { LibraryService } from './library.service.js';
import {
  contentProgressKey,
  continueResumeKey,
  parseContentProgressKey,
} from './playback-progress.js';
import { PlaybackProgressService } from './playback-progress.service.js';

class HideProgressDto {
  @IsString()
  itemId!: string;
}

class SaveProgressDto {
  @IsString()
  itemId!: string;

  @IsNumber()
  @Min(0)
  positionSeconds!: number;

  @IsNumber()
  @Min(0)
  durationSeconds!: number;
}

@ApiTags('playback')
@Controller('playback/progress')
export class PlaybackProgressController {
  constructor(
    private readonly progress: PlaybackProgressService,
    private readonly libraries: LibraryService,
    private readonly addonStreams: AddonStreamService,
  ) {}

  @Get(':itemId')
  @ApiOperation({ summary: 'Ponto salvo de um arquivo, quando a reprodução ainda está em aberto' })
  async lookup(@Param('itemId') itemId: string) {
    const profileId = currentProfileId();
    if (!profileId) {
      return { positionSeconds: 0, completed: false };
    }
    const decoded = decodeURIComponent(itemId);
    for (const key of await this.progressKeys(decoded)) {
      const found = await this.progress.lookup(profileId, key);
      if (found.positionSeconds > 1 || found.completed) {
        return found;
      }
    }
    return { positionSeconds: 0, completed: false };
  }

  @Put()
  @ApiOperation({ summary: 'Salva o ponto de reprodução de um arquivo da biblioteca' })
  async save(@Body() body: SaveProgressDto) {
    const profileId = currentProfileId();
    if (!profileId) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'Entre na sua conta para salvar o progresso.',
      });
    }
    // Addon: grava na chave estável do título/episódio (sobrevive a novo UUID de stream).
    const key = (await this.stableProgressKey(body.itemId)) ?? body.itemId;
    return this.progress.save(
      profileId,
      key,
      body.positionSeconds,
      body.durationSeconds,
    );
  }

  @Post('hide')
  @ApiOperation({
    summary:
      'Remove de Continuar assistindo e zera a retomada (próximo play começa do início)',
  })
  async hide(@Body() body: HideProgressDto) {
    const profileId = currentProfileId();
    if (!profileId) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'Entre na sua conta para alterar o progresso.',
      });
    }
    return this.progress.hide(profileId, await this.relatedProgressIds(body.itemId));
  }

  @Post('complete')
  @ApiOperation({
    summary:
      'Marca como assistido, remove de Continuar assistindo e zera a retomada',
  })
  async complete(@Body() body: HideProgressDto) {
    const profileId = currentProfileId();
    if (!profileId) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'Entre na sua conta para alterar o progresso.',
      });
    }
    return this.progress.complete(profileId, await this.relatedProgressIds(body.itemId));
  }

  private async progressKeys(itemId: string) {
    const keys = [itemId];
    const stable = await this.stableProgressKey(itemId);
    if (stable && !keys.includes(stable)) {
      keys.unshift(stable);
    }
    return keys;
  }

  private async stableProgressKey(itemId: string) {
    if (parseContentProgressKey(itemId)) {
      return itemId;
    }
    const parsed = parseAddonPlayItem(itemId);
    if (parsed && parsed.tmdbId > 0) {
      return contentProgressKey({
        type: parsed.type,
        tmdbId: parsed.tmdbId,
        season: parsed.season,
        episode: parsed.episode,
      });
    }
    const addonId = parseAddonPlayItemId(itemId);
    if (!addonId) {
      return null;
    }
    const cached = this.addonStreams.getCached(addonId);
    if (!cached || cached.tmdbId <= 0) {
      return null;
    }
    return contentProgressKey({
      type: cached.type,
      tmdbId: cached.tmdbId,
      season: cached.season,
      episode: cached.episode,
    });
  }

  private async relatedProgressIds(itemId: string) {
    const ids = new Set<string>([itemId]);
    const stable = await this.stableProgressKey(itemId);
    if (stable) {
      ids.add(stable);
    }
    const content = parseContentProgressKey(itemId) ?? parseContentProgressKey(stable);
    if (content) {
      ids.add(
        contentProgressKey({
          type: content.type,
          tmdbId: content.tmdbId,
          season: content.season,
          episode: content.episode,
        })!,
      );
    }
    const found = await this.libraries.findItem(itemId);
    if (found) {
      const key = continueResumeKey(found.item);
      for (const file of found.library.items) {
        if (continueResumeKey(file) === key) {
          ids.add(file.id);
        }
      }
      if (found.item.season == null && found.item.tmdbId != null && found.item.tmdbId > 0) {
        for (const file of found.library.items) {
          if (file.season == null && file.tmdbId === found.item.tmdbId) {
            ids.add(file.id);
          }
        }
        const movieKey = contentProgressKey({
          type: 'movie',
          tmdbId: found.item.tmdbId,
        });
        if (movieKey) {
          ids.add(movieKey);
        }
      }
      if (
        found.item.season != null &&
        found.item.episode != null &&
        found.item.tmdbId != null &&
        found.item.tmdbId > 0
      ) {
        const episodeKey = contentProgressKey({
          type: 'series',
          tmdbId: found.item.tmdbId,
          season: found.item.season,
          episode: found.item.episode,
        });
        if (episodeKey) {
          ids.add(episodeKey);
        }
      }
    }
    return [...ids];
  }
}
