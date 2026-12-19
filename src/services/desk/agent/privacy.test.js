/**
 * The name masker (privacy.js, nameForms.js), generated: kinds of names × the ways they are written × where they are.
 * No known name is in what is sent, each comes back as the right learner, and no code is left over.
 */
import { describe, it, expect } from 'vitest';
import { createNameMasker } from './privacy';

// [as the class record has it, its surname, its given names (as said in full), middle initial, suffix]
const PEOPLE = [
  ['Dela Cruz, Juan P.', 'Dela Cruz', 'Juan', 'P.', ''],
  ['De Guzman, Ma. Theresa O.', 'De Guzman', 'Ma. Theresa', 'O.', ''],
  ['DELOS REYES, PEDRO JR.', 'Delos Reyes', 'Pedro', '', 'Jr.'],
  ['De los Santos, Rhea Mae', 'De los Santos', 'Rhea Mae', '', ''],
  ['Peña, Niño José', 'Peña', 'Niño José', '', ''],
  ['Sta. Maria, Ana Liza', 'Sta. Maria', 'Ana Liza', '', ''],
  ['Santos, Maria Clara L.', 'Santos', 'Maria Clara', 'L.', ''],
  ['Villanueva, Mark Anthony III', 'Villanueva', 'Mark Anthony', '', 'III'],
  // Pairs that are nearly one name.
  ['Cruz, Juan Carlo', 'Cruz', 'Juan Carlo', '', ''],
  ['Santos, Mario L.', 'Santos', 'Mario', 'L.', ''],
  ['De Guzman, Teresa', 'De Guzman', 'Teresa', '', ''],
  ['Garcia, Liza', 'Garcia', 'Liza', '', ''],
  ['Garcia, Lizana', 'Garcia', 'Lizana', '', ''],
];
const noMarks = (s) => s.normalize('NFD').replace(/\p{M}/gu, '');
const joined = (s) => s.replace(/[^\p{L}\p{M}]/gu, '');
const FORMS = {
  'as the record': ([r]) => r,
  'Given Surname': ([, l, g]) => `${g} ${l}`,
  'Surname, Given': ([, l, g]) => `${l}, ${g}`,
  'Surname Given': ([, l, g]) => `${l} ${g}`,
  'with the initial': ([, l, g, m]) => `${g} ${m || ''} ${l}`.replace(/\s+/g, ' '),
  'with Jr.': ([, l, g, , s]) => `${g} ${l}${s ? ` ${s}` : ''}`,
  'SURNAME, GIVEN': ([, l, g]) => `${l}, ${g}`.toUpperCase(),
  'small letters': ([, l, g]) => `${g} ${l}`.toLowerCase(),
  'no ñ': ([, l, g]) => noMarks(`${g} ${l}`),
  under_scores: ([, l, g]) => `${g}_${l}`.replace(/[\s.]+/g, '_'),
  RunTogether: ([, l, g]) => joined(`${g}${l}`),
  'RunTogether, surname first': ([, l, g]) => joined(`${l}${g}`),
  'DelaCruz, Juan': ([, l, g]) => `${joined(l)}, ${g}`,
  'Maria for Ma.': ([, l, g]) => `${g.replace(/^Ma\./, 'Maria')} ${l}`,
  'Ma for Maria': ([, l, g]) => `${g.replace(/^(?:Maria|Ma\.)/, 'Ma')} ${l}`,
  'no Ma.': ([, l, g]) => `${g.replace(/^(?:Maria|Ma\.) /, '')} ${l}`,
  'de los / Delos': ([, l, g]) => `${g} ${/^Delos/.test(l) ? l.replace('Delos', 'de los') : l.replace('De los', 'Delos')}`,
  'Sta. / Santa': ([, l, g]) => `${g} ${l.replace('Sta.', 'Santa')}`,
  'a nickname': ([, l, g]) => `${g} (JP) ${l}`,
  labels: ([, l, g]) => `Surname: ${l} / First name: ${g}`,
  'labels, given name first': ([, l, g]) => `First name: ${g}\nMiddle name: Perez\nSurname: ${l}`,
  'a line break': ([, l, g]) => `${l},\n${g}`,
};
// A name that is a part of something else: all of it is one item.
const ITEMS = {
  'an e-mail address': ([, l, g]) => `${letters(g + l)}07@gmail.com`,
  'an e-mail address with dots': ([, l, g]) => `${letters(g)}.${letters(l)}07@deped.gov.ph`,
  'a username': ([, l, g]) => `${joined(`${l}${g}`)}1`,
  'an @username': ([, l, g]) => `@${letters(g + l)}`,
  'a link': ([, l, g]) => `https://sites.example.com/${letters(g + l)}/page?id=7&v=2`,
  'a link without https': ([, l, g]) => `facebook.com/${letters(g)}.${letters(l)}.7`,
  'a file name': ([, l, g]) => `Quiz1_${joined(`${g}${l}`)}_final.docx`,
  'a file name in small letters': ([, l, g]) => `${letters(l + g)}-essay.pdf`,
  'a number after it': ([, l, g]) => `${g} ${l}2`,
};
const PLACES = {
  text: (n) => [`The mother of ${n} will visit on Monday.`, {}],
  'the end': (n) => [`Absent: ${n}`, {}],
  table: (n) => [`1 | ${n} | 88 | Passed`, {}],
  json: (n) => [JSON.stringify({ text: `Group:\n${n}\nnext` }), {}],
  history: (n) => ['Who is it?', { history: [{ role: 'assistant', content: `It is ${n}.` }] }],
  system: (n) => ['Who is it?', { system: `You help with ${n}.` }],
  part: (n) => ['Who is it?', { parts: [{ text: `From the file: ${n}` }] }],
};
const letters = (s) => noMarks(s).toLowerCase().replace(/[^a-z]/g, '');
/** True when a person's surname and first given name are both still there. */
const leaks = (text, [, l, g]) => {
  const t = letters(text.replace(/LearnerZ\d+/g, ' '));
  const first = letters(g.replace(/^(?:Maria|Ma\.) /, '').split(' ')[0]);
  return t.includes(letters(l)) && t.includes(first);
};
const made = () => { const m = createNameMasker(); m.addKnown(PEOPLE.map(([r]) => r)); return m; };
const echo = async (m, o) => { let seen; const back = await m.guard(async (x) => { seen = x; return [x.prompt, x.history?.[0].content, x.parts?.[0].text]; })(o); return { seen, back }; };
const codeIn = (s) => /LearnerZ\d{3,}/.exec(s)?.[0];
const ANY_CODE = /(?:learner|lrn)s?[\s_-]*z[\s_-]?\d/i;
/** Sends a request and answers it with the code it was given. */
async function talk(m, prompt, more = {}, answer = (code) => `${code} is fine.`) {
  let seen;
  const res = await m.guard(async (o) => { seen = o; return answer(codeIn(JSON.stringify({ ...o, onText: 0 }))); })({ prompt, ...more });
  return { sent: JSON.stringify(seen), res };
}

describe('every way to write a name, everywhere', () => {
  it.each(Object.entries(FORMS))('%s', async (form, write) => {
    for (const person of PEOPLE) {
      const said = write(person);
      const own = made();
      const record = codeIn(own.mask(person[0]));
      expect(codeIn(own.mask(said)), `${said}: the right learner`).toBe(record);
      for (const [place, put] of Object.entries(PLACES)) {
        const [prompt, more] = put(said);
        const { sent, res } = await talk(made(), prompt, more);
        expect(leaks(sent, person), `${said} in ${place}: ${sent}`).toBe(false);
        expect(res, `${said} in ${place}`).not.toMatch(ANY_CODE);
        expect(res, `${said} in ${place}`).not.toContain('a learner');
        expect(made().mask(res.replace(' is fine.', '')).replace(/^LearnerZ001[a-z]?\.?$/, 'ok'), `${said} in ${place}: ${res}`).toBe('ok');
        // Copied as it is, it comes back as it was, to the letter.
        expect((await echo(made(), { prompt, ...more })).back, `${said} in ${place}`).toEqual([prompt, more.history?.[0].content, more.parts?.[0].text]);
        const m = made();
        expect(m.unmask(m.mask(`${prompt} ${more.system || ''}`))).toBe(`${prompt} ${more.system || ''}`);
      }
      if (/^labels/.test(form)) continue; // no file is named so
      // File names: hidden, and the real file found again.
      const file = `5. Checked Papers/${said.replace(/[/\n:]+/g, ' ')}_Essay.docx`;
      for (const path of [file, file.toLowerCase()]) {
        const m = made();
        m.addPaths([path, '5. Checked Papers/Notes.docx']);
        const { sent, res } = await talk(m, `Read ${path} now`, {}, () => JSON.parse(`{"paths":[${JSON.stringify(m.mask(path))}]}`));
        expect(leaks(sent, person), sent).toBe(false);
        expect(res).toEqual({ paths: [path] });
      }
    }
  });

  it.each(Object.entries(ITEMS))('%s is one item, and comes back as it was', async (form, write) => {
    for (const person of PEOPLE) {
      for (const [place, put] of Object.entries(PLACES)) {
        const said = write(person);
        const [prompt, more] = put(said);
        const { seen, back } = await echo(made(), { prompt, ...more });
        expect(leaks(JSON.stringify(seen), person), `${said} in ${place}: ${JSON.stringify(seen)}`).toBe(false);
        expect(JSON.stringify(seen), `${said} in ${place}`).toMatch(/(?<![\w@./-])(?:\\n)?ItemZ001(?![\w@/-])/);
        expect(back, `${said} in ${place}`).toEqual([prompt, more.history?.[0].content, more.parts?.[0].text]);
      }
    }
  });

  it('every way of every learner in one text comes back as it was, to the letter', async () => {
    const all = PEOPLE.flatMap((p) => Object.values({ ...FORMS, ...ITEMS }).map((w) => w(p)));
    const { seen, back } = await echo(made(), { prompt: all.join('; ') });
    expect(back[0]).toBe(all.join('; '));
    for (const p of PEOPLE) expect(leaks(seen.prompt, p)).toBe(false);
    const list = '1.Juan Dela Cruz\n2.Dela Cruz, Juan P.\n(JUAN DELA CRUZ)\nGroup:juan dela cruz/Juan Dela Cruz\u2019s, **Juan Dela Cruz**_Juan Dela Cruz_Pedro Delos Reyes_x';
    const m = made();
    expect(m.mask(list)).toMatch(/^1\.LearnerZ001\n2\.LearnerZ001a\n\(LearnerZ001b\)\nGroup:LearnerZ001c\/LearnerZ001\u2019s, \*\*LearnerZ001\*\*ItemZ001$/);
    expect(m.unmask(m.mask(list))).toBe(list);
    // E-mail addresses and links with no known learner's name are sent as they are.
    const others = 'Write to rizal.nhs07@deped.gov.ph or santos@gmail.com; https://deped.gov.ph/juan?x=1';
    expect(made().mask(others)).toBe(others);
  });

  it('a name at the end of a file\'s name, with its initial: the ending stays', () => {
    for (const s of ['DelaCruz_JuanP.docx', 'Dela Cruz, Juan P.docx', 'JUANDELACRUZ.docx', 'dela-cruz-juan.docx']) {
      expect(made().mask(s), s).toBe('ItemZ001');
      const m = made();
      m.addPaths([`A/${s}`]);
      expect(m.mask(`A/${s}`), s).toMatch(/^A\/LearnerZ001[a-z]?\.docx$/); // a file of the folder: the AI sees what kind it is
      expect(m.unmask(m.mask(`Read A/${s}.`))).toBe(`Read A/${s}.`);
    }
  });

  it('ordinary text, places and a surname or a first name alone stay as they are', () => {
    const m = made();
    for (const s of [
      'Santa Cruz, Laguna; Sta. Maria, Bulacan; San Juan; Delos Reyes St.; Barangay Santos', 'Villanueva Elementary School and Garcia Hall', 'Juan and Maria Clara went to the market.',
      'Mrs. Dela Cruz and Mr. Garcia', 'Crisostomo Ibarra and Maria Clara', 'The Cruz family. Juan reads.', 'Term 1 Week 3 (K-12), Z-12, LAS 4', 'Lesson Plan_Week3_ScienceGrade7.docx', 'mark the garcia pages', 'Learner 12 and Learner 01 of Group 2',
    ]) expect(m.mask(s)).toBe(s);
  });

  it('a name that two learners have in common is nobody\'s: it comes back as the teacher wrote it', async () => {
    const m = createNameMasker();
    m.addKnown(['Santos, Maria Clara', 'Santos, Maria Elena', 'Cruz, Ana B.', 'Cruz, Ana D.']);
    const { sent, res } = await talk(m, 'Write to Maria Santos, and to Ana Cruz.', {}, (c) => `${c}; ${codeIn(m.mask('Ana Cruz'))}; ${codeIn(m.mask('Maria Clara Santos'))}`);
    expect(sent).not.toMatch(/Santos|Cruz/);
    expect(res).toBe('Maria Santos; Ana Cruz; a learner'); // Maria Clara was not in this request
    expect(m.unmask(m.mask('Maria Elena Santos and Maria Santos'))).toBe('Maria Elena Santos and Maria Santos');
    expect(m.unmask(m.mask('Ana B. Cruz, Ana D. Cruz, Ana Cruz'))).toBe('Ana B. Cruz, Ana D. Cruz, Ana Cruz');
  });
});

describe('codes', () => {
  it('a code or a "Learner 12" the teacher\'s own file has is never a name', async () => {
    const m = createNameMasker();
    const names = Array.from({ length: 20 }, (_, i) => `Reyes${'abcdefghijklmnopqrst'[i]}, Ana`);
    m.addKnown(names);
    m.addPaths(names.map((n) => `5. Checked Papers/${n}.docx`));
    m.mask('x');
    const anonymous = 'Learner 12 got 5. LearnerZ012 got 6. Learner 3 and LRNZ001 too.';
    m.sees(anonymous);
    const { sent, res } = await talk(m, anonymous, {}, () => anonymous);
    expect(sent).toContain('LearnerZ012 got 6');
    expect(res).toBe(anonymous);
    expect(m.unmask(anonymous)).toBe(anonymous);
    expect(m.lost).toBe(0);
    // The one who had that number has another, and the files are still found.
    for (const n of names) {
      expect(m.mask(n)).not.toBe('LearnerZ012');
      expect(m.unmask(m.mask(n))).toBe(n);
      expect(m.unmask(m.mask(`5. Checked Papers/${n}.docx`))).toBe(`5. Checked Papers/${n}.docx`);
    }
  });

  it('a text already masked, then a file with that very code: never a wrong name, never a code; told', async () => {
    const m = made();
    const held = m.mask('Juan Dela Cruz (136512340001) is absent.'); // a tool keeps this
    m.sees('LearnerZ001 got 5, LRNZ001');
    const { sent, res } = await talk(m, `${held} Pedro Delos Reyes and Juan Dela Cruz.`, {}, () => 'LearnerZ001 got 5. LRNZ001. LearnerZ002. LearnerZ003.');
    expect(sent).toContain('LearnerZ002 and LearnerZ003');
    expect(res).toBe('a learner got 5. an LRN. Pedro Delos Reyes. Juan Dela Cruz.');
    expect(m.lost).toBe(2);
    expect(m.unmask(held)).toBe('a learner (an LRN) is absent.');
  });

  it('the ways the AI may write a code; one it made up is "a learner", and counted', async () => {
    const m = made();
    const ask = (answer) => talk(m, 'Juan Dela Cruz, Rhea Mae de los Santos, 136512340001', {}, () => answer);
    for (const [answer, back] of [
      ['Learners Z001 and Z002 read.', 'Learners Juan Dela Cruz and Rhea Mae de los Santos read.'],
      ['learnerz001, LEARNERZ002', 'Juan Dela Cruz, Rhea Mae de los Santos'],
      ['Learner Z1; Learner-Z001; Learner_Z01; LearnerZ1; Learner Z-001', 'Juan Dela Cruz; Juan Dela Cruz; Juan Dela Cruz; Juan Dela Cruz; Juan Dela Cruz'],
      ['**LearnerZ001**, Z002', '**Juan Dela Cruz**, Rhea Mae de los Santos'],
      ['LearnerZ001, 002 and Z001', 'Juan Dela Cruz, Rhea Mae de los Santos and Juan Dela Cruz'],
      ['Learners Z001, 002', 'Learners Juan Dela Cruz, Rhea Mae de los Santos'],
      ['LearnerZ001, 100 points, 2 and 15', 'Juan Dela Cruz, 100 points, 2 and 15'],
      ['room Z001; Learner Z001 in room Z002', 'room Z001; Juan Dela Cruz in room Z002'],
      ['Learner 077, studentZ077, Student 12', 'Learner 077, studentZ077, Student 12'], // no such code was sent
      ['LearnerZ001g, LearnerZ001s', 'Juan Dela Cruz, Juan Dela Cruzs'],
      ["LearnerZ001's score (LRNZ003)", "Juan Dela Cruz's score (an LRN)"],
      ['LRN Z001', '136512340001'],
    ]) expect((await ask(answer)).res, answer).toBe(back);
    const before = m.lost;
    expect((await ask('Ask LearnerZ077.')).res).toBe('Ask a learner.');
    expect(m.lost).toBe(before + 1);
    let told = m.lost;
    for (const [answer, back] of [['LearnerZ001, 002 and 003', 'Juan Dela Cruz, Rhea Mae de los Santos and a learner'], ['LearnerZ001-003', 'Juan Dela Cruz-a learner'], ['studentZ001 read', 'a learner read'], ['Learner 001 read', 'a learner read']]) {
      expect((await ask(answer)).res, answer).toBe(back);
      expect(m.lost, answer).toBeGreaterThan(told);
      told = m.lost;
    }
    // The teacher's own "Learner 001" is theirs.
    expect((await talk(made(), 'Juan Dela Cruz and Learner 001', {}, () => 'Learner 001')).res).toBe('Learner 001');
    expect((await ask({ a: ['LearnerZ001'], b: { LearnerZ002: 5 } })).res).toEqual({ a: ['Juan Dela Cruz'], b: { 'Rhea Mae de los Santos': 5 } });
  });

  it('a code cut short by a limit is not another learner\'s; a code still coming in is not shown', async () => {
    const m = made();
    const cut = m.mask('Juan Dela Cruz').slice(0, -1);
    const { sent } = await talk(m, `… ${cut}`);
    expect(sent).toContain('… a learner');
    const shown = [];
    await m.guard(async ({ onText }) => { ['Hi Lear', 'Hi LearnerZ', 'Hi LearnerZ00', 'Hi LearnerZ001 ok'].forEach(onText); return ''; })({ prompt: 'Juan Dela Cruz', onText: (t) => shown.push(t) });
    expect(shown.join('|')).not.toMatch(/Z0|LearnerZ/);
    expect(shown.at(-1)).toBe('Hi Juan Dela Cruz ok');
  });

  it('a chat begun with the old codes, and the "hide learner details" copies, stay as they are', async () => {
    const m = made();
    const old = 'Learner 01 and Learner 3 need help ([LRN 01], [LRN hidden]).';
    const { sent, res } = await talk(m, 'And Juan Dela Cruz?', { history: [{ role: 'assistant', content: old }] }, (c) => `${old} ${c} too.`);
    expect(sent).toContain(old);
    expect(res).toBe(`${old} Juan Dela Cruz too.`);
  });
});
