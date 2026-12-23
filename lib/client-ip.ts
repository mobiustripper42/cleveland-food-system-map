/**
 * The visitor's address, for rate limits. Pure; server only (node:net).
 */
import { BlockList, isIP } from 'node:net';

/**
 * Addresses a proxy on our side of the internet has, never a visitor. Also
 * BetterAuth's trusted proxies (lib/auth.ts), so both find the same visitor.
 */
export const INTERNAL_RANGES = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '::/127', // :: and ::1
  'fc00::/7',
  'fe80::/10',
];

const internal = new BlockList();
for (const range of INTERNAL_RANGES) {
  const [net, bits] = range.split('/');
  internal.addSubnet(net, Number(bits), net.includes(':') ? 'ipv6' : 'ipv4');
}

/** `1.2.3.4:80` and `[2001:db8::1]:80` without the port; IPv4 in IPv6 as IPv4. */
function bare(entry: string): string {
  const s = entry
    .trim()
    .replace(/^\[(.*)\](?::\d+)?$/, '$1')
    .replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1');
  return s.replace(/^::ffff:(?=\d+\.)/i, '');
}

/** The first four groups: one household or server holds a whole /64. */
function prefix64(ip: string): string {
  const [head, tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  // An embedded IPv4 tail fills two groups.
  const used =
    left.length + right.length + (right.at(-1)?.includes('.') ? 1 : 0);
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array<string>(8 - used).fill('0'), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(':')}::/64`;
}

/**
 * The rightmost public address in X-Forwarded-For. Proxies append the address
 * they saw, so anything further left may be the sender's own invention. IPv6
 * comes back as its /64. Null when there is no public address.
 */
export function clientIp(forwardedFor: string | null): string | null {
  for (const entry of (forwardedFor ?? '').split(',').reverse()) {
    const ip = bare(entry);
    const family = isIP(ip);
    if (!family) continue;
    if (internal.check(ip, family === 4 ? 'ipv4' : 'ipv6')) continue;
    return family === 4 ? ip : prefix64(ip);
  }
  return null;
}
