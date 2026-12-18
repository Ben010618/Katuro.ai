/**
 * electron/defaultFolders.cjs — the KaTuro home folder (Desktop\Katuro Teaching Assistant\Records + Lessons),
 * where it is chosen, moved, and what the Explorer may never rename or delete.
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

  it('a new install puts the main folders on the Desktop, in Katuro Teaching Assistant', () => {
    const env = fresh();
    const home = folders.ensureHomeFolder(folders.chooseHome(env));
    expect(home).toBe(path.join(env.desktopDir, 'Katuro Teaching Assistant'));
    // The teacher's folders and the robots' output folders, side by side.
    expect(fs.readdirSync(home).sort()).toEqual(['Checked Papers', 'Documents', 'Inbox', 'Intervention Plans', 'Lesson Plans', 'Lessons', 'Records', 'Score Sheets', 'Slides', 'Templates', 'Tests']);
    expect(fs.readdirSync(path.join(home, 'Records')).sort()).toEqual(['Learner Progress']);
    expect(fs.readdirSync(path.join(home, 'Lessons'))).toEqual([]);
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
    for (const n of ['Records', 'Lessons/Tests', 'Interventions']) fs.mkdirSync(path.join(legacy, n), { recursive: true });
    expect(folders.chooseHome(env)).toBe(path.join(env.desktopDir, 'Katuro Teaching Assistant'));
    expect(fs.existsSync(legacy)).toBe(false);
  });

  it('later runs keep the teacher\'s files and folders, and bring back a deleted main folder', () => {
    const env = fresh();
    const home = folders.ensureHomeFolder(folders.chooseHome(env));
    fs.writeFileSync(path.join(home, 'Records', 'Grade 7 - Rizal.xlsx'), 'class record');
    fs.mkdirSync(path.join(home, 'Seminars'));
    fs.rmSync(path.join(home, 'Lessons'), { recursive: true });

    folders.ensureHomeFolder(folders.chooseHome(env));

    expect(fs.readdirSync(home).sort()).toEqual(['Checked Papers', 'Documents', 'Inbox', 'Intervention Plans', 'Lesson Plans', 'Lessons', 'Records', 'Score Sheets', 'Seminars', 'Slides', 'Templates', 'Tests']);
    expect(fs.readFileSync(path.join(home, 'Records', 'Grade 7 - Rizal.xlsx'), 'utf-8')).toBe('class record');
  });

  it('moves the robots\' work from older versions into the output folders: nothing deleted, nothing overwritten', () => {
    const env = fresh();
    const home = folders.ensureHomeFolder(folders.chooseHome(env));
    const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true }); fs.writeFileSync(path.join(home, rel), text); };
    put('Lessons/Lesson Plan Maker/Science 7/DLL_-_Cells.docx', 'dll');
    put('Lessons/Test Maker/Grade 7 - Rizal - Science/Quiz 1/KaTuro bubble quiz.json', 'quiz');
    put('Lessons/Tests/Grade 7 - Rizal - Science/Quiz 1/KaTuro bubble quiz.json', 'older quiz');
    put('Lessons/Tests/Grade 7 - Rizal - Science/Quiz 1/Photos/Paper 1.jpg', 'older photo');
    put('Interventions/Grade 7 - Rizal - Science/Plan.docx', 'plan');
    put('Records/Test Checker/Item analysis.xlsx', 'analysis');
    put('Lessons/Week 1/My notes.docx', 'mine');

    folders.ensureHomeFolder(home);

    const read = (rel) => fs.readFileSync(path.join(home, rel), 'utf-8');
    expect(read('Lesson Plans/Science 7/DLL_-_Cells.docx')).toBe('dll');
    expect(read('Tests/Grade 7 - Rizal - Science/Quiz 1/KaTuro bubble quiz.json')).toBe('quiz');
    // A test with the same name moves whole under a free name: its key and photos are never mixed in.
    expect(read('Tests/Grade 7 - Rizal - Science/Quiz 1 (2)/KaTuro bubble quiz.json')).toBe('older quiz');
    expect(read('Tests/Grade 7 - Rizal - Science/Quiz 1 (2)/Photos/Paper 1.jpg')).toBe('older photo');
    expect(fs.existsSync(path.join(home, 'Tests/Grade 7 - Rizal - Science/Quiz 1/Photos'))).toBe(false);
    expect(read('Intervention Plans/Grade 7 - Rizal - Science/Plan.docx')).toBe('plan');
    expect(read('Checked Papers/Item analysis.xlsx')).toBe('analysis');
    // The old robot folders are gone once empty; the teacher's own files stay where they are.
    for (const old of ['Lessons/Lesson Plan Maker', 'Lessons/Test Maker', 'Lessons/Tests', 'Interventions', 'Records/Test Checker']) expect(fs.existsSync(path.join(home, old))).toBe(false);
    expect(read('Lessons/Week 1/My notes.docx')).toBe('mine');
  });

  it('knows the home folder from any other folder', () => {
    const env = fresh();
    const home = folders.chooseHome(env);
    expect(folders.isHomeFolder(home, home)).toBe(true);
    expect(folders.isHomeFolder(path.join(home, 'Records'), home)).toBe(false);
    expect(folders.isHomeFolder(path.join(env.desktopDir, 'Other'), home)).toBe(false);
  });

  it('moves the whole folder to a new place, with everything in it', async () => {
    const env = fresh();
    const home = folders.ensureHomeFolder(folders.chooseHome(env));
    fs.writeFileSync(path.join(home, 'Lessons', 'Week 1.pptx'), 'slides');
    const target = path.join(tmp, 'D-drive');
    fs.mkdirSync(target);
    const moved = await folders.moveHome(home, target);
    expect(moved).toBe(path.join(target, 'Katuro Teaching Assistant'));
    expect(fs.readFileSync(path.join(moved, 'Lessons', 'Week 1.pptx'), 'utf-8')).toBe('slides');
    expect(fs.existsSync(home)).toBe(false);
  });

  it('will not move into itself, onto the same place, or over another folder', async () => {
    const env = fresh();
    const home = folders.ensureHomeFolder(folders.chooseHome(env));
    await expect(folders.moveHome(home, path.join(home, 'Records'))).rejects.toMatchObject({ code: 'INSIDE' });
    await expect(folders.moveHome(home, env.desktopDir)).rejects.toMatchObject({ code: 'SAME' });
    const other = path.join(tmp, 'Other');
    fs.mkdirSync(path.join(other, 'Katuro Teaching Assistant'), { recursive: true });
    await expect(folders.moveHome(home, other)).rejects.toMatchObject({ code: 'EXISTS' });
    expect(fs.existsSync(path.join(home, 'Records'))).toBe(true);
  });
});

describe('Explorer rename and delete guard', () => {
  const home = path.resolve('/kt/Desktop/Katuro Teaching Assistant');
  const opts = { home, roots: [home] };

  it('never renames or deletes the home folder, Records, Lessons, the open folder, or a folder holding them', () => {
    expect(folders.isProtectedPath(home, opts)).toBe(true);
    expect(folders.isProtectedPath(path.join(home, 'Records'), opts)).toBe(true);
    expect(folders.isProtectedPath(path.join(home, 'Templates'), opts)).toBe(true);
    expect(folders.isProtectedPath(path.join(home, 'Inbox'), opts)).toBe(true);
    expect(folders.isProtectedPath(path.join(home, 'Records', 'Learner Progress'), opts)).toBe(true);
    expect(folders.isProtectedPath(path.join(home, 'Tests'), opts)).toBe(true); // a robot's output folder
    expect(folders.isProtectedPath(path.join(home, 'Tests', 'Grade 7'), opts)).toBe(false);
    expect(folders.isProtectedPath(path.join(home, 'lessons'), opts)).toBe(process.platform === 'win32');
    expect(folders.isProtectedPath(path.resolve('/kt/Desktop'), opts)).toBe(true);
    expect(folders.isProtectedPath(path.resolve('/kt/USB'), { home, roots: [path.resolve('/kt/USB')] })).toBe(true);
  });

  it('allows the teacher\'s own folders and files', () => {
    expect(folders.isProtectedPath(path.join(home, 'Seminars'), opts)).toBe(false);
    expect(folders.isProtectedPath(path.join(home, 'Records', 'Grade 7.xlsx'), opts)).toBe(false);
    expect(folders.isProtectedPath(path.join(home, 'Lessons', 'Week 1'), opts)).toBe(false);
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
  it('KaTuroDesk (Electron) and the window use the same main folders', async () => {
    const shared = await import('../src/services/desk/systemFolders.js');
    expect([...folders.MAIN_FOLDERS]).toEqual([...shared.MAIN_FOLDERS]);
    expect([...folders.SUB_FOLDERS]).toEqual([...shared.SUB_FOLDERS]);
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
});
