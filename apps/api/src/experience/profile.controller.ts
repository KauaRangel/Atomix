import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  MaxFileSizeValidator,
  Param,
  ParseFilePipe,
  Post,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AdminGuard } from '../auth/admin.guard.js';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsString, IsUrl, MaxLength, MinLength } from 'class-validator';
import { ProfileService } from './profile.service.js';

class AvatarUrlDto {
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  url!: string;
}

class AvatarOrderDto {
  @IsArray()
  @IsString({ each: true })
  ids!: string[];
}

class AvatarRenameDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;
}

@ApiTags('profile')
@Controller('profile')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  @ApiOperation({ summary: 'Perfil local da interface, sem autenticação' })
  getProfile() {
    return this.profile.getProfile();
  }

  @Post('avatar/url')
  @HttpCode(200)
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Adiciona uma imagem remota ao catálogo compartilhado de avatares' })
  saveAvatarUrl(@Body() body: AvatarUrlDto) {
    return this.profile.addFromUrl(body.url);
  }

  @Post('avatar')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024 },
    }),
  )
  @ApiOperation({ summary: 'Envia um avatar recortado' })
  saveAvatar(
    @UploadedFile(
      new ParseFilePipe({
        fileIsRequired: true,
        validators: [new MaxFileSizeValidator({ maxSize: 2 * 1024 * 1024 })],
      }),
    )
    file: { buffer: Buffer; mimetype: string },
  ) {
    return this.profile.saveAvatar(file.buffer, file.mimetype);
  }

  @Delete('avatar')
  @ApiOperation({ summary: 'Remove o avatar personalizado' })
  clearAvatar() {
    return this.profile.clearAvatar();
  }

  @Get('avatars')
  @ApiOperation({ summary: 'Catálogo de avatares do perfil ativo' })
  listAvatars() {
    return this.profile.listAvatars();
  }

  @Post('avatars')
  @HttpCode(200)
  @UseGuards(AdminGuard)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FilesInterceptor('files', 12, { limits: { fileSize: 2 * 1024 * 1024 } }))
  @ApiOperation({ summary: 'Envia várias imagens para o catálogo do perfil' })
  uploadAvatars(
    @UploadedFiles()
    files: Array<{ buffer: Buffer; mimetype: string; originalname: string }> = [],
  ) {
    return this.profile.uploadCatalog(files);
  }

  @Post('avatars/order')
  @HttpCode(200)
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Reordena o catálogo compartilhado de avatares' })
  reorderAvatars(@Body() body: AvatarOrderDto) {
    return this.profile.reorderAvatars(body.ids);
  }

  @Post('avatars/:id/url')
  @HttpCode(200)
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Substitui a imagem de um avatar do catálogo por uma URL' })
  replaceAvatarUrl(@Param('id') id: string, @Body() body: AvatarUrlDto) {
    return this.profile.replaceAvatarFromUrl(id, body.url);
  }

  @Post('avatars/:id/name')
  @HttpCode(200)
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Renomeia o arquivo local de um avatar do catálogo' })
  renameAvatar(@Param('id') id: string, @Body() body: AvatarRenameDto) {
    return this.profile.renameAvatar(id, body.name);
  }

  @Post('avatars/:id/select')
  @HttpCode(200)
  @ApiOperation({ summary: 'Usa um avatar já enviado neste perfil' })
  selectAvatar(@Param('id') id: string) {
    return this.profile.selectAvatar(id);
  }

  @Delete('avatars/:id')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Remove um avatar do catálogo compartilhado' })
  removeAvatar(@Param('id') id: string) {
    return this.profile.removeAvatar(id);
  }
}
