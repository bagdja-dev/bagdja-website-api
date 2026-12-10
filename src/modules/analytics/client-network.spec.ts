import { clientIpFrom, maskIp, networkHash, networkKey, normalizeIp } from './client-network';

describe('client-network', () => {
  it('prefers the Bagdja proxy header, then the first X-Forwarded-For entry', () => {
    expect(clientIpFrom({ 'x-bagdja-client-ip': '103.21.4.5', 'x-forwarded-for': '10.0.0.1' }, '172.18.0.2')).toBe('103.21.4.5');
    expect(clientIpFrom({ 'x-forwarded-for': '36.70.1.2, 10.0.0.1' }, '172.18.0.2')).toBe('36.70.1.2');
    expect(clientIpFrom({}, '::ffff:172.18.0.2')).toBe('172.18.0.2');
  });

  it('ignores invalid header values', () => {
    expect(clientIpFrom({ 'x-bagdja-client-ip': 'evil<script>', 'x-forwarded-for': 'nope' }, null)).toBeNull();
    expect(normalizeIp('1.2.3.4:5678')).toBe('1.2.3.4');
    expect(normalizeIp('[2001:db8::1]:443')).toBe('2001:db8::1');
  });

  it('masks IPv4 and IPv6 for display', () => {
    expect(maskIp('103.21.4.5')).toBe('103.21.xxx.xxx');
    expect(maskIp('2001:db8:1:2::abcd')).toBe('2001:db8:…');
  });

  it('groups IPv6 by /64 so rotating suffixes stay on the same network', () => {
    expect(networkKey('2001:db8:1:2::abcd')).toBe(networkKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd'));
    expect(networkKey('2001:db8:1:3::abcd')).not.toBe(networkKey('2001:db8:1:2::abcd'));
  });

  it('hashes per website and is disabled without a secret', () => {
    const secret = 'test-secret-at-least-16-chars';
    expect(networkHash('w1', '103.21.4.5', secret)).toBe(networkHash('w1', '103.21.4.5', secret));
    expect(networkHash('w1', '103.21.4.5', secret)).not.toBe(networkHash('w2', '103.21.4.5', secret));
    expect(networkHash('w1', '103.21.4.5', null)).toBeNull();
    expect(networkHash('w1', null, secret)).toBeNull();
  });
});
