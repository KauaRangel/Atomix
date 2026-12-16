import { parseMediaFromPath, isVideoFile } from './filename-parse.js';

describe('filename-parse', () => {
  it('reconhece extensões de vídeo e ignora outros arquivos', () => {
    expect(isVideoFile('filme.mkv')).toBe(true);
    expect(isVideoFile('capa.jpg')).toBe(false);
  });

  it('identifica filme pelo nome e ano', () => {
    expect(parseMediaFromPath('The Matrix (1999).mkv')).toMatchObject({
      kind: 'movie',
      title: 'The Matrix',
      year: 1999,
    });
  });

  it('identifica episódio SxxExx', () => {
    expect(parseMediaFromPath('Serie.Name.S02E04.1080p.mkv')).toMatchObject({
      kind: 'episode',
      title: 'Serie Name',
      season: 2,
      episode: 4,
    });
  });

  it('usa pasta Season para organizar série', () => {
    expect(
      parseMediaFromPath('Dark/Season 01/Dark.S01E01.mkv'),
    ).toMatchObject({
      kind: 'episode',
      title: 'Dark',
      season: 1,
      episode: 1,
    });
  });

  it('ignora samples', () => {
    expect(parseMediaFromPath('Movie.sample.mkv')).toBeNull();
  });

  it('limpa resolução, codec e idioma sem apagar o título', () => {
    expect(
      parseMediaFromPath(
        'Dungeons.and.Dragons.Honor.Among.Thieves.2023.1080p.AMZN.WEB-DL.DDP5.1.H.264.DUAL-alfaHD.mkv',
      ),
    ).toMatchObject({
      kind: 'movie',
      title: 'Dungeons and Dragons Honor Among Thieves',
      year: 2023,
    });
  });

  it('mantém o ano que faz parte do título e usa o ano de lançamento do final', () => {
    expect(parseMediaFromPath('2001.A.Space.Odyssey.1968.1080p.BluRay.mkv')).toMatchObject({
      title: '2001 A Space Odyssey',
      year: 1968,
    });
  });

  it('separa o título de tags brasileiras de release', () => {
    expect(
      parseMediaFromPath('Harry Potter e a Ordem da Fênix (2007) Dublado 5.1 080p.mp4'),
    ).toMatchObject({
      title: 'Harry Potter e a Ordem da Fênix',
      year: 2007,
    });
    expect(
      parseMediaFromPath(
        'Harry Potter e o Enigma do Príncipe (2009) Dublado 5.1 CH 1080p (By-LuanHarper).mp4',
      ),
    ).toMatchObject({
      title: 'Harry Potter e o Enigma do Príncipe',
      year: 2009,
    });
    expect(parseMediaFromPath('Interestelar.2014.1080p.BluRay.x264.mkv')).toMatchObject({
      title: 'Interestelar',
      year: 2014,
    });
    expect(parseMediaFromPath('Heranca.de.Narcisa.2026.1080p.WEB-DL.x264.NACiONAL.5.1.mkv')).toMatchObject({
      title: 'Heranca de Narcisa',
      year: 2026,
    });
  });

  it('prefere o nome do arquivo e ainda lê o ano da pasta', () => {
    expect(parseMediaFromPath('The Matrix (1999)/The.Matrix.mkv')).toMatchObject({
      title: 'The Matrix',
      year: 1999,
    });
  });
});
