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
      const record = own.mask(person[0]);
      expect(codeIn(own.mask(said)), `${said}: the right learner`).toBe(record);
      for (const [place, put] of Object.entries(PLACES)) {
        const [prompt, more] = put(said);
        const { sent, res } = await talk(made(), prompt, more);
        expect(leaks(sent, person), `${said} in ${place}: ${sent}`).toBe(false);
        expect(res, `${said} in ${place}`).not.toMatch(ANY_CODE);
        expect(res, `${said} in ${place}`).not.toContain('a learner');
        expect(made().mask(res.replace(' is fine.', '')).replace(/^LearnerZ001\.?$/, 'ok'), `${said} in ${place}: ${res}`).toBe('ok');
        const m = made();
        if (place !== 'table' && form !== 'a nickname' && !/^labels/.test(form) && !/_|^\p{L}+$/u.test(said) && !/\n/.test(said)) expect(m.unmask(m.mask(prompt)).toLowerCase()).toBe(prompt.toLowerCase());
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

  it('a name at the end of a file\'s name, with its initial: the ending stays', () => {
    for (const s of ['DelaCruz_JuanP.docx', 'Dela Cruz, Juan P.docx', 'JUANDELACRUZ.docx', 'dela-cruz-juan.docx']) expect(made().mask(s), s).toBe('LearnerZ001.docx');
    expect(made().mask('Quiz1JuanDelaCruz.docx, quiz1_juandelacruz_final.docx')).toBe('Quiz1LearnerZ001.docx, quiz1_LearnerZ001_final.docx');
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

  it('the ways the AI may write a code; one it made up is "a learner", and counted', async () => {
    const m = made();
    const ask = (answer) => talk(m, 'Juan Dela Cruz, Rhea Mae de los Santos, 136512340001', {}, () => answer);
    for (const [answer, back] of [
      ['Learners Z001 and Z002 read.', 'Learners Juan Dela Cruz and Rhea Mae de los Santos read.'],
      ['learnerz001, LEARNERZ002', 'Juan Dela Cruz, Rhea Mae de los Santos'],
      ['Learner Z1; Learner-Z001; Learner_Z01; LearnerZ1; Learner Z-001', 'Juan Dela Cruz; Juan Dela Cruz; Juan Dela Cruz; Juan Dela Cruz; Juan Dela Cruz'],
      ['**LearnerZ001**, Z002', '**Juan Dela Cruz**, Rhea Mae de los Santos'],
      ["LearnerZ001's score (LRNZ003)", "Juan Dela Cruz's score (an LRN)"],
      ['LRN Z001', '136512340001'],
    ]) expect((await ask(answer)).res, answer).toBe(back);
    const before = m.lost;
    expect((await ask('Ask LearnerZ077.')).res).toBe('Ask a learner.');
    expect(m.lost).toBe(before + 1);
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
