import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './current-user.decorator.js';
import {
  AccountDecisionDto,
  ChangeRoleDto,
  RenameAccountDto,
  ChangePasswordDto,
  LoginDto,
  RegisterDto,
  ProfilePinDto,
  SelectProfileDto,
  UpsertProfileDto,
} from './dto/auth.dto.js';
import { Public } from './public.decorator.js';
import type { RequestUser } from './request-user.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Cria uma conta e o perfil principal' })
  register(@Body() body: RegisterDto) {
    return this.auth.register(body);
  }

  @Public()
  @Post('login')
  @ApiOperation({ summary: 'Entra com e-mail e senha' })
  login(@Body() body: LoginDto) {
    return this.auth.login(body.email, body.password);
  }

  @Post('select-profile')
  @ApiOperation({ summary: 'Escolhe o perfil ativo da sessão' })
  selectProfile(@CurrentUser() user: RequestUser, @Body() body: SelectProfileDto) {
    return this.auth.selectProfile(user.accountId, body.profileId, body.pin);
  }

  @Post('profiles/:id/pin')
  @ApiOperation({ summary: 'Ativa, altera ou desativa o PIN de um perfil' })
  configurePin(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: ProfilePinDto,
  ) {
    return this.auth.configurePin(user.accountId, id, body);
  }

  @Get('users')
  @ApiOperation({ summary: 'Lista as contas autorizadas no servidor' })
  users(@CurrentUser() user: RequestUser) {
    return this.auth.listUsers(user.accountId);
  }

  @Patch('users/:id/role')
  @ApiOperation({ summary: 'Altera o cargo de uma conta do servidor' })
  changeRole(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: ChangeRoleDto,
  ) {
    return this.auth.changeRole(user.accountId, id, body.role);
  }

  @Patch('users/:id')
  @ApiOperation({ summary: 'Altera o nome de exibição de uma conta do servidor' })
  renameUser(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: RenameAccountDto,
  ) {
    return this.auth.renameAccount(user.accountId, id, body.name);
  }

  @Delete('users/:id')
  @ApiOperation({ summary: 'Exclui uma conta do servidor e os perfis vinculados' })
  deleteUser(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.auth.deleteUser(user.accountId, id);
  }

  @Post('users/:id/profiles')
  @ApiOperation({ summary: 'Adiciona um perfil a uma conta do servidor' })
  addUserProfile(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: UpsertProfileDto,
  ) {
    return this.auth.addProfileFor(user.accountId, id, body);
  }

  @Patch('users/:id/profiles/:profileId')
  @ApiOperation({ summary: 'Atualiza um perfil de uma conta do servidor' })
  updateUserProfile(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Param('profileId') profileId: string,
    @Body() body: UpsertProfileDto,
  ) {
    return this.auth.updateProfileFor(user.accountId, id, profileId, body);
  }

  @Delete('users/:id/profiles/:profileId')
  @ApiOperation({ summary: 'Remove um perfil adicional de uma conta do servidor' })
  removeUserProfile(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Param('profileId') profileId: string,
  ) {
    return this.auth.removeProfileFor(user.accountId, id, profileId);
  }

  @Get('requests')
  @ApiOperation({ summary: 'Lista solicitações de conta para o administrador' })
  requests(@CurrentUser() user: RequestUser) {
    return this.auth.listRequests(user.accountId);
  }

  @Post('requests/:id/decision')
  @ApiOperation({ summary: 'Aprova ou recusa uma solicitação de conta' })
  decide(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: AccountDecisionDto,
  ) {
    return this.auth.decideRequest(user.accountId, id, body.decision);
  }

  @Post('password')
  @ApiOperation({ summary: 'Troca a senha da conta depois de confirmar a senha atual' })
  changePassword(@CurrentUser() user: RequestUser, @Body() body: ChangePasswordDto) {
    return this.auth.changePassword(user.accountId, body);
  }

  @Get('me')
  @ApiOperation({ summary: 'Conta e perfis da sessão atual' })
  me(@CurrentUser() user: RequestUser) {
    return this.auth.me(user.accountId, user.profileId);
  }

  @Post('profiles')
  @ApiOperation({ summary: 'Adiciona um perfil à conta (máximo de cinco)' })
  addProfile(@CurrentUser() user: RequestUser, @Body() body: UpsertProfileDto) {
    return this.auth.addProfile(user.accountId, body);
  }

  @Patch('profiles/:id')
  @ApiOperation({ summary: 'Atualiza nome ou avatar de um perfil da conta' })
  updateProfile(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: UpsertProfileDto,
  ) {
    return this.auth.updateProfile(user.accountId, id, body);
  }

  @Delete('profiles/:id')
  @ApiOperation({ summary: 'Remove um perfil adicional da conta' })
  removeProfile(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.auth.removeProfile(user.accountId, id);
  }
}
