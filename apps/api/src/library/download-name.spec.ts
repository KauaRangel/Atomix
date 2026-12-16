import { contentDispositionAttachment, downloadFileName } from './download-name.js';

describe('nome do download', () => {
  it('monta o nome do episódio com série, temporada e título', () => {
    expect(
      downloadFileName({
        fileName: 'The.Chosen.S01E01.mkv',
        title: 'The Chosen',
        season: 1,
        episode: 1,
        episodeTitle: 'Eu Te Chamei Pelo Nome',
      }),
    ).toBe('The Chosen - S01E01 - Eu Te Chamei Pelo Nome.mkv');
  });

  it('usa o título do filme e a extensão original', () => {
    expect(
      downloadFileName({
        fileName: 'filme.1080p.mp4',
        title: 'A Hipótese do Amor',
        season: null,
        episode: null,
      }),
    ).toBe('A Hipótese do Amor.mp4');
  });

  it('ignora um título de episódio que tenta informar um caminho', () => {
    const name = downloadFileName({
      fileName: 'episodio.mkv',
      title: 'Série',
      season: 2,
      episode: 3,
      episodeTitle: '../segredo\\arquivo',
    });
    expect(name).toBe('Série - S02E03 - .. segredo arquivo.mkv');
    expect(name).not.toMatch(/[\\/]/);
  });

  it('declara o anexo sem colocar o nome em um cabeçalho quebrado', () => {
    const header = contentDispositionAttachment('A Hipótese do Amor.mkv');
    expect(header.startsWith('attachment;')).toBe(true);
    expect(header).toContain("filename*=UTF-8''");
    expect(header).not.toMatch(/[\r\n]/);
    expect(header).not.toContain('absolutePath');
  });
});
