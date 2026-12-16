import { libraryFileCandidates, mediaPathCandidates } from './path-aliases.js';

describe('mediaPathCandidates', () => {
  it('converte caminho do Windows para o volume do contêiner', () => {
    expect(
      mediaPathCandidates('C:\\Users\\kauar\\Downloads\\Atomix\\filme.mp4', {
        host: 'C:/Users/kauar/Downloads/Atomix',
        containerRoot: '/media/library-1',
      }),
    ).toContain('/media/library-1/filme.mp4');
  });

  it('encontra o pôster ao lado do vídeo quando a pasta do Windows vira o volume', () => {
    expect(
      libraryFileCandidates(
        'C:\\Users\\kauar\\Downloads\\Atomix',
        'Duna (2021)\\poster.jpg',
        'C:\\Users\\kauar\\Downloads\\Atomix\\Duna (2021)\\poster.jpg',
        {
          host: 'C:/Users/kauar/Downloads/Atomix',
          containerRoot: '/media/library-1',
        },
      ),
    ).toContain('/media/library-1/Duna (2021)/poster.jpg');
  });
});
