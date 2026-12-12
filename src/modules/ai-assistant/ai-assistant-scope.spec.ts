import { childrenOfRoot, isPathInRoot, parseExtraOrigins, widgetOrigins } from './ai-assistant-scope';

describe('isPathInRoot', () => {
  it.each([
    ['/7/', '/7/', true],
    ['/7/12/', '/7/', true],
    ['/7/12/30/', '/7/', true],
    ['/70/', '/7/', false],
    ['/99/7/', '/7/', false],
    ['', '/7/', false],
    [null, '/7/', false],
    ['/7/12/', '', false],
    ['/7/12/', '7/', false],
  ])('%s under %s → %s', (path, root, expected) => {
    expect(isPathInRoot(path as string | null, root)).toBe(expected);
  });
});

describe('widgetOrigins', () => {
  const site = { slug: 'TokoKopi', domain: 'Shop.TokoKopi.com', domain_verified_at: new Date() };

  it('lists the platform subdomain and the verified custom domain', () => {
    expect(widgetOrigins(site, 'sites.bagdja.com')).toEqual(['https://tokokopi.sites.bagdja.com', 'https://shop.tokokopi.com']);
  });

  it('skips an unverified custom domain', () => {
    expect(widgetOrigins({ ...site, domain_verified_at: null }, 'sites.bagdja.com')).toEqual([
      'https://tokokopi.sites.bagdja.com',
    ]);
  });

  it('accepts only well-formed extra origins and removes duplicates', () => {
    expect(
      widgetOrigins(site, 'sites.bagdja.com', ['http://localhost:3000/', '*.evil.com', 'javascript:alert(1)', 'https://tokokopi.sites.bagdja.com']),
    ).toEqual(['https://tokokopi.sites.bagdja.com', 'https://shop.tokokopi.com', 'http://localhost:3000']);
  });

  it('parses the comma separated env value', () => {
    expect(parseExtraOrigins(' http://localhost:3000 , ,http://127.0.0.1:3001')).toEqual([
      'http://localhost:3000',
      'http://127.0.0.1:3001',
    ]);
    expect(parseExtraOrigins(undefined)).toEqual([]);
  });
});

describe('childrenOfRoot', () => {
  it('returns the children of the root node only', () => {
    const tree = [
      { id: 7, parentId: null, name: 'root', path: '/7/', documentCount: 1, children: [{ id: 12, parentId: 7, name: 'a', path: '/7/12/', documentCount: 0, children: [] }] },
    ];
    expect(childrenOfRoot(tree, 7).map((node) => node.id)).toEqual([12]);
    expect(childrenOfRoot(tree, 99)).toEqual([]);
  });
});
