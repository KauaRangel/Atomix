import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { validate } from 'class-validator';
import { afterEach, describe, expect, it } from 'vitest';
import { AppStateService } from './app-state.service.js';
import { PlaybackDto } from './party.controller.js';
import { PartyService } from './party.service.js';

const dirs: string[] = [];

function service() {
  return (async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'atomix-party-'));
    dirs.push(dir);
    return new PartyService({
      dataDir: () => dir,
      getState: async () => ({ features: { watchParty: true } }),
    } as unknown as AppStateService);
  })();
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('PartyService', () => {
  it('exige senha, lista a sala privada e rejeita senha errada', async () => {
    const parties = await service();
    await expect(
      parties.create({
        accountId: 'a',
        profileId: 'host',
        name: 'Sem senha',
        hostName: 'Host',
        avatarUrl: null,
      }),
    ).rejects.toMatchObject({ message: 'Defina uma senha para a sala.' });
    const room = await parties.create({
      accountId: 'a',
      profileId: 'host',
      name: 'Sala fechada',
      password: 'segredo123',
      hostName: 'Host',
      avatarUrl: null,
    });
    const listed = await parties.listRooms();
    expect(listed.map((item) => item.name)).toEqual(['Sala fechada']);
    expect(JSON.stringify(listed)).not.toContain('segredo123');
    expect(JSON.stringify(listed)).not.toContain('scrypt:');
    const stored = await readFile(path.join(parties['appState'].dataDir(), 'watch-parties.json'), 'utf8');
    expect(stored).toContain('scrypt:');
    expect(stored).not.toContain('segredo123');
    await expect(
      parties.join({
        roomId: room.id,
        accountId: 'b',
        profileId: 'guest',
        name: 'Convidado',
        avatarUrl: null,
      }),
    ).rejects.toMatchObject({ message: 'Informe a senha da sala.' });
    await expect(
      parties.join({
        roomId: room.id,
        accountId: 'b',
        profileId: 'guest',
        name: 'Convidado',
        avatarUrl: null,
        password: 'errada',
      }),
    ).rejects.toMatchObject({ message: 'Senha da sala incorreta.' });
    const joined = await parties.join({
      roomId: room.id,
      accountId: 'b',
      profileId: 'guest',
      name: 'Convidado',
      avatarUrl: null,
      password: 'segredo123',
    });
    expect(joined.youAreHost).toBe(false);
    expect(joined.memberCount).toBe(2);
    expect(room.youAreHost).toBe(true);
  });

  it('impede o convidado de controlar a reprodução e mantém a sala se ele sair', async () => {
    const parties = await service();
    const room = await parties.create({
      accountId: 'a',
      profileId: 'host',
      name: 'Sessão',
      password: 'sala-123',
      hostName: 'Host',
      avatarUrl: null,
    });
    await parties.join({
      roomId: room.id,
      accountId: 'b',
      profileId: 'guest',
      name: 'Convidado',
      avatarUrl: null,
      password: 'sala-123',
    });
    await expect(
      parties.control(room.id, 'guest', {
        status: 'playing',
        position: 12,
        itemId: 'filme-1',
        title: 'Filme',
        type: 'movie',
      }),
    ).rejects.toMatchObject({ message: 'Só quem criou a sala controla a reprodução.' });
    const playing = await parties.control(room.id, 'host', {
      status: 'playing',
      position: 12,
      itemId: 'filme-1',
      title: 'Filme',
      type: 'movie',
    });
    expect(playing.content?.itemId).toBe('filme-1');
    expect(playing.playback.status).toBe('playing');
    const kept = await parties.control(room.id, 'host', {
      status: 'playing',
      position: 20,
      itemId: 'filme-1',
    });
    expect(kept.content?.title).toBe('Filme');
    expect(kept.content?.type).toBe('movie');
    const left = await parties.leave(room.id, 'guest');
    expect(left.closed).toBe(false);
    expect((await parties.viewById(room.id, 'host')).memberCount).toBe(1);
    const closed = await parties.leave(room.id, 'host');
    expect(closed.closed).toBe(true);
    await expect(parties.join({
      roomId: room.id,
      accountId: 'b',
      profileId: 'guest',
      name: 'Convidado',
      avatarUrl: null,
    })).rejects.toMatchObject({ message: 'Esta sala não está mais disponível.' });
    const raw = await readFile(path.join(parties['appState'].dataDir(), 'watch-parties.json'), 'utf8');
    expect(raw).not.toContain('segredo');
  });

  it('mantém as salas disponíveis mesmo com a configuração antiga desligada', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'atomix-party-'));
    dirs.push(dir);
    const parties = new PartyService({
      dataDir: () => dir,
      getState: async () => ({ features: { watchParty: false } }),
    } as unknown as AppStateService);
    const room = await parties.create({
      accountId: 'a',
      profileId: 'host',
      name: 'Sala',
      password: 'sala-123',
      hostName: 'Host',
      avatarUrl: null,
    });
    expect(room.id).toBeTruthy();
    expect(await parties.listRooms()).toHaveLength(1);
  });

  it('grava um identificador longo e não vaza o conteúdo para outra sala', async () => {
    const parties = await service();
    const itemId = `biblioteca:${'pasta/'.repeat(30)}filme.mkv`;
    expect(itemId.length).toBeGreaterThan(80);
    const first = await parties.create({
      accountId: 'a',
      profileId: 'host-a',
      name: 'Sala A',
      password: 'sala-a',
      hostName: 'Host A',
      avatarUrl: null,
    });
    const second = await parties.create({
      accountId: 'b',
      profileId: 'host-b',
      name: 'Sala B',
      password: 'sala-b',
      hostName: 'Host B',
      avatarUrl: null,
    });
    const playing = await parties.control(first.id, 'host-a', {
      status: 'playing',
      position: 90,
      itemId,
      title: 'Filme',
      type: 'movie',
    });
    expect(playing.content?.itemId).toBe(itemId);
    expect(playing.playback.status).toBe('playing');
    expect(playing.playback.position).toBeGreaterThanOrEqual(90);
    expect(playing.playback.position).toBeLessThan(91);
    const other = await parties.viewById(second.id, 'host-b');
    expect(other.content).toBeNull();
    expect(other.playback.status).toBe('idle');
    await parties.leave(first.id, 'host-a');
    await parties.leave(second.id, 'host-b');
  });

  it('não reabre uma sala antiga criada sem senha', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'atomix-party-'));
    dirs.push(dir);
    await writeFile(
      path.join(dir, 'watch-parties.json'),
      JSON.stringify({
        parties: [
          {
            id: 'sala-antiga',
            name: 'Aberta',
            hostProfileId: 'host',
            hostAccountId: 'a',
            hostName: 'Host',
            passwordHash: null,
            createdAt: Date.now(),
            closed: false,
            content: null,
            playback: { status: 'idle', position: 0, updatedAt: Date.now(), seq: 0 },
          },
        ],
      }),
    );
    const parties = new PartyService({
      dataDir: () => dir,
      getState: async () => ({ features: { watchParty: true } }),
    } as unknown as AppStateService);
    await parties.listRooms();
    await expect(
      parties.join({
        roomId: 'sala-antiga',
        accountId: 'b',
        profileId: 'guest',
        name: 'Convidado',
        avatarUrl: null,
        password: 'qualquer',
      }),
    ).rejects.toMatchObject({ message: 'Esta sala não está mais disponível.' });
  });
});

describe('PlaybackDto', () => {
  it('aceita o identificador real da biblioteca e recusa um caminho enorme', async () => {
    const accepted = new PlaybackDto();
    accepted.status = 'playing';
    accepted.position = 12.5;
    accepted.itemId = 'a'.repeat(224);
    accepted.title = 'Filme';
    accepted.type = 'movie';
    expect(await validate(accepted)).toEqual([]);

    const rejected = new PlaybackDto();
    rejected.status = 'playing';
    rejected.position = 0;
    rejected.itemId = 'a'.repeat(2001);
    expect(await validate(rejected).then((errors) => errors.length)).toBeGreaterThan(0);
  });
});
