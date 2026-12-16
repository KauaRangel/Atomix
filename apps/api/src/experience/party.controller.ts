import { BadRequestException, Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsNumber, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { RequestUser } from '../auth/request-user.js';
import { AppStateService } from './app-state.service.js';
import { PartyService } from './party.service.js';
import { ProfileService } from './profile.service.js';
import type { PartyStatus } from './party-rules.js';

class CreatePartyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  password!: string;
}

class JoinPartyDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  password?: string;
}

export class PlaybackDto {
  @IsIn(['idle', 'playing', 'paused'])
  status!: PartyStatus;

  @IsNumber()
  position!: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  itemId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsIn(['movie', 'series'])
  type?: 'movie' | 'series';
}

@ApiTags('watch-party')
@Controller('watch-party')
export class PartyController {
  constructor(
    private readonly parties: PartyService,
    private readonly profiles: ProfileService,
    private readonly appState: AppStateService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lista salas privadas com alguém presente' })
  list() {
    return this.parties.listRooms();
  }

  @Post()
  @ApiOperation({ summary: 'Cria uma sala e coloca o perfil atual como host' })
  async create(@CurrentUser() user: RequestUser, @Body() body: CreatePartyDto) {
    const identity = await this.identity(user.profileId);
    return this.parties.create({
      accountId: user.accountId,
      profileId: this.requireProfile(user),
      name: body.name,
      password: body.password,
      hostName: identity.name,
      avatarUrl: identity.avatarUrl,
    });
  }

  @Post(':id/join')
  @ApiOperation({ summary: 'Entra em uma sala privada com a senha' })
  async join(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: JoinPartyDto,
  ) {
    const identity = await this.identity(user.profileId);
    return this.parties.join({
      roomId: id,
      accountId: user.accountId,
      profileId: this.requireProfile(user),
      name: identity.name,
      avatarUrl: identity.avatarUrl,
      password: body.password,
    });
  }

  @Post(':id/leave')
  @ApiOperation({ summary: 'Sai da sala. O host encerra a sala.' })
  leave(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.parties.leave(id, this.requireProfile(user));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Estado atual da sala para quem já entrou' })
  state(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.parties.viewById(id, this.requireProfile(user));
  }

  @Post(':id/playback')
  @ApiOperation({ summary: 'O host atualiza o conteúdo e a reprodução' })
  control(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: PlaybackDto,
  ) {
    return this.parties.control(id, this.requireProfile(user), body);
  }

  private requireProfile(user: RequestUser) {
    if (!user.profileId) {
      throw new BadRequestException({ status: 'error', message: 'Escolha um perfil para entrar na sala.' });
    }
    return user.profileId;
  }

  private async identity(profileId: string | null) {
    const fallback = { name: 'Perfil', avatarUrl: this.profiles.avatarUrlForProfile(profileId) };
    if (!profileId) {
      return fallback;
    }
    try {
      const raw = JSON.parse(
        await readFile(path.join(this.appState.dataDir(), 'accounts.json'), 'utf8'),
      ) as { accounts?: Array<{ profiles?: Array<{ id?: string; name?: string }> }> };
      for (const account of raw.accounts ?? []) {
        const profile = account.profiles?.find((item) => item.id === profileId);
        if (profile?.name) {
          return { name: profile.name, avatarUrl: this.profiles.avatarUrlForProfile(profileId) };
        }
      }
    } catch {
      return fallback;
    }
    return fallback;
  }
}
