/**
 * What a submission is counted against, from the address Cloudflare gives. An IPv4 address is one
 * source. With IPv6 a subscriber has a whole /64 to change address within, so that counts as one
 * source; many have a /56, 256 of those, which gets a wider share of its own. Nothing of this is
 * kept: the limiter takes a salted digest of it.
 */

export interface Source {
  key: string;
  /** How many times the limit of one source it may use. */
  share: number;
}

/** All that cannot be told apart go together: little for them all, never without limit. */
const UNKNOWN: Source[] = [{ key: 'unknown', share: 1 }];

function ipv4(text: string): number[] | null {
  const parts = text.split('.');
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
    ? parts.map(Number)
    : null;
}

/** The eight groups of an IPv6 address, however it is written; null when it is not one. */
function ipv6(text: string): number[] | null {
  let address = text;
  // The last four bytes may be written as an IPv4 address.
  const dot = address.indexOf('.');
  if (dot !== -1) {
    const start = address.lastIndexOf(':', dot) + 1;
    const bytes = ipv4(address.slice(start));
    if (!bytes) {
      return null;
    }
    const [a, b, c, d] = bytes as [number, number, number, number];
    const words = [a * 256 + b, c * 256 + d].map((word) => word.toString(16));
    address = address.slice(0, start) + words.join(':');
  }
  const halves = address.split('::');
  if (halves.length > 2) {
    return null;
  }
  const [head = [], tail] = halves.map((half) => (half === '' ? [] : half.split(':')));
  const written = [...head, ...(tail ?? [])];
  // "::" stands for one group of zeros or more; without it all eight are written.
  const left = 8 - written.length;
  if (!written.every((group) => /^[0-9a-f]{1,4}$/i.test(group))) {
    return null;
  }
  if (tail === undefined ? left !== 0 : left < 1) {
    return null;
  }
  return [...head, ...Array<string>(left).fill('0'), ...(tail ?? [])].map((group) =>
    parseInt(group, 16),
  );
}

const oneAddress = (bytes: number[]): Source[] => [{ key: `v4 ${bytes.join('.')}`, share: 1 }];

export function sourcesOf(header: string | null): Source[] {
  const address = (header ?? '').trim();
  const bytes = ipv4(address);
  if (bytes) {
    return oneAddress(bytes);
  }
  // What follows "%" names a network card of this end, not the sender.
  const groups = address.includes(':') ? ipv6(address.replace(/%[^%]*$/, '')) : null;
  if (!groups) {
    return UNKNOWN;
  }
  // An IPv4 address that arrives written as an IPv6 one.
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    return oneAddress(groups.slice(6).flatMap((group) => [group >> 8, group & 0xff]));
  }
  const [a, b, c, d] = groups as [number, number, number, number];
  const prefix = (last: number) => [a, b, c, last].map((group) => group.toString(16)).join(':');
  return [
    { key: `v6/64 ${prefix(d)}`, share: 1 },
    { key: `v6/56 ${prefix(d & 0xff00)}`, share: 2 },
  ];
}
