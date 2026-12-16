import { describe, expect, it } from 'vitest';
import {
  avatarNameTaken,
  buildAvatarFileName,
  existingAvatarId,
  referenceFileName,
  sanitizeAvatarStem,
} from './avatar-catalog.js';

describe('existingAvatarId', () => {
  const catalog = [
    { id: 'gif-x', sha256: 'hash-x' },
    { id: 'gif-y', sha256: 'hash-y' },
  ];

  it('reabre o avatar antigo em vez do item mais recente do catálogo', () => {
    expect(existingAvatarId(catalog, 'hash-x')).toBe('gif-x');
    expect(existingAvatarId(catalog, 'hash-x')).not.toBe(catalog.at(-1)?.id);
  });

  it('usa o nome do arquivo da URL quando ele é seguro', () => {
    expect(referenceFileName('jack-skellington.webp', '.webp', 'abcdef1234567890')).toBe('jack-skellington.webp');
    expect(referenceFileName('Pascal.GIF', '.gif', 'abcdef1234567890')).toBe('pascal.gif');
    expect(referenceFileName('stitch profile.webp', '.webp', 'abcdef1234567890')).toBe('stitch-profile.webp');
  });

  it('gera um nome estável quando a URL não tem um arquivo utilizável', () => {
    expect(referenceFileName('avatar.png', '.png', 'abcdef1234567890')).toBe('avatar-abcdef12.png');
    expect(referenceFileName('', '.webp', 'abcdef1234567890')).toBe('avatar-abcdef12.webp');
  });

  it('não escolhe um item quando a imagem ainda não foi guardada', () => {
    expect(existingAvatarId(catalog, 'hash-z')).toBeNull();
  });
});

describe('renomeação segura de avatares', () => {
  it('normaliza rótulos para nomes de arquivo seguros', () => {
    expect(sanitizeAvatarStem('Harry Potter')).toBe('harry-potter');
    expect(sanitizeAvatarStem('Homem-Aranha!!')).toBe('homem-aranha');
    expect(buildAvatarFileName('Harry Potter', '.gif')).toBe('harry-potter.gif');
    expect(buildAvatarFileName('../etc/passwd', '.png')).toBe('etcpasswd.png');
    expect(buildAvatarFileName('...', '.png')).toBeNull();
    expect(sanitizeAvatarStem('a/b\\c')).toBe('abc');
  });

  it('detecta conflito de nome no catálogo', () => {
    const items = [
      { id: 'a', name: 'harry-potter.gif', fileName: 'harry-potter.gif' },
      { id: 'b', name: 'batman.png', fileName: 'uuid-b.png' },
    ];
    expect(avatarNameTaken(items, 'harry-potter.gif')).toBe(true);
    expect(avatarNameTaken(items, 'harry-potter.gif', 'a')).toBe(false);
    expect(avatarNameTaken(items, 'batman.png')).toBe(true);
    expect(avatarNameTaken(items, 'novo.gif')).toBe(false);
  });
});
