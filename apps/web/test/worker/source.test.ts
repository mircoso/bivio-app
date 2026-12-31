import { describe, expect, it } from 'vitest';
import { sourcesOf } from '../../worker/source';

const keys = (header: string | null) => sourcesOf(header).map(({ key }) => key);
const UNKNOWN = [{ key: 'unknown', share: 1 }];

describe('where a submission comes from', () => {
  it('is the address itself for IPv4', () => {
    expect(sourcesOf('198.51.100.7')).toEqual([{ key: 'v4 198.51.100.7', share: 1 }]);
    expect(sourcesOf(' 198.51.100.7 ')).toEqual(sourcesOf('198.51.100.7'));
    expect(keys('198.51.100.8')).not.toEqual(keys('198.51.100.7'));
  });

  it('is the /64 of an IPv6 address, however it is written, and more widely its /56', () => {
    const sources = sourcesOf('2001:db8:aa:bb01::1');

    expect(sources.map(({ share }) => share)).toEqual([1, 2]);
    for (const spelled of [
      '2001:db8:aa:bb01:ffff:ffff:ffff:ffff',
      '2001:0DB8:00AA:BB01:0000:0000:0000:0001',
      '2001:db8:aa:bb01:1:2:3:4',
      '2001:db8:aa:bb01::',
      '2001:db8:aa:bb01::1%eth0',
      '2001:db8:aa:bb01::198.51.100.7',
    ]) {
      expect(sourcesOf(spelled), spelled).toEqual(sources);
    }
  });

  it('tells two /64s apart, which have the /56 in common only when they are in one', () => {
    const [narrow, wide] = keys('2001:db8:aa:bb01::1');
    const [neighbour, same] = keys('2001:db8:aa:bbff::1');
    const [, other] = keys('2001:db8:aa:bc01::1');

    expect(neighbour).not.toBe(narrow);
    expect(same).toBe(wide);
    expect(other).not.toBe(wide);
  });

  it('reads the zeros left out wherever they are', () => {
    expect(keys('::1')).toEqual(keys('0:0:0:0:0:0:0:1'));
    expect(keys('2001:db8::')).toEqual(keys('2001:db8:0:0:0:0:0:0'));
    expect(keys('fe80::1%12')).toEqual(keys('fe80:0:0:0::2'));
  });

  it('takes an IPv4 address mapped into IPv6 for the IPv4 address it is', () => {
    for (const spelled of [
      '::ffff:198.51.100.7',
      '::FFFF:c633:6407',
      '0:0:0:0:0:ffff:198.51.100.7',
    ]) {
      expect(sourcesOf(spelled), spelled).toEqual(sourcesOf('198.51.100.7'));
    }
  });

  it.each([
    null,
    '',
    '   ',
    'unknown',
    '1.2.3',
    '256.1.1.1',
    '1.2.3.4.5',
    '198.51.100.7, 10.0.0.1',
    '[2001:db8::1]',
    '1::2::3',
    'g::1',
    '12345::',
    '1:2:3:4:5:6:7',
    '1:2:3:4:5:6:7:8:9',
    '1:2:3:4::5:6:7:8',
    '::ffff:999.1.1.1',
    ':1:2:3:4:5:6:7',
  ])('cannot be told from %j, which goes with all that cannot', (header) => {
    expect(sourcesOf(header)).toEqual(UNKNOWN);
  });
});
