/**
 * The name masker (privacy.js, nameForms.js), generated: kinds of names × the ways they are written × where they are.
 * No known name is in what is sent, each comes back as the right learner, and no code is left over.
 */
import { describe, it, expect } from 'vitest';
import { createNameMasker } from './privacy';
import { pathResolver, sanitizePlan } from './planner';
import { TOOLS } from './tools';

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
  const t = letters(text.replace(/LearnerQX\d+/g, ' '));
  const first = letters(g.replace(/^(?:Maria|Ma\.) /, '').split(' ')[0]);
  return t.includes(letters(l)) && t.includes(first);
};
const made = () => { const m = createNameMasker(); m.addKnown(PEOPLE.map(([r]) => r)); return m; };
const echo = async (m, o) => { let seen; const back = await m.guard(async (x) => { seen = x; return [x.prompt, x.history?.[0].content, x.parts?.[0].text]; })(o); return { seen, back }; };
const codeIn = (s) => /LearnerQX\d{3,}/.exec(s)?.[0];
// What mask() gives, to read: #1 is the first code, #1a another way to write the same.
const seen = (masked) => masked.replace(/\uFDD0(\d+):(\d+)\uFDD1/g, (_, n, form) => `#${n}${' abcdefghijklmnopqrt'[form].trim()}`);
const numberIn = (masked) => /#\d+/.exec(seen(masked))?.[0];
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
      const record = numberIn(own.mask(person[0]));
      expect(numberIn(own.mask(said)), `${said}: the right learner`).toBe(record);
      for (const [place, put] of Object.entries(PLACES)) {
        const [prompt, more] = put(said);
        const { sent, res } = await talk(made(), prompt, more);
        expect(leaks(sent, person), `${said} in ${place}: ${sent}`).toBe(false);
        expect(res, `${said} in ${place}`).not.toMatch(ANY_CODE);
        expect(res, `${said} in ${place}`).not.toContain('a learner');
        expect(seen(made().mask(res.replace(' is fine.', ''))).replace(/^#1[a-z]?\.?$/, 'ok'), `${said} in ${place}: ${res}`).toBe('ok');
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
        let sent;
        const res = await m.guard(async ({ prompt }) => { sent = prompt; return { paths: [prompt.slice(5, -4)] }; })({ prompt: `Read ${path} now` });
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
        const { seen: o, back } = await echo(made(), { prompt, ...more });
        expect(leaks(JSON.stringify(o), person), `${said} in ${place}: ${JSON.stringify(o)}`).toBe(false);
        expect(JSON.stringify(o), `${said} in ${place}`).toMatch(/(?<![\w@./-])(?:\\n)?ItemQX001(?![\w@/-])/);
        expect(back, `${said} in ${place}`).toEqual([prompt, more.history?.[0].content, more.parts?.[0].text]);
      }
    }
  });

  it('every way of every learner in one text comes back as it was, to the letter', async () => {
    const all = PEOPLE.flatMap((p) => Object.values({ ...FORMS, ...ITEMS }).map((w) => w(p)));
    const { seen: o, back } = await echo(made(), { prompt: all.join('; ') });
    expect(back[0]).toBe(all.join('; '));
    for (const p of PEOPLE) expect(leaks(o.prompt, p)).toBe(false);
    const list = '1.Juan Dela Cruz\n2.Dela Cruz, Juan P.\n(JUAN DELA CRUZ)\nGroup:juan dela cruz/Juan Dela Cruz\u2019s, **Juan Dela Cruz**_Juan Dela Cruz_Pedro Delos Reyes_x';
    const m = made();
    expect(seen(m.mask(list))).toBe('1.#1\n2.#1a\n(#1b)\nGroup:#1c/#1\u2019s, **#1**#2');
    expect(m.unmask(m.mask(list))).toBe(list);
    // E-mail addresses and links with no known learner's name are sent as they are.
    const others = 'Write to rizal.nhs07@deped.gov.ph or santos@gmail.com; https://deped.gov.ph/juan?x=1';
    expect(made().mask(others)).toBe(others);
  });

  it('a name at the end of a file\'s name, with its initial: the ending stays', () => {
    for (const s of ['DelaCruz_JuanP.docx', 'Dela Cruz, Juan P.docx', 'JUANDELACRUZ.docx', 'dela-cruz-juan.docx']) {
      expect(seen(made().mask(s)), s).toBe('#1');
      const m = made();
      m.addPaths([`A/${s}`]);
      expect(seen(m.mask(`A/${s}`)), s).toMatch(/^A\/#1[a-z]?\.docx$/); // a file of the folder: the AI sees what kind it is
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
    const { sent, res } = await talk(m, 'Write to Maria Santos, and to Ana Cruz.', {}, () => { m.mask('Maria Clara Santos'); return 'LearnerQX001; LearnerQX002; LearnerQX003'; });
    expect(sent).not.toMatch(/Santos|Cruz/);
    expect(res).toBe('Maria Santos; Ana Cruz; a learner'); // Maria Clara was not in this request
    expect(m.unmask(m.mask('Maria Elena Santos and Maria Santos'))).toBe('Maria Elena Santos and Maria Santos');
    expect(m.unmask(m.mask('Ana B. Cruz, Ana D. Cruz, Ana Cruz'))).toBe('Ana B. Cruz, Ana D. Cruz, Ana Cruz');
  });
});

describe('the files the AI names', () => {
  const FILES = ['2. Lesson Plans/Science 8/JuanDelaCruz_Lesson Plan - Grade 8 - Science - Term 2 Week 8.docx', '2. Lesson Plans/Science 8/Lesson Plan - Grade 8 - Science - Term 2 Week 8.docx', '5. Checked Papers/JuanDelaCruz_Essay.docx', '5. Checked Papers/Maria Clara Santos Essay.docx', '5. Checked Papers/Juan Carlo Cruz/Essay 2.docx', '5. Checked Papers/Rhea Mae de los Santos/Score.xlsx', '5. Checked Papers/Dela Cruz, Juan/Notes.docx', 'KaTuro Backups/2026/JuanDelaCruz_Essay.docx'];
  const flat = FILES.map((path) => ({ path, name: path.split('/').pop() }));
  const setup = (files = flat) => { const m = made(); m.addPaths(files.map((f) => f.path)); return { m, resolve: pathResolver(files, [], m.plainPath) }; };
  // What a model does to a path it was given.
  const CHANGES = {
    'as it was': (p) => p,
    'the letter dropped': (p) => p.replace(/(LearnerQX\d{3})[a-z]/g, '$1'),
    'another letter': (p) => p.replace(/(LearnerQX\d{3})[a-z]?/g, '$1k'),
    'small letters': (p) => p.toLowerCase(),
    'the zeros dropped': (p) => p.replace(/LearnerQX0+/g, 'LearnerQX'),
    'a space': (p) => p.replace(/LearnerQX/g, 'Learner QX'),
    'a hyphen': (p) => p.replace(/LearnerQX0*/g, 'Learner-QX'),
    'no ending': (p) => p.replace(/\.\w+$/, ''),
    'other marks': (p) => p.replace(/_/g, ' ').replace(/ - /g, '_'),
    'only the name': (p) => p.split('/').pop(),
  };
  it.each(Object.entries(CHANGES))('%s: the same file', async (_, change) => {
    for (const real of FILES.slice(0, 5)) {
      const { m, resolve } = setup();
      let listed;
      const said = await m.guard(async ({ prompt }) => { listed = prompt.split('\n')[FILES.indexOf(real)]; return change(listed); })({ prompt: FILES.join('\n') });
      expect(resolve(said), `${listed} → ${said}`).toEqual({ path: real });
    }
  });

  it('every path argument of every tool goes through it', async () => {
    const { m, resolve } = setup();
    const real = FILES[0];
    const said = await m.guard(async ({ prompt }) => prompt.replace(/(LearnerQX\d+)[a-z]?/, '$1').replace('.docx', ''))({ prompt: real });
    expect(said).not.toBe(real);
    for (const [tool, { args: shape = '' }] of Object.entries(TOOLS)) {
      for (const [, key] of shape.matchAll(/"((?:path|[a-z]+Path)[A-Z]?[a-z]*)"/g)) {
        const list = /s$/.test(key);
        const { tasks, problems } = sanitizePlan({ tasks: [{ tool, args: { [key]: list ? [said] : said } }] }, flat, [], resolve);
        expect([tool, key, problems, tasks[0]?.args[key]]).toEqual([tool, key, [], list ? [real] : real]);
        expect(sanitizePlan({ tasks: [{ tool, args: { [key]: list ? [said] : said } }] }, flat, [], resolve).used).toEqual([real]);
      }
    }
    const folder = sanitizePlan({ tasks: [{ tool: 'organize_folder', args: { folder: '5. Checked Papers/Juan Dela Cruz' } }, { tool: 'organize_folder', args: { folder: 'New folder' } }] }, flat, [], resolve).tasks.map((t) => t.args.folder);
    expect(folder).toEqual(['5. Checked Papers/Dela Cruz, Juan', 'New folder']);
  });

  it('never a file of another learner; several are asked about; none is said', async () => {
    const { resolve } = setup();
    for (const said of ['5. Checked Papers/Pedro Delos Reyes/Score.xlsx', 'Pedro Delos Reyes_Essay.docx', '5. Checked Papers/Juan Dela Cruz/Score.xlsx', 'Juan Carlo Cruz_Essay', 'Week 9.docx']) expect(resolve(said), said).toEqual({});
    const m2 = createNameMasker();
    m2.addKnown(['Santos, Maria Clara', 'Santos, Maria Elena']);
    expect(pathResolver([{ path: 'Maria Clara Santos Essay.docx' }], [], m2.plainPath)('Maria Santos Essay.docx')).toEqual({});
    const two = ['A/JuanDelaCruz_Essay.docx', 'A/Juan_Dela_Cruz_Essay.docx', 'B/Essay.docx'].map((path) => ({ path }));
    const { m, resolve: pick } = setup(two);
    const masked = two.map((f) => m.mask(f.path));
    expect(new Set(masked).size).toBe(3);
    const dropped = await m.guard(async ({ prompt }) => prompt.replace(/QX001[a-z]/, 'QX001'))({ prompt: two[0].path });
    expect(masked.map((x) => pick(m.unmask(x)).path)).toEqual(two.map((f) => f.path));
    const { tasks, problems } = sanitizePlan({ tasks: [{ tool: 'read_memo', args: { path: dropped } }, { tool: 'read_memo', args: { path: 'None.docx' } }] }, two, [], pick);
    expect(tasks).toEqual([]);
    expect(problems[0]).toMatch(/^Which file do you mean by .* I found 2: A\/JuanDelaCruz_Essay\.docx; A\/Juan_Dela_Cruz_Essay\.docx\.$/);
    expect(problems[1]).toBe('I couldn\'t find "None.docx" in your folder.');
  });

  it('a file as the teacher names it', () => {
    const { resolve } = setup();
    for (const said of ['juan dela cruz essay', 'JuanDelaCruz_Essay', 'Dela Cruz, Juan - Essay', 'juandelacruz_essay.DOCX']) expect(resolve(said), said).toEqual({ path: FILES[2] });
    expect(resolve.named('Open JuanDelaCruz_Essay, please')).toEqual([{ said: 'JuanDelaCruz_Essay', path: FILES[2] }]);
    expect(resolve.named('Open the essay of Juan Dela Cruz for Science_7')).toEqual([]);
  });
});

describe('codes', () => {
  const TWO = 'Juan Dela Cruz, Rhea Mae de los Santos, 136512340001';
  const ask = async (answer, prompt = TWO, more = {}) => { const m = made(); const { sent, res } = await talk(m, prompt, more, () => answer); return { sent, res, lost: m.lost }; };

  it('however the AI writes a code, it is turned back; no code is left', async () => {
    for (const [answer, back] of [
      ['Learners QX001 and QX002 read.', 'Learners Juan Dela Cruz and Rhea Mae de los Santos read.'],
      ['learnerqx001, LEARNERQX002', 'Juan Dela Cruz, Rhea Mae de los Santos'],
      ['Learner QX1; Learner-QX001; Learner_QX01; LearnerQX1; Learner QX-001; student QX1; studentQX001', `${'Juan Dela Cruz; '.repeat(5)}student Juan Dela Cruz; Juan Dela Cruz`],
      ['**LearnerQX001**, QX002', '**Juan Dela Cruz**, Rhea Mae de los Santos'],
      ['QX001 | 88\nQX002 | 90', 'Juan Dela Cruz | 88\nRhea Mae de los Santos | 90'],
      ['LearnerQX001g, LearnerQX001s', 'Juan Dela Cruz, Juan Dela Cruzs'],
      ['LRN QX003, LRNQX3', '136512340001, 136512340001'],
      [{ a: ['QX001'], b: { LearnerQX002: 5 } }, { a: ['Juan Dela Cruz'], b: { 'Rhea Mae de los Santos': 5 } }],
      ['LearnerQX001, 100 points, 2 and 15', 'Juan Dela Cruz, 100 points, 2 and 15'],
      ['Learner 12, room Z001, Student 077, Item A1', 'Learner 12, room Z001, Student 077, Item A1'],
    ]) expect(await ask(answer), JSON.stringify(answer)).toMatchObject({ res: back, lost: 0 });
  });

  it('what is not sure is told: a code it made up, numbers after a code, an address of a name', async () => {
    for (const [answer, back] of [
      ['Ask LearnerQX077.', 'Ask a learner.'],
      ["LearnerQX001's score (LRNQX009)", "Juan Dela Cruz's score (an LRN)"],
      ['LearnerQX001, 002 and 003', 'Juan Dela Cruz, 002 and 003'],
      ['LearnerQX001\n002\n003', 'Juan Dela Cruz\n002\n003'],
      ['Learner 001 read', 'Learner 001 read'],
      ['LearnerXQ001 read', 'a learner read'],
      ['LRNQXX003', 'an LRN'],
      ['Write to ItemQX001', 'Write to (address or file name)'], // 001 is a learner
      ['LearnerQX003', 'a learner'], // and 003 an LRN
      ['LearnerQX001@gmail.com', 'Juan Dela Cruz@gmail.com'],
    ]) expect(await ask(answer), answer).toMatchObject({ res: back, lost: 1 });
    // The teacher's own are theirs.
    for (const own of ['Learner 001', 'Juan Dela Cruz, 001, 002']) expect(await ask(own, `${TWO}; ${own}`)).toMatchObject({ res: own, lost: 0 });
  });

  it('the teacher\'s own Z1, seats, scores and codes are never a learner: the letters are new where the text has them', async () => {
    for (const own of ['Rhea Mae de los Santos, Z001, 90', 'Seats: Rhea Mae de los Santos Z1, Juan Dela Cruz Z2', 'Juan Dela Cruz and Rhea Mae de los Santos, z 2', 'Juan Dela Cruz z 1.5', 'room Z001 and LearnerZ001, LRNZ001', 'Juan Dela Cruz QX1', 'Juan Dela Cruz, LearnerQX001 and qx 2, ZQ-3', 'Juan Dela Cruz, ItemQX002, 136512070001M, 136512070001m']) {
      const { seen: o, back } = await echo(made(), { prompt: own, history: [{ role: 'user', content: 'XJ 4' }] });
      expect(back[0], o.prompt).toBe(own);
      expect(o.prompt).not.toMatch(/Juan|Rhea/);
    }
    const { sent, res, lost } = await ask('LearnerQX001 got 5, LearnerZQ001 got 6.', `Juan Dela Cruz; LearnerQX001 got 5`);
    expect(sent).toContain('LearnerZQ001; LearnerQX001 got 5');
    expect([res, lost]).toEqual(['LearnerQX001 got 5, Juan Dela Cruz got 6.', 0]);
    // A text a tool masked before such a file was read is written with the new letters too.
    const m = made();
    const held = m.mask('Juan Dela Cruz is absent.');
    expect((await echo(m, { prompt: `${held} LearnerQX001 got 5` })).seen.prompt).toBe('LearnerZQ001 is absent. LearnerQX001 got 5');
  });

  it('a code cut short by a limit is nobody\'s; a code still coming in is not shown; an answer that was cut off', async () => {
    const m = made();
    const { sent } = await talk(m, `a ${m.mask('Juan Dela Cruz').slice(0, -1)} b ${m.mask('Juan Dela Cruz').slice(2)}`);
    expect(sent).toContain('a a learner b a learner');
    const shown = [];
    await m.guard(async ({ onText }) => { ['Hi Lear', 'Hi LearnerQ', 'Hi LearnerQX', 'Hi LearnerQX00', 'Hi LearnerQX001 ok'].forEach(onText); return ''; })({ prompt: 'Juan Dela Cruz', onText: (t) => shown.push(t) });
    expect(shown).toEqual(['Hi Lear', 'Hi ', 'Hi ', 'Hi ', 'Hi Juan Dela Cruz ok']);
    await expect(m.guard(async () => { throw Object.assign(new Error('cut'), { rawText: '{"reply":"LearnerQX001 is' }); })({ prompt: 'Juan Dela Cruz' })).rejects.toMatchObject({ rawText: '{"reply":"Juan Dela Cruz is' });
  });

  it('an LRN beside any mark is hidden; decimals and longer numbers are not; all to the letter', async () => {
    const marks = [',', '.', '\t', ';', '|', '"', ':', '#', '(', ')', '[', ']', ' ', '\n', "'", '/', '='];
    const rows = ['1,136512340001,Juan Dela Cruz,88', '1.136512340001 Ana', '88,136512340001', '1,136512-340001', '10.136512340001', 'https://x.sharepoint.com/Documents/SF10%20136512340001.pdf', 'https://x.ph/?id=%23136512340001', '%28136512340001%29', '1365\u20131234\u20130001', '136512\u00a0340001', ...marks.flatMap((x) => [`88${x}136512340001${x}90`, `1${x}1365-1234-0001${x}`, `a${x}136512 340001${x}b`])];
    for (const row of rows) {
      const { seen: o, back } = await echo(made(), { prompt: row });
      expect(o.prompt, row).toMatch(/LRNQX\d{3}/);
      expect(o.prompt, row).not.toMatch(/1365/);
      expect(back[0]).toBe(row);
    }
    for (const row of ['0.136512340001', '0.3333333333333 and 12.5', '1365123400012', '136512340001136512340001', '50%201365123400012', '7136512340001', '1,250.75', '09171234567']) {
      const { seen: o, back } = await echo(made(), { prompt: row });
      expect([o.prompt, back[0]]).toEqual([row, row]);
    }
  });

  it('a token of nobody is only text', async () => {
    const text = '\uFDD099:0\uFDD1 and \uFDD00:1\uFDD1';
    expect(made().unmask(text)).toBe(text);
    expect((await echo(made(), { prompt: text })).back[0]).toBe(text);
  });

  it('a chat begun with the old codes, and the "hide learner details" copies, stay as they are', async () => {
    const old = 'Learner 01, LearnerZ001 and Learner 3 need help ([LRN 01], [LRN hidden]).';
    const { sent, res } = await ask(`${old} LearnerQX001 too.`, 'And Juan Dela Cruz?', { history: [{ role: 'assistant', content: old }] });
    expect(sent).toContain(old);
    expect(res).toBe(`${old} Juan Dela Cruz too.`);
  });

  it('names in encoded links', async () => {
    for (const s of ['https://x.com/Documents/Juan%20Dela%20Cruz.docx', 'https://x.com/find?q=Juan+Dela+Cruz&x=1', 'x.com/Dela%20Cruz%2C%20Juan', 'https://x.com/Ni%C3%B1o%20Jos%C3%A9%20Pe%C3%B1a', 'Juan%20Dela%20Cruz', '50%20 or 100% of a+b and 1 + 1']) {
      const { seen: o, back } = await echo(made(), { prompt: `See ${s} now` });
      expect(o.prompt).not.toMatch(/Cruz|Juan|Pe%/);
      expect(back[0]).toBe(`See ${s} now`);
    }
  });

  it('thousands of scrambled texts come back to the letter', async () => {
    let seed = 2026;
    const r = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const words = ['Juan', 'Dela', 'Cruz', 'DelaCruz', 'juan', 'dela', 'cruz', 'Maria', 'Ma', 'Clara', 'SANTOS', 'Peña', 'Niño', 'José', 'P', 'Jr', 'Surname', 'First name', 'gmail.com', 'https://x.com', 'docx', 'JP', 'juandelacruz', '136512340001', '136512070001M', 'Learner', 'Term 1', 'Z1', 'z 1.5', 'room Z001', 'LearnerZ002', '001', 'seat', 'Item 5', 'ItemQX001', 'QX1', 'qx-2', 'ZQ 3', 'XJ4', 'VQ_5', 'Juan%20Dela%20Cruz', 'Pe%C3%B1a'];
    const seps = [' ', ', ', '_', '-', '.', '/', '\n', ' | ', '\t', '\\n', '@', ':', '"', '(', ')', '  ', '\u2026', '7', '; ', '*', '\u2019s ', '//', '+', '%20'];
    for (let k = 0; k < 4000; k += 1) {
      const text = Array.from({ length: 2 + r(9) }, () => words[r(words.length)] + seps[r(seps.length)]).join('');
      const m = made();
      expect(m.unmask(m.mask(text))).toBe(text);
      expect(await m.guard(async ({ prompt }) => prompt)({ prompt: text })).toBe(text);
      expect(m.lost, text).toBe(0);
    }
  });
});
