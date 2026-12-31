// @vitest-environment node
/** What a name to show may be made of, which are kept aside, and what who moderates is told. */
import { describe, expect, it } from 'vitest';
import { latinName, nameNotes, reservedName } from '../../worker/names';

/** A name that may be shown: in the letters allowed, and not one kept aside. */
const taken = (name: string) => latinName(name) && !reservedName(name);

describe('a name is made of Latin letters, and little else', () => {
  it.each([
    'Ada',
    'Zoë',
    'Łukasz',
    'Nguyễn',
    "D'Angelo",
    'D’Angelo',
    'Jean-Luc',
    'Ada B.',
    'Søren Øster',
    'Đặng Thị',
    'Ayşe Kılıç',
    'Ștefan',
    'Bo 2',
    'M\u0259mm\u0259d',
    '\u018fli',
  ])('%j passes', (name) => {
    expect(taken(name)).toBe(true);
  });

  it.each([
    // Modifier letters written as apostrophes, primes and stress marks.
    'L\u02bcautore',
    'mirco\u02bcso',
    'bi\u02b9vio',
    'b\u02c8vio',
    'b\u02c8v\u02c8o',
    // Capitals of other alphabets, the author's name among them or not.
    '\u039cIRCOSO',
    '\u041cIRCOSO',
    '\u0410\u043d\u043d\u0430',
    '\u0395\u03bb\u03ad\u03bd\u03b7',
    'BIV\u0399O',
    'bi\u0474io',
    'Mi\u0433coso',
    // Small capitals and other letters that sound, not spell.
    '\u1d0d\u026a\u0280\u1d04\u1d0f\ua731\u1d0f',
    '\u0299\u026a\u1d20\u026a\u1d0f',
    'm\u01c0rcoso',
    // Invisible, or turning the writing round.
    'Mir\u200bco',
    'Mir\u2060co',
    'Mir\u061cco',
    'Mir\u00adco',
    'Mir\u{e0041}co',
    'Mir\u3164co',
    'Mir\u034fco',
    'Mir\u200dco',
    'Mir\u202eco',
    'Mir\u0001co',
    'Ada\u2028Bo',
    '\u3164\u2800',
    // Marks that no letter takes, signs and emojis.
    `x${'\u0301'.repeat(30)}`,
    'Ada 👩',
    'Ada (bivio)',
    'a×b',
    'Ada_Bo',
    'm|rcoso',
    'Ada <b>',
    '\u3055\u304f\u3089',
  ])('%j is refused', (name) => {
    expect(latinName(name)).toBe(false);
  });
});

describe('names kept for the author', () => {
  it.each([
    'mircoso',
    'MircoSo',
    'Mircoso bivio',
    'm i r c o s o',
    'm.i.r.c.o.s.o',
    "mirco'so",
    'mirco-so 2',
    'M1rc0so',
    'mlrcoso',
    'blvlo',
    'b1v1o',
    'mırcoso',
    'Ｍircoso',
    'Mírcoso',
    'Mirco Solato',
    'Mirco autore',
    "L'autore",
    'L’autore',
    'The Author',
    'a u t o r e',
    'AUT0RE',
    'bivio team',
    'Admin',
    'adm1n',
    'L\u2019amministratore',
    'La Redazione',
    'Lo staff',
    'Moderatore',
    'Moderator',
    'Editore',
    'mirc\u0259so',
  ])('are not to be passed for: %j', (name) => {
    expect(reservedName(name)).toBe(true);
  });

  it.each([
    'Mirco',
    'Ada',
    'Cantautore',
    'Authority',
    'Autunno',
    'Mirta Solari',
    'Zoë',
    'Livio',
    'Admir',
    'Stafford',
  ])('leave the others free: %j', (name) => {
    expect(reservedName(name)).toBe(false);
  });

  // Latin letters that no accent makes: what is left of them after the folds may stand for any.
  it.each([
    'B\u0196V\u0196O',
    'mirc\u00f8s\u00f8',
    'mirc\u00f8so',
    '\u0196\u2019autore',
    'Aut\u00f8re',
    'Mirco S\u00f8lat\u00f8',
  ])('are not to be passed for with a letter of their own kind: %j', (name) => {
    expect(latinName(name)).toBe(true);
    expect(reservedName(name)).toBe(true);
  });

  it.each(['S\u00f8ren', '\u0141ukasz', 'Zo\u00eb', 'Nguy\u1ec5n', 'Bj\u00f8rn', 'Stra\u00dfer'])(
    'leave %j free',
    (name) => {
      expect(taken(name)).toBe(true);
    },
  );

  it('are more where the configuration says so', () => {
    expect(reservedName('La Redazione', 'redazione')).toBe(true);
    expect(reservedName('Redazlone', 'redazione')).toBe(true);
    expect(reservedName('Ada', ' , ')).toBe(false);
  });
});

describe('what who moderates is told of a name', () => {
  it('is nothing for a plain one, unlike any kept aside', () => {
    expect(nameNotes('Ada Byron')).toEqual([]);
  });

  it('is the codes of what is not plain ASCII', () => {
    expect(nameNotes('Zoë')).toEqual(['U+00EB']);
    expect(nameNotes('Nguyễn Đặng')).toEqual(['U+1EC5 U+0110 U+1EB7']);
  });

  it.each(['Mircosa', 'Mircso', 'Mircosso', 'rnircoso', 'm i r c o s a', 'Autori'])(
    'is that %j is like one kept aside',
    (name) => {
      expect(reservedName(name)).toBe(false);
      expect(nameNotes(name)).toContain('simile a un nome riservato');
    },
  );

  // Only what is close to the author is worth a look: the site and the roles are common words.
  it.each(['Livio', 'Silvio', 'Olivio', 'Amin', 'Admir', 'Staf', 'Edito'])(
    'is nothing for %j, an ordinary name',
    (name) => {
      expect(reservedName(name)).toBe(false);
      expect(nameNotes(name)).toEqual([]);
    },
  );

  it('is that a name is like one the configuration keeps aside', () => {
    expect(nameNotes('Pennino', 'pennino d\u2019oro, pennina')).toContain(
      'simile a un nome riservato',
    );
  });

  it('is both for a name that is not plain and is like one kept aside', () => {
    expect(nameNotes('Mirc\u00f6sa')).toEqual(['U+00F6', 'simile a un nome riservato']);
  });
});
