/**
 * electron/defaultFolders.cjs — the KaTuro home folder (Desktop\Katuro Teaching Assistant\1. Learning Materials …
 * 7. Intervention Plans), where it is chosen, moved, how the older folders move in, and what the
 * Explorer may never rename or delete.
 */
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const folders = require('../electron/defaultFolders.cjs');

describe('KaTuro home folder', () => {
  let tmp;
  afterEach(() => {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    tmp = null;
  });
  const fresh = () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-home-'));
    const desktopDir = path.join(tmp, 'Desktop');
    const documentsDir = path.join(tmp, 'Documents');
    fs.mkdirSync(desktopDir);
    fs.mkdirSync(documentsDir);
    return { desktopDir, documentsDir, settingsFile: path.join(tmp, 'userData', 'katuro-home.json') };
  };
  // The home folder's folders and files, without its move log.
  const topOf = (home) => fs.readdirSync(home).filter((n) => n !== folders.MOVES_FILE).sort();

  it('a new install puts the main folders on the Desktop, in Katuro Teaching Assistant', () => {
    const env = fresh();
    const home = folders.ensureHomeFolder(folders.chooseHome(env));
    expect(home).toBe(path.join(env.desktopDir, 'Katuro Teaching Assistant'));
    // The teaching workflow, 1 to 7, and KaTuro's folders inside.
    expect(topOf(home)).toEqual(['1. Learning Materials', '2. Lesson Plans', '3. Slides', '4. Tests', '5. Checked Papers', '6. Score Sheets', '7. Intervention Plans']);
    // Its move log marks it as done (nothing to move in a new folder).
    expect(folders.readMoveLog(home)).toEqual({ layout: 2, moves: [], left: [] });
    expect(fs.readdirSync(path.join(home, '1. Learning Materials')).sort()).toEqual(['Competency library', 'Learning Materials']);
    expect(fs.readdirSync(path.join(home, '2. Lesson Plans'))).toEqual(['Lessonplan templates']);
    expect(fs.readdirSync(path.join(home, '5. Checked Papers'))).toEqual(['Scans']);
    expect(fs.readdirSync(path.join(home, '6. Score Sheets'))).toEqual(['Class Record Template']);
    expect(fs.readdirSync(path.join(home, '7. Intervention Plans'))).toEqual(['Learner Progress']);
    expect(fs.readdirSync(path.join(home, '3. Slides'))).toEqual([]);
    // The choice is saved: the next start uses the same place.
    expect(JSON.parse(fs.readFileSync(env.settingsFile, 'utf-8')).path).toBe(home);
    expect(folders.chooseHome({ ...env, desktopDir: path.join(tmp, 'Elsewhere') })).toBe(home);
  });

  it('an older install with files in Documents\\KaTuro keeps using it', () => {
    const env = fresh();
    const legacy = path.join(env.documentsDir, 'KaTuro');
    fs.mkdirSync(path.join(legacy, 'Records'), { recursive: true });
    fs.writeFileSync(path.join(legacy, 'Records', 'Grade 7 - Rizal.xlsx'), 'class record');
    expect(folders.chooseHome(env)).toBe(legacy);
    expect(fs.existsSync(path.join(env.desktopDir, 'Katuro Teaching Assistant'))).toBe(false);
  });

  it('an empty old Documents\\KaTuro is tidied away and the Desktop folder is used', () => {
    const env = fresh();
    const legacy = path.join(env.documentsDir, 'KaTuro');
    // Folders older versions made are empty too.
    for (const n of ['Records/Learner Progress', 'Lessons/Tests', 'Interventions', 'Checked Papers/Scans/Sorted', 'Templates', '6. Score Sheets/Class Record Template']) fs.mkdirSync(path.join(legacy, n), { recursive: true });
    expect(folders.chooseHome(env)).toBe(path.join(env.desktopDir, 'Katuro Teaching Assistant'));
    expect(fs.existsSync(legacy)).toBe(false);
  });

  it('later runs keep the teacher\'s files and folders, and bring back a deleted main folder', () => {
    const env = fresh();
    const home = folders.ensureHomeFolder(folders.chooseHome(env));
    fs.writeFileSync(path.join(home, '6. Score Sheets', 'Grade 7 - Rizal - Science.xlsx'), 'class record');
    fs.mkdirSync(path.join(home, 'Seminars'));
    fs.rmSync(path.join(home, '3. Slides'), { recursive: true });

    folders.ensureHomeFolder(folders.chooseHome(env));

    expect(topOf(home)).toEqual([...['1. Learning Materials', '2. Lesson Plans', '3. Slides', '4. Tests', '5. Checked Papers', '6. Score Sheets', '7. Intervention Plans'], 'Seminars']);
    expect(fs.readFileSync(path.join(home, '6. Score Sheets', 'Grade 7 - Rizal - Science.xlsx'), 'utf-8')).toBe('class record');
  });

  it('puts the Class Record Template in its folder only when it is missing, and never over the teacher\'s', () => {
    const env = fresh();
    const home = folders.ensureHomeFolder(folders.chooseHome(env));
    const tpl = path.join(home, ...folders.CLASS_RECORD_TEMPLATE.split('/'));
    expect(folders.CLASS_RECORD_TEMPLATE).toBe('6. Score Sheets/Class Record Template/Class Record Template.xlsx');
    // The shipped workbook (a zip: "PK").
    expect(fs.readFileSync(tpl).subarray(0, 2).toString('latin1')).toBe('PK');
    fs.writeFileSync(tpl, 'the teacher changed it');
    folders.ensureHomeFolder(folders.chooseHome(env));
    expect(fs.readFileSync(tpl, 'utf-8')).toBe('the teacher changed it');
    fs.rmSync(tpl);
    folders.ensureHomeFolder(folders.chooseHome(env));
    expect(fs.existsSync(tpl)).toBe(true); // missing: made again
  });

  // Every file under `dir` → its text, by its path inside.
  const allFiles = (dir) => {
    const out = {};
    const walk = (d, rel) => {
      for (const it of fs.readdirSync(d, { withFileTypes: true })) {
        const r = rel ? `${rel}/${it.name}` : it.name;
        if (it.isDirectory()) walk(path.join(d, it.name), r);
        else if (r !== folders.MOVES_FILE && r !== folders.CLASS_RECORD_TEMPLATE) out[r] = fs.readFileSync(path.join(d, it.name), 'utf-8'); // the template: its own test
      }
    };
    walk(dir, '');
    return out;
  };

  it('moves the robots\' work from older versions into the numbered folders: nothing deleted, nothing overwritten', () => {
    const env = fresh();
    const home = folders.chooseHome(env);
    fs.mkdirSync(path.join(home, '4. Tests', 'Grade 7 - Rizal - Science', 'Quiz 1'), { recursive: true });
    const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true }); fs.writeFileSync(path.join(home, rel), text); };
    put('Lessons/Lesson Plan Maker/Science 7/DLL_-_Cells.docx', 'dll');
    put('4. Tests/Grade 7 - Rizal - Science/Quiz 1/KaTuro bubble quiz.json', 'quiz');
    put('Lessons/Tests/Grade 7 - Rizal - Science/Quiz 1/KaTuro bubble quiz.json', 'older quiz');
    put('Lessons/Tests/Grade 7 - Rizal - Science/Quiz 1/Photos/Paper 1.jpg', 'older photo');
    put('Lessons/PowerPoint Maker/Science 7/Cells.pptx', 'deck');
    put('Lessons/Doc Processing Head/Memo summary.docx', 'summary');
    put('Interventions/Grade 7 - Rizal - Science/Plan.docx', 'plan');
    put('Records/Test Checker/Item analysis.xlsx', 'analysis');
    put('Records/Test Encoder/Grade 7 - Rizal - Science/Scores.xlsx', 'scores');
    put('Records/Intervention Teacher/Grade 7 - Rizal - Science/Plan 2.docx', 'plan 2');

    folders.ensureHomeFolder(home);

    const read = (rel) => fs.readFileSync(path.join(home, rel), 'utf-8');
    expect(read('2. Lesson Plans/Science 7/DLL_-_Cells.docx')).toBe('dll');
    expect(read('4. Tests/Grade 7 - Rizal - Science/Quiz 1/KaTuro bubble quiz.json')).toBe('quiz');
    // A test with the same name moves whole under a free name: its key and photos are never mixed in.
    expect(read('4. Tests/Grade 7 - Rizal - Science/Quiz 1 (2)/KaTuro bubble quiz.json')).toBe('older quiz');
    expect(read('4. Tests/Grade 7 - Rizal - Science/Quiz 1 (2)/Photos/Paper 1.jpg')).toBe('older photo');
    expect(fs.existsSync(path.join(home, '4. Tests/Grade 7 - Rizal - Science/Quiz 1/Photos'))).toBe(false);
    expect(read('3. Slides/Science 7/Cells.pptx')).toBe('deck');
    expect(read('1. Learning Materials/Learning Materials/Memo summary.docx')).toBe('summary');
    expect(read('7. Intervention Plans/Grade 7 - Rizal - Science/Plan.docx')).toBe('plan');
    expect(read('7. Intervention Plans/Grade 7 - Rizal - Science/Plan 2.docx')).toBe('plan 2');
    expect(read('5. Checked Papers/Item analysis.xlsx')).toBe('analysis');
    expect(read('6. Score Sheets/Grade 7 - Rizal - Science/Scores.xlsx')).toBe('scores');
    // The older folders are gone once empty.
    for (const old of ['Lessons', 'Records', 'Interventions']) expect(fs.existsSync(path.join(home, old))).toBe(false);
  });

  it('moves the older folders into the numbered ones (1.35): every file kept, a name already taken gets " (2)"', () => {
    const env = fresh();
    const home = path.join(env.desktopDir, 'Katuro Teaching Assistant');
    const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true }); fs.writeFileSync(path.join(home, rel), text); };
    // A 1.34 KaTuro folder.
    put('Lessons/Week 1/Cells.pptx', 'lesson');
    put('Lessons/Phone Photos/Lesson materials/Board.jpg', 'board');
    put('Inbox/Division Memo 12.pdf', 'memo');
    put('Inbox/Scans/Page 1.jpg', 'scan');
    put('Documents/Science 7/Letter.docx', 'letter');
    put('Templates/School DLP.docx', 'template');
    put('Records/Grade 7 - Rizal - Science.xlsx', 'record');
    put('Records/Attendance/Grade 7 - Rizal - Science.xlsx', 'attendance');
    put('Records/Learner Progress/Grade 7 - Rizal - Science.json', 'log');
    put('Records/School Papers/IPCRF.docx', 'ipcrf');
    put('Lesson Plans/Science 7/DLP_Cells.docx', 'dlp');
    put('Slides/Science 7/Cells.pptx', 'slides');
    put('Tests/Grade 7 - Rizal - Science/Quiz 1/KaTuro bubble quiz.json', 'quiz');
    put('Checked Papers/Scans/Stack.pdf', 'stack');
    put('Checked Papers/Scans/Sorted/Old stack.pdf', 'sorted');
    put('Checked Papers/Scans/Not read/Page 3.jpg', 'not read');
    put('Score Sheets/Score Sheet Template.xlsx', 'old template');
    put('Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx', 'sheet');
    put('Intervention Plans/Grade 7 - Rizal - Science/Plan.docx', 'plan');
    put('Seminars/Day 1.docx', 'mine');
    // Already in the numbered folders: kept as they are; the moved file gets " (2)".
    put('6. Score Sheets/Grade 7 - Rizal - Science.xlsx', 'record made in 1.35');
    put('6. Score Sheets/Class Record Template/Score Sheet Template.xlsx', 'new template');
    const before = Object.values(allFiles(home)).sort();

    folders.ensureHomeFolder(home);

    const read = (rel) => fs.readFileSync(path.join(home, rel), 'utf-8');
    expect(read('1. Learning Materials/Learning Materials/Week 1/Cells.pptx')).toBe('lesson');
    expect(read('1. Learning Materials/Learning Materials/Phone Photos/Lesson materials/Board.jpg')).toBe('board');
    // The Inbox's files lie loose in 1. Learning Materials: the new inbox.
    expect(read('1. Learning Materials/Division Memo 12.pdf')).toBe('memo');
    expect(read('1. Learning Materials/Scans/Page 1.jpg')).toBe('scan');
    expect(read('1. Learning Materials/Learning Materials/Science 7/Letter.docx')).toBe('letter');
    expect(read('1. Learning Materials/School Papers/IPCRF.docx')).toBe('ipcrf');
    expect(read('2. Lesson Plans/Lessonplan templates/School DLP.docx')).toBe('template');
    expect(read('2. Lesson Plans/Science 7/DLP_Cells.docx')).toBe('dlp');
    expect(read('3. Slides/Science 7/Cells.pptx')).toBe('slides');
    expect(read('4. Tests/Grade 7 - Rizal - Science/Quiz 1/KaTuro bubble quiz.json')).toBe('quiz');
    expect(read('5. Checked Papers/Scans/Stack.pdf')).toBe('stack');
    expect(read('5. Checked Papers/Scans/Sorted/Old stack.pdf')).toBe('sorted');
    expect(read('5. Checked Papers/Scans/Not read/Page 3.jpg')).toBe('not read');
    expect(read('6. Score Sheets/Grade 7 - Rizal - Science.xlsx')).toBe('record made in 1.35');
    expect(read('6. Score Sheets/Grade 7 - Rizal - Science (2).xlsx')).toBe('record');
    expect(read('6. Score Sheets/Attendance/Grade 7 - Rizal - Science.xlsx')).toBe('attendance');
    expect(read('6. Score Sheets/Class Record Template/Score Sheet Template.xlsx')).toBe('new template');
    expect(read('6. Score Sheets/Class Record Template/Score Sheet Template (2).xlsx')).toBe('old template');
    expect(read('6. Score Sheets/Grade 10 - Dao - Science/Grade 10 - Dao Record Sheet.xlsx')).toBe('sheet');
    expect(read('7. Intervention Plans/Learner Progress/Grade 7 - Rizal - Science.json')).toBe('log');
    expect(read('7. Intervention Plans/Grade 7 - Rizal - Science/Plan.docx')).toBe('plan');
    expect(read('Seminars/Day 1.docx')).toBe('mine');
    // Nothing deleted: every file is still there; only the emptied older folders are gone.
    expect(Object.values(allFiles(home)).sort()).toEqual(before);
    expect(topOf(home)).toEqual(['1. Learning Materials', '2. Lesson Plans', '3. Slides', '4. Tests', '5. Checked Papers', '6. Score Sheets', '7. Intervention Plans', 'Seminars']);
    // The move log has every move with the name it got, " (2)" included.
    const log = folders.readMoveLog(home);
    expect(log.layout).toBe(2);
    expect(log.left).toEqual([]);
    expect(log.moves).toEqual(expect.arrayContaining([
      { from: 'Records/Grade 7 - Rizal - Science.xlsx', to: '6. Score Sheets/Grade 7 - Rizal - Science (2).xlsx' },
      { from: 'Score Sheets/Score Sheet Template.xlsx', to: '6. Score Sheets/Class Record Template/Score Sheet Template (2).xlsx' },
      { from: 'Templates/School DLP.docx', to: '2. Lesson Plans/Lessonplan templates/School DLP.docx' },
      { from: 'Inbox/Division Memo 12.pdf', to: '1. Learning Materials/Division Memo 12.pdf' },
    ]));
    // Safe to run again: nothing changes.
    folders.ensureHomeFolder(home);
    expect(Object.values(allFiles(home)).sort()).toEqual(before);
  });

  it('moves once per KaTuro folder: a Lessons, Tests or Templates folder the teacher makes later is their own and stays', () => {
    const env = fresh();
    const home = path.join(env.desktopDir, 'Katuro Teaching Assistant');
    fs.mkdirSync(path.join(home, 'Lessons'), { recursive: true });
    fs.writeFileSync(path.join(home, 'Lessons', 'Old.docx'), 'old');
    folders.ensureHomeFolder(home);
    expect(fs.readFileSync(path.join(home, '1. Learning Materials', 'Learning Materials', 'Old.docx'), 'utf-8')).toBe('old');
    for (const name of ['Lessons', 'Tests', 'Templates', 'Documents', 'Inbox', 'Slides']) {
      fs.mkdirSync(path.join(home, name), { recursive: true });
      fs.writeFileSync(path.join(home, name, 'Mine.docx'), name);
    }
    folders.ensureHomeFolder(home);
    folders.ensureHomeFolder(home);
    for (const name of ['Lessons', 'Tests', 'Templates', 'Documents', 'Inbox', 'Slides']) expect(fs.readFileSync(path.join(home, name, 'Mine.docx'), 'utf-8')).toBe(name);
    expect(folders.readMoveLog(home).moves).toEqual([{ from: 'Lessons/Old.docx', to: '1. Learning Materials/Learning Materials/Old.docx' }]);
  });

  it('a file open in another program stays in its older folder (moved on a later start)', () => {
    const env = fresh();
    const home = path.join(env.desktopDir, 'Katuro Teaching Assistant');
    fs.mkdirSync(path.join(home, 'Records'), { recursive: true });
    fs.writeFileSync(path.join(home, 'Records', 'Open.xlsx'), 'open');
    fs.writeFileSync(path.join(home, 'Records', 'Closed.xlsx'), 'closed');
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => { if (String(from).endsWith('Open.xlsx')) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return rename(from, to); };
    try {
      folders.ensureHomeFolder(home);
    } finally {
      fs.renameSync = rename;
    }
    expect(fs.readFileSync(path.join(home, 'Records', 'Open.xlsx'), 'utf-8')).toBe('open');
    expect(fs.readFileSync(path.join(home, '6. Score Sheets', 'Closed.xlsx'), 'utf-8')).toBe('closed');
    // The log keeps what was left; only that is tried again (a folder the teacher made since is not).
    expect(folders.readMoveLog(home).left).toEqual([{ from: 'Records/Open.xlsx', to: '6. Score Sheets/Open.xlsx', levels: 1 }]);
    fs.mkdirSync(path.join(home, 'Tests'));
    fs.writeFileSync(path.join(home, 'Tests', 'Mine.docx'), 'mine');
    // Meanwhile a file of that name was made: the moved one gets " (2)".
    fs.writeFileSync(path.join(home, '6. Score Sheets', 'Open.xlsx'), 'new');
    folders.ensureHomeFolder(home);
    expect(fs.readFileSync(path.join(home, '6. Score Sheets', 'Open (2).xlsx'), 'utf-8')).toBe('open');
    expect(fs.readFileSync(path.join(home, '6. Score Sheets', 'Open.xlsx'), 'utf-8')).toBe('new');
    expect(fs.existsSync(path.join(home, 'Records'))).toBe(false);
    expect(fs.readFileSync(path.join(home, 'Tests', 'Mine.docx'), 'utf-8')).toBe('mine');
    const log = folders.readMoveLog(home);
    expect(log.left).toEqual([]);
    expect(log.moves).toEqual([
      { from: 'Records/Closed.xlsx', to: '6. Score Sheets/Closed.xlsx' },
      { from: 'Records/Open.xlsx', to: '6. Score Sheets/Open (2).xlsx' },
    ]);
  });

  it('a folder left behind is merged on a later start, at its own level (no "G7 (2)" beside G7)', () => {
    const env = fresh();
    const home = path.join(env.desktopDir, 'Katuro Teaching Assistant');
    const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true }); fs.writeFileSync(path.join(home, rel), text); };
    put('Tests/G7/Quiz 2/KaTuro bubble quiz.json', 'quiz 2');
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => { if (String(from).endsWith(path.join('Tests', 'G7'))) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return rename(from, to); };
    try {
      folders.ensureHomeFolder(home);
    } finally {
      fs.renameSync = rename;
    }
    expect(folders.readMoveLog(home).left).toEqual([{ from: 'Tests/G7', to: '4. Tests/G7', levels: 1 }]);
    // Meanwhile the Test Maker made 4. Tests/G7.
    put('4. Tests/G7/Quiz 1/KaTuro bubble quiz.json', 'quiz 1');
    folders.ensureHomeFolder(home);
    expect(fs.readdirSync(path.join(home, '4. Tests')).sort()).toEqual(['Answer Keys', 'G7', 'TOS', 'Test BubbleSheets', 'Test Questions']);
    expect(fs.readdirSync(path.join(home, '4. Tests', 'G7')).sort()).toEqual(['Quiz 1', 'Quiz 2']);
    expect(fs.readFileSync(path.join(home, '4. Tests/G7/Quiz 2/KaTuro bubble quiz.json'), 'utf-8')).toBe('quiz 2');
    expect(fs.existsSync(path.join(home, 'Tests'))).toBe(false);
    expect(folders.readMoveLog(home)).toMatchObject({ left: [], moves: [{ from: 'Tests/G7/Quiz 2', to: '4. Tests/G7/Quiz 2' }] });
  });

  it('an older folder that could not be read is tried again (merged) on a later start', () => {
    const env = fresh();
    const home = path.join(env.desktopDir, 'Katuro Teaching Assistant');
    fs.mkdirSync(path.join(home, 'Records', 'SY 2025'), { recursive: true });
    fs.writeFileSync(path.join(home, 'Records', 'SY 2025', 'G7.xlsx'), 'record');
    const readdir = fs.readdirSync;
    fs.readdirSync = (p, ...rest) => { if (String(p).endsWith(`${path.sep}Records`)) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return readdir(p, ...rest); };
    try {
      folders.ensureHomeFolder(home);
    } finally {
      fs.readdirSync = readdir;
    }
    expect(folders.readMoveLog(home).left).toEqual([{ from: 'Records', to: '6. Score Sheets', levels: 2 }]);
    folders.ensureHomeFolder(home);
    expect(fs.readFileSync(path.join(home, '6. Score Sheets', 'SY 2025', 'G7.xlsx'), 'utf-8')).toBe('record');
    expect(fs.existsSync(path.join(home, 'Records'))).toBe(false);
    expect(fs.existsSync(path.join(home, '6. Score Sheets', 'Class Record Template'))).toBe(true);
    expect(folders.readMoveLog(home).left).toEqual([]);
  });

  it('the names a move gave are kept when the last write of the log fails: the next start finishes and keeps them', () => {
    const env = fresh();
    const home = path.join(env.desktopDir, 'Katuro Teaching Assistant');
    const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true }); fs.writeFileSync(path.join(home, rel), text); };
    put('Records/G7.xlsx', 'old');
    put('6. Score Sheets/G7.xlsx', 'new');
    const write = fs.writeFileSync;
    fs.writeFileSync = (p, data, ...rest) => { if (String(p).endsWith(folders.MOVES_FILE) && String(data).includes('"layout":2')) throw Object.assign(new Error('full'), { code: 'ENOSPC' }); return write(p, data, ...rest); };
    try {
      folders.ensureHomeFolder(home);
    } finally {
      fs.writeFileSync = write;
    }
    // Not marked done, but the move is written.
    expect(folders.readMoveLog(home)).toMatchObject({ layout: 1, moves: [{ from: 'Records/G7.xlsx', to: '6. Score Sheets/G7 (2).xlsx' }] });
    put('Records/Later.xlsx', 'later');
    folders.ensureHomeFolder(home);
    expect(folders.readMoveLog(home)).toEqual({ layout: 2, left: [], moves: [
      { from: 'Records/G7.xlsx', to: '6. Score Sheets/G7 (2).xlsx' },
      { from: 'Records/Later.xlsx', to: '6. Score Sheets/Later.xlsx' },
    ] });
  });

  it('knows where an older path is now', () => {
    expect(folders.newPathOf('Records/Grade 7 - Rizal - Science.xlsx')).toBe('6. Score Sheets/Grade 7 - Rizal - Science.xlsx');
    expect(folders.newPathOf('records\\Learner Progress\\G7.json')).toBe('7. Intervention Plans/Learner Progress/G7.json');
    expect(folders.newPathOf('Lessons/Tests/G7/Quiz 1/KaTuro bubble quiz.json')).toBe('4. Tests/G7/Quiz 1/KaTuro bubble quiz.json');
    expect(folders.newPathOf('Templates')).toBe('2. Lesson Plans/Lessonplan templates');
    expect(folders.newPathOf('Score Sheets/Score Sheet Template.xlsx')).toBe('6. Score Sheets/Class Record Template/Score Sheet Template.xlsx');
    expect(folders.newPathOf('Lessonsplan.docx')).toBe('Lessonsplan.docx');
    expect(folders.newPathOf('3. Slides/Science 7/Cells.pptx')).toBe('3. Slides/Science 7/Cells.pptx');
    expect(folders.newPathOf('Seminars/Records/x.docx')).toBe('Seminars/Records/x.docx');
  });

  it('knows the home folder from any other folder', () => {
    const env = fresh();
    const home = folders.chooseHome(env);
    expect(folders.isHomeFolder(home, home)).toBe(true);
    expect(folders.isHomeFolder(path.join(home, '6. Score Sheets'), home)).toBe(false);
    expect(folders.isHomeFolder(path.join(env.desktopDir, 'Other'), home)).toBe(false);
  });

  it('moves the whole folder to a new place, with everything in it', async () => {
    const env = fresh();
    const home = folders.ensureHomeFolder(folders.chooseHome(env));
    fs.writeFileSync(path.join(home, '3. Slides', 'Week 1.pptx'), 'slides');
    const target = path.join(tmp, 'D-drive');
    fs.mkdirSync(target);
    const moved = await folders.moveHome(home, target);
    expect(moved).toBe(path.join(target, 'Katuro Teaching Assistant'));
    expect(fs.readFileSync(path.join(moved, '3. Slides', 'Week 1.pptx'), 'utf-8')).toBe('slides');
    expect(fs.existsSync(home)).toBe(false);
  });

  it('will not move into itself, onto the same place, or over another folder', async () => {
    const env = fresh();
    const home = folders.ensureHomeFolder(folders.chooseHome(env));
    await expect(folders.moveHome(home, path.join(home, '6. Score Sheets'))).rejects.toMatchObject({ code: 'INSIDE' });
    await expect(folders.moveHome(home, env.desktopDir)).rejects.toMatchObject({ code: 'SAME' });
    const other = path.join(tmp, 'Other');
    fs.mkdirSync(path.join(other, 'Katuro Teaching Assistant'), { recursive: true });
    await expect(folders.moveHome(home, other)).rejects.toMatchObject({ code: 'EXISTS' });
    expect(fs.existsSync(path.join(home, '6. Score Sheets'))).toBe(true);
  });
});

describe('Explorer rename and delete guard', () => {
  const home = path.resolve('/kt/Desktop/Katuro Teaching Assistant');
  const opts = { home, roots: [home] };

  it('never renames or deletes the home folder, the numbered folders and KaTuro\'s folders in them, the open folder, or a folder holding them', () => {
    expect(folders.isProtectedPath(home, opts)).toBe(true);
    for (const name of ['1. Learning Materials', '2. Lesson Plans', '3. Slides', '4. Tests', '5. Checked Papers', '6. Score Sheets', '7. Intervention Plans']) expect(folders.isProtectedPath(path.join(home, name), opts)).toBe(true);
    for (const name of ['1. Learning Materials/Competency library', '1. Learning Materials/Learning Materials', '2. Lesson Plans/Lessonplan templates', '5. Checked Papers/Scans', '6. Score Sheets/Class Record Template', '7. Intervention Plans/Learner Progress']) {
      expect(folders.isProtectedPath(path.join(home, ...name.split('/')), opts)).toBe(true);
    }
    expect(folders.isProtectedPath(path.join(home, '4. Tests', 'Grade 7'), opts)).toBe(false);
    expect(folders.isProtectedPath(path.join(home, 'Records'), opts)).toBe(false); // an older folder: no longer KaTuro's
    expect(folders.isProtectedPath(path.join(home, '1. learning materials'), opts)).toBe(process.platform === 'win32');
    expect(folders.isProtectedPath(path.resolve('/kt/Desktop'), opts)).toBe(true);
    expect(folders.isProtectedPath(path.resolve('/kt/USB'), { home, roots: [path.resolve('/kt/USB')] })).toBe(true);
  });

  it('allows the teacher\'s own folders and files', () => {
    expect(folders.isProtectedPath(path.join(home, 'Seminars'), opts)).toBe(false);
    expect(folders.isProtectedPath(path.join(home, '6. Score Sheets', 'Grade 7.xlsx'), opts)).toBe(false);
    expect(folders.isProtectedPath(path.join(home, '1. Learning Materials', 'Learning Materials', 'Week 1'), opts)).toBe(false);
  });

  it('accepts only names Windows allows', () => {
    expect(folders.cleanName('  Week 2  ')).toBe('Week 2');
    for (const bad of ['', '.', '..', 'a/b', 'a\\b', 'what?', 'x:y', 'name.', 'CON', 'nul.txt', 'a'.repeat(201)]) {
      expect(() => folders.cleanName(bad)).toThrow();
    }
  });
});

describe('Where the KaTuro folder may move', () => {
  const access = require('../electron/phoneAccess.cjs');
  const shared = [{ name: 'School', path: path.resolve('/kt/D/School') }];
  const guard = { shared, protectedPaths: [path.resolve('/kt/AppData/KaTuroDesk')], systemPaths: [path.resolve('/kt/Windows')] };

  it('not inside or around a folder phones already see, KaTuroDesk\'s own files, or Windows', () => {
    expect(access.homePlaceProblem(path.resolve('/kt/D/School/Katuro Teaching Assistant'), guard)).toMatch(/School/);
    expect(access.homePlaceProblem(path.resolve('/kt/AppData/KaTuroDesk/Katuro Teaching Assistant'), guard)).toMatch(/own files/);
    expect(access.homePlaceProblem(path.resolve('/kt/Windows/Katuro Teaching Assistant'), guard)).toMatch(/Windows/);
  });

  it('anywhere else is fine', () => {
    expect(access.homePlaceProblem(path.resolve('/kt/D/Teaching/Katuro Teaching Assistant'), guard)).toBeNull();
  });
});

describe('KaTuro folder lists', () => {
  it('KaTuroDesk (Electron) and the window use the same main folders and the same moves', async () => {
    const shared = await import('../src/services/desk/systemFolders.js');
    const numbered = await import('../src/services/desk/katuroFolders.js');
    expect([...folders.MAIN_FOLDERS]).toEqual([...shared.MAIN_FOLDERS]);
    expect([...folders.SUB_FOLDERS]).toEqual([...shared.SUB_FOLDERS]);
    expect(folders.MOVES.map((m) => [...m])).toEqual(numbered.MOVES.map((m) => [...m]));
    for (const p of ['Records/A.xlsx', 'lessons/Week 1/x.pdf', 'Inbox/m.pdf', 'Checked Papers/Scans/s.pdf', 'Seminars/x.docx']) expect(folders.newPathOf(p)).toBe(numbered.newPathOf(p));
  });

  it('each robot saves in its numbered folder', async () => {
    const { ROBOT_FOLDERS } = await import('../src/services/desk/agents/roster.js');
    expect(ROBOT_FOLDERS).toEqual(['1. Learning Materials/Learning Materials', '2. Lesson Plans', '3. Slides', '4. Tests', '5. Checked Papers', '6. Score Sheets', '7. Intervention Plans']);
    for (const f of ROBOT_FOLDERS) expect([...folders.MAIN_FOLDERS, ...folders.SUB_FOLDERS]).toContain(f);
  });
});

describe('Phone levels of the robots\' output folders', () => {
  const access = require('../electron/phoneAccess.cjs');

  it('follow Records or Lessons until set on their own', () => {
    const phone = { access: { 'home:records': 'hidden', 'home:lessons': 'view' } };
    for (const name of ['Checked Papers', 'Score Sheets', 'Intervention Plans']) expect(access.levelFor(phone, access.homeKey(name))).toBe('hidden');
    for (const name of ['Lesson Plans', 'Slides', 'Tests', 'Documents']) expect(access.levelFor(phone, access.homeKey(name))).toBe('view');
    expect(access.levelFor({ access: { 'home:records': 'hidden', 'home:score sheets': 'view' } }, 'home:score sheets')).toBe('view');
    // Nothing set: learners' work is view only, tests and lessons may be added to.
    expect(access.levelFor({}, 'home:checked papers')).toBe('view');
    expect(access.levelFor({}, 'home:tests')).toBe('add');
  });

  it('the numbered folders (1.35): learners\' records view by default, and a level the teacher set for an older folder follows its files', () => {
    const key = (n) => access.homeKey(n);
    // Nothing set: materials, plans, slides and tests may be added to; learners' records are view only.
    expect(access.levelFor({}, key('1. Learning Materials'))).toBe('add');
    // School Papers (Records' memos and letters before 1.35) follows Records: a teacher who hid Records keeps them hidden.
    const papers = key('1. Learning Materials/School Papers');
    expect(access.levelFor({}, papers)).toBe('view');
    expect(access.levelFor({ access: { 'home:records': 'hidden' } }, papers)).toBe('hidden');
    expect(access.levelFor({ access: { 'home:records': 'hidden', [papers]: 'add' } }, papers)).toBe('add');
    expect(access.levelFor({}, key('2. Lesson Plans'))).toBe('add');
    expect(access.levelFor({}, key('3. Slides'))).toBe('add');
    expect(access.levelFor({}, key('4. Tests'))).toBe('add');
    // The scanner sends its reviewed batches into 5. Checked Papers: add, unless the teacher set it.
    expect(access.levelFor({}, key('5. Checked Papers'))).toBe('add');
    expect(access.levelFor({ access: { 'home:5. checked papers': 'view' } }, key('5. Checked Papers'))).toBe('view');
    expect(access.levelFor({ access: { 'home:checked papers': 'view' } }, key('5. Checked Papers'))).toBe('view');
    expect(access.levelFor({ access: { 'home:records': 'view' } }, key('5. Checked Papers'))).toBe('view'); // Records set: a choice
    expect(access.levelFor({ access: { 'home:records': 'full' } }, key('5. Checked Papers'))).not.toBe('hidden');
    expect(access.levelFor({}, key('6. Score Sheets'))).toBe('view');
    expect(access.levelFor({}, key('7. Intervention Plans'))).toBe('view');
    // Records hidden → the class records (6. Score Sheets) and the learner progress (7. Intervention Plans) stay hidden.
    const hidden = { access: { 'home:records': 'hidden' } };
    expect(access.levelFor(hidden, key('6. Score Sheets'))).toBe('hidden');
    expect(access.levelFor(hidden, key('7. Intervention Plans'))).toBe('hidden');
    expect(access.levelFor(hidden, key('5. Checked Papers'))).toBe('hidden'); // followed Records before too
    // A level set for an older folder: its numbered folder gets it (the lowest when two folders were merged).
    expect(access.levelFor({ access: { 'home:lessons': 'full' } }, key('1. Learning Materials'))).toBe('add'); // Inbox and Documents add
    expect(access.levelFor({ access: { 'home:lessons': 'view' } }, key('1. Learning Materials'))).toBe('view');
    expect(access.levelFor({ access: { 'home:tests': 'full' } }, key('4. Tests'))).toBe('full');
    expect(access.levelFor({ access: { 'home:slides': 'hidden' } }, key('3. Slides'))).toBe('hidden');
    expect(access.levelFor({ access: { 'home:records': 'full', 'home:score sheets': 'add' } }, key('6. Score Sheets'))).toBe('add');
    // Set on its own: its own level wins.
    expect(access.levelFor({ access: { 'home:records': 'hidden', 'home:6. score sheets': 'view' } }, key('6. Score Sheets'))).toBe('view');
  });
});
