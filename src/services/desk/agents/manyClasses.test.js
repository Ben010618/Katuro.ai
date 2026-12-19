/** One teacher, several subjects and sections: the right folder, the right lesson plan, room for every competency. */
import { describe, it, expect, beforeEach } from 'vitest';
import { applyAgentRules, classOf, classOfTestPath, folderInUse, latestLessonPath, lessonAsked } from './agentRules';
import { lessonFromParsed, lessonSkills } from './lessonHandoff';
import { cleanSkills } from '../agent/testTools';
import { useDeskStore } from '../../../store/deskStore';

const cls = (id, subject, grade, section) => ({ id, subject, grade, section, days: [1], start: '07:30', end: '08:20' });

describe('one class, one folder', () => {
  const classes = [cls('a', 'Araling Panlipunan', 'Grade 9', 'Molave'), cls('b', 'AP', 'Grade 9', 'Narra'), cls('m', 'Mathematics', 'Grade 8', 'Jade')];
  it('however the subject is written', () => {
    expect(classOf({ subject: 'AP', gradeLevel: 'Grade 9', section: 'Narra' }, classes)).toEqual({ subject: 'Araling Panlipunan', grade: '9', id: 'b' });
    expect(classOf({ subject: 'Math', gradeLevel: '8' }, classes)).toMatchObject({ subject: 'Mathematics', id: 'm' });
    expect(applyAgentRules('make_slides', { topic: 'x', subject: 'math', gradeLevel: 'Grade 8' }, { classes, home: true }).findLessonIn).toBe('2. Lesson Plans/Mathematics 8');
  });
  it('a folder already there keeps its name; another grade or subject never shares it', () => {
    const files = [{ path: '2. Lesson Plans/Math 8/a.docx' }, { path: '2. Lesson Plans/Science 8/b.docx' }];
    expect(folderInUse('2. Lesson Plans', 'Mathematics 8', files)).toBe('Math 8');
    expect(folderInUse('2. Lesson Plans', 'Mathematics 7', files)).toBe('Mathematics 7');
    expect(folderInUse('2. Lesson Plans', 'Mathematics 8', [...files, { path: '2. Lesson Plans/mathematics 8/c.docx' }])).toBe('Mathematics 8');
    expect(folderInUse('2. Lesson Plans', 'Grade 7 - Rizal - Science', files)).toBe('Grade 7 - Rizal - Science');
  });
});

describe('which lesson plan the slides and the test follow', () => {
  const W = '2. Lesson Plans/Science 7';
  const file = (name, lastModified) => ({ path: `${W}/Lesson Plan - Grade 7${name}.docx`, lastModified });
  const files = [file(' Rizal, Mabini - Science - Term 1 Week 5', 1), file(' Luna - Science - Term 1 Week 4', 2), file(' Rizal, Mabini - Science - Term 1 Week 6', 3), file(' Luna - Science - Term 1 Week 5', 4)];
  const classes = [cls('r', 'Science', 'Grade 7', 'Rizal'), cls('m', 'Science', 'Grade 7', 'Mabini'), cls('l', 'Science', 'Grade 7', 'Luna'), cls('a', 'Science', 'Grade 7', 'A')];
  const pick = (text) => latestLessonPath(files, W, lessonAsked(text, { subject: 'Science', gradeLevel: 'Grade 7' }, classes)).split(' - ').slice(1).join(' - ').replace('.docx', '');
  it('the week and the section the teacher says, else the newest', () => {
    expect(pick('Slides for Science 7')).toBe('Grade 7 Luna - Science - Term 1 Week 5');
    expect(pick('Slides for Science 7 week 5 Mabini')).toBe('Grade 7 Rizal, Mabini - Science - Term 1 Week 5');
    expect(pick('a quiz for Luna, week 4')).toBe('Grade 7 Luna - Science - Term 1 Week 4');
    expect(pick('Science 7 Rizal')).toBe('Grade 7 Rizal, Mabini - Science - Term 1 Week 6');
    expect(lessonAsked('make a quiz', { subject: 'Science', gradeLevel: '7' }, classes).section).toBe('');
    expect(lessonAsked('a quiz for grade 7-A', { subject: 'Science', gradeLevel: '7' }, classes).section).toBe('A');
  });
  it('every competency row of the plan is read, up to twelve', () => {
    const rows = [['', 'Session 1'], ['Learning Competency', Array.from({ length: 7 }, (_, i) => `• Read text number ${i + 1}`).join('\n')], ['Learning Competency (writing)', Array.from({ length: 7 }, (_, i) => `• Write text number ${i + 1}`).join('\n')]];
    const skills = lessonSkills(lessonFromParsed({ tables: [rows] }));
    expect([skills.length, skills[0], skills[7]]).toEqual([12, 'Read text number 1', 'Write text number 1']);
    expect(cleanSkills(skills, 12)).toHaveLength(12);
    expect(cleanSkills(skills)).toHaveLength(8);
  });
});

describe('My classes keeps what the teacher has', () => {
  beforeEach(() => useDeskStore.setState({ myClasses: [], lessonSequences: {}, classPace: {}, preparedLessons: {} }));
  const s = () => useDeskStore.getState();
  it('a 31st class is not taken in silence for another: nothing is changed', () => {
    for (let i = 0; i < 31; i += 1) s().saveClass(cls('', 'Science', 'Grade 7', `S${i}`));
    expect([s().myClasses.length, s().myClasses.at(-1).section]).toEqual([30, 'S29']);
    s().saveClass({ ...s().myClasses[0], section: 'New' });
    expect(s().myClasses[0].section).toBe('New');
  });
  it('a class\'s week goes with it; the weeks set for later Mondays give way; old choices are dropped', () => {
    s().saveClass(cls('x', 'Science', 'Grade 7', 'Rizal'));
    s().setClassPace(['x'], 'science|7', { anchor: { term: 'Term 1', week: 5, monday: '2026-07-20' } });
    s().setClassPace(['x'], 'science|7', { anchor: { term: 'Term 1', week: 3, monday: '2026-07-13' }, picks: { '2026-07-13': ['a'] } });
    s().setClassPace(['x'], 'science|7', { strands: { t1: 'Industrial Arts' }, picks: { '2026-09-14': ['b'] } });
    expect(s().classPace.x).toEqual({ for: 'science|7', anchors: [{ term: 'Term 1', week: 3, monday: '2026-07-13' }], strands: { t1: 'Industrial Arts' }, picks: { '2026-07-13': ['a'], '2026-09-14': ['b'] } });
    s().setPreparedLesson('week|2026-07-13|science|7|z', { status: 'ready' });
    s().setPreparedLesson('week|2026-09-14|science|7|z', { status: 'ready' });
    s().pruneAssistant(new Date(2026, 8, 16).getTime());
    expect([Object.keys(s().preparedLessons), Object.keys(s().classPace.x.picks), s().classPace.x.anchors.length]).toEqual([['week|2026-09-14|science|7|z'], ['2026-09-14'], 1]);
    s().setClassPace(['x'], 'english|7', { follow: 'guide' }); // another subject now
    expect(s().classPace.x).toEqual({ for: 'english|7', follow: 'guide', anchors: undefined, picks: {}, strands: {} });
    s().removeClass('x');
    expect(s().classPace).toEqual({});
  });
});

describe('never another week\'s lesson plan', () => {
  const W = '2. Lesson Plans/Science 7';
  const files = [{ path: `${W}/Lesson Plan - Grade 7 Rizal - Science - Term 1 Week 4.docx`, lastModified: 2 }, { path: `${W}/DLL_Science_7_Week_3.docx`, lastModified: 1 }];
  it('the week or term was said and no plan has it: none', () => {
    expect(latestLessonPath(files, W, { week: 5 })).toBe('');
    expect(latestLessonPath(files, W, { term: 'Term 2', week: 4 })).toBe('');
    expect(latestLessonPath(files, W, { term: 'Term 2' })).toBe('');
    expect(latestLessonPath(files, W, { term: 'Term 1', week: 3 })).toBe(files[1].path); // it names no term
    expect(latestLessonPath(files, W)).toBe(files[0].path);
  });
  it('a test of one grade of a multigrade class finds it by its folder\'s name', () => {
    const classes = [cls('mg', 'Science', 'Grade 5 and 6', 'Narra'), cls('x', 'Science', 'Grade 4', 'Narra')];
    expect(classOfTestPath('4. Tests/Test BubbleSheets/Grade 5 Narra - Science - Quiz 1/KaTuro bubble quiz.json', classes)).toMatchObject({ id: 'mg' });
    expect(classOfTestPath('4. Tests/Test BubbleSheets/Grade 4 Narra - Quiz 1/KaTuro bubble quiz.json', classes)).toMatchObject({ id: 'x' });
    expect(classOfTestPath('4. Tests/Test BubbleSheets/Grade 3 Narra - Quiz 1/KaTuro bubble quiz.json', classes)).toBeNull();
  });
});
