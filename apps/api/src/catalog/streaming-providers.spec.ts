import { describe, expect, it } from 'vitest';
import { streamingProviders } from './streaming-providers.js';

describe('plataformas de streaming locais', () => {
  it('reúne assinatura, gratuito e anúncios da região e ignora aluguel', () => {
    const providers = streamingProviders({
      BR: {
        flatrate: [{ provider_id: 8, provider_name: 'Netflix', logo_path: '/netflix.png' }],
        free: [{ provider_id: 283, provider_name: 'Globoplay', logo_path: null }],
        ads: [{ provider_id: 8, provider_name: 'Netflix', logo_path: '/netflix.png' }],
        rent: [{ provider_id: 2, provider_name: 'Apple TV' }],
      },
      US: { flatrate: [{ provider_id: 9, provider_name: 'Amazon' }] },
    } as never);

    expect(providers).toEqual([
      { id: 8, name: 'Netflix', logoPath: '/netflix.png' },
      { id: 283, name: 'Globoplay', logoPath: null },
    ]);
  });

  it('não inventa plataforma quando a região não tem disponibilidade', () => {
    expect(streamingProviders({ US: { flatrate: [{ provider_id: 8, provider_name: 'Netflix' }] } })).toEqual([]);
  });
});
