import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientIp } from './client-ip.ts';

test('takes the rightmost public address, not a forged one', () => {
  assert.equal(clientIp('203.0.113.7'), '203.0.113.7');
  assert.equal(clientIp('1.1.1.1, 203.0.113.7'), '203.0.113.7');
  assert.equal(
    clientIp('1.1.1.1, 203.0.113.7, 10.0.0.2, 127.0.0.1'),
    '203.0.113.7',
  );
});

test('no public address', () => {
  assert.equal(clientIp(null), null);
  assert.equal(clientIp(''), null);
  assert.equal(clientIp('unknown, nonsense'), null);
  assert.equal(clientIp('::1, fd00::1, fe80::1, 192.168.1.4'), null);
  assert.equal(clientIp('::ffff:127.0.0.1'), null);
});

test('strips ports and unwraps IPv4 in IPv6', () => {
  assert.equal(clientIp('203.0.113.7:4411'), '203.0.113.7');
  assert.equal(clientIp('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(clientIp('[2001:db8:1:2::9]:443'), '2001:db8:1:2::/64');
});

test('IPv6 is its /64, however it is written', () => {
  const want = '2001:db8:0:2::/64';
  assert.equal(clientIp('2001:db8:0:2::1'), want);
  assert.equal(clientIp('2001:0DB8:0000:0002:aaaa:bbbb:cccc:dddd'), want);
  assert.equal(clientIp('2001:db8::2:0:0:0:1'), want);
  assert.equal(clientIp('2001:db8::1'), '2001:db8:0:0::/64');
});
