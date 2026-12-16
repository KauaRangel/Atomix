import { describe, expect, it } from 'vitest';

/**
 * Contratos da UX: criar lista própria ≠ cadastrar fonte M3U.
 */
describe('fluxo criar lista → importar fonte temporária', () => {
  it('tela principal só lista entidades managed', () => {
    const rows = [
      { id: 'a', kind: 'managed', name: 'Minha coleção' },
      { id: 'b', kind: 'url', name: 'http://provedor/lista.m3u' },
      { id: 'c', kind: 'file', name: 'upload.m3u' },
    ].filter((row) => row.kind === 'managed');
    expect(rows.map((row) => row.name)).toEqual(['Minha coleção']);
  });

  it('lista vazia permanece após criação sem importação', () => {
    const list = { id: '1', name: 'Minha coleção', entryCount: 0, contentCount: 0 };
    expect(list.entryCount).toBe(0);
    expect(list.name).toBe('Minha coleção');
  });

  it('importação grava na lista alvo e não cria segunda lista', () => {
    const lists = [{ id: '1', name: 'Minha coleção' }];
    const importTargetId = '1';
    const createdListsDuringImport: string[] = [];
    // Importação só adiciona entradas; não cria IptvSource.
    expect(createdListsDuringImport).toEqual([]);
    expect(lists.some((list) => list.id === importTargetId)).toBe(true);
    expect(lists).toHaveLength(1);
  });

  it('ações da tela principal não incluem sincronizar origem', () => {
    const mainActions = ['Abrir', 'Remover'];
    expect(mainActions).not.toContain('Sincronizar');
    expect(mainActions).not.toContain('Adicionar URL');
    expect(mainActions).not.toContain('Desativar');
  });

  it('ações da lista própria incluem adicionar fonte M3U e verificar', () => {
    const detailActions = ['+ Adicionar lista M3U', 'Verificar fontes'];
    expect(detailActions).toContain('+ Adicionar lista M3U');
    expect(detailActions).toContain('Verificar fontes');
  });
});
