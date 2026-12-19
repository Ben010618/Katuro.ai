import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import WeekPlans, { Row } from './WeekPlans';
import { planWeek } from '../../../services/desk/teaching/weekPlans';
import { useDeskStore } from '../../../store/deskStore';

const entry = (subject, grade, weeks, text) => ({ id: text, subject, grade, term: 'Term 1', weeks, code: '', text });
const PATH = '1. Learning Materials/Competency library/Guide.docx';
const files = [{ path: PATH, lastModified: 1, size: 1 }];
const lib = { files: { [PATH]: { mtime: 1, size: 1, status: 'confirmed', entries: [entry('Science', '7', [5], 'Explain how salt dissolves'), entry('Science', '7', [6], 'Separate mixtures'), entry('English', '9', [], 'Write a short story')] } } };
const all = [1, 2, 3, 4, 5];

describe("this week's lesson plans", () => {
  afterEach(() => vi.useRealTimers());
  const html = (state = {}, date = new Date(2026, 6, 14, 9)) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(date);
    Object.assign(useDeskStore.getInitialState(), {
      myClasses: [{ id: 'a', subject: 'Science', grade: 'Grade 7', section: 'Rizal', days: all, start: '07:30', end: '08:20' }, { id: 'b', subject: 'Science', grade: 'Grade 7', section: 'Mabini', days: all, start: '08:30', end: '09:20' }, { id: 'c', subject: 'English', grade: 'Grade 9', section: 'Narra', days: [], start: '', end: '' }],
      weekRun: null, preparedLessons: {}, ...state,
    });
    return renderToStaticMarkup(<WeekPlans library={{ lib, files, save: () => {} }} onStart={() => {}} />);
  };
  it('one row per lesson plan with its sections, what is missing, and one button for all', () => {
    const out = html();
    expect(out).toContain('Science 7 · Rizal, Mabini');
    expect(out).toContain('Term 1 Week 5 · 1 competency · 5 sessions');
    expect(out).toContain('Not made yet');
    expect(out).toMatch(/English 9 · Narra[\s\S]*Set the weeks once/);
    expect(out).toContain('>Make the lesson plan<');
    expect(out).toMatch(/aria-pressed="true"[^>]*>This week \(Jul 13 to Jul 17\)/);
  });
  it('a multigrade class says which of its grades needs something', () => {
    const out = html({ myClasses: [{ id: 'mg', subject: 'Science', grade: 'Grade 5 and 6', section: 'Rizal', days: all, start: '07:30', end: '08:20' }] });
    expect(out).toMatch(/Science 5 and 6 · Rizal[\s\S]*Grade 5: No guide yet/);
  });
  it('never says all are made while a class still waits for something', () => {
    const out = html({ myClasses: [{ id: 'c', subject: 'English', grade: 'Grade 9', section: 'Narra', days: [], start: '', end: '' }] });
    expect(out).not.toContain('All are made');
    expect(out).toContain('Nothing to make now');
  });
  it('on a weekend it shows the week that comes; while it works it says how far it is and can be stopped', () => {
    const out = html({ weekRun: { total: 3, done: 1, failed: 0, now: 'x', queued: ['y'], paused: '', finished: false } }, new Date(2026, 6, 12, 9));
    expect(out).toMatch(/aria-pressed="true"[^>]*>Next week \(Jul 13 to Jul 17\)/);
    expect(out).toContain('1 of 3 done');
    expect(out).toContain('Stop');
    expect(html({ weekRun: { total: 3, done: 1, failed: 0, now: '', queued: ['x', 'y'], paused: 'No internet.', finished: false } })).toMatch(/Paused: No internet\. 2 left\.[\s\S]*Go on \(2\)/);
  });
});

describe('one row, open', () => {
  const cls = (id, subject, grade, section) => ({ id, subject, grade, section, days: all, start: '07:30', end: '08:20' });
  const act = { follows: () => false, options: () => [] };
  const open = (classes, entries, more = {}) => {
    const guide = { files: { [PATH]: { mtime: 1, size: 1, status: 'confirmed', entries } } };
    return renderToStaticMarkup(<>{planWeek(classes, '2026-07-13', { lib: guide, files, ...more }).map((r) => <Row key={r.key} row={r} monday="2026-07-13" act={act} start />)}</>);
  };
  const both = [cls('a', 'TLE', 'Grade 8', 'A'), cls('b', 'TLE', 'Grade 8', 'B')];
  const tle = [{ ...entry('TLE', '8', [5], 'Cook rice'), topic: 'Cookery' }, { ...entry('TLE', '8', [5], 'Make a box'), topic: 'Industrial Arts' }];
  it('a shared row can be changed for one section; the strand is shown and can be changed', () => {
    const ask = open(both, tle);
    expect(ask).toMatch(/all of them[\s\S]*>A<[\s\S]*>B</);
    expect(ask).toContain('Which does each class take?');
    const key = planWeek(both, '2026-07-13', { lib: { files: { [PATH]: { mtime: 1, size: 1, status: 'confirmed', entries: tle } } }, files })[0].takes[0].key;
    const out = open(both, tle, { classPace: { a: { for: 'tle|8', strands: { [key]: 'Cookery' } }, b: { for: 'tle|8', strands: { [key]: 'Cookery' } } } });
    expect(out).toContain('Term 1 Week 5 · Cookery · 1 competency');
    expect(out).toContain('Change strand');
  });
  it('an own list with nothing for the week says so; a file known by its name only is not handed on', () => {
    const sci = [cls('a', 'Science', 'Grade 7', 'Rizal')];
    const guide = [entry('Science', '7', [5], 'Explain how salt dissolves'), entry('Science', '7', [6], 'Separate mixtures')];
    expect(open(sci, guide, { sequences: { a: { items: [{ text: 'Separate mixtures', sessions: 1 }], startDate: '2026-07-06', startIndex: 0, startSession: 0 } } })).toContain('Your own list has nothing for this week, so this follows your guide.');
    const path = '2. Lesson Plans/Science 7/Lesson Plan - Grade 7 Rizal - Science - Term 1 Week 5.docx';
    const there = { files: [...files, { path, lastModified: new Date('2026-07-10').getTime(), size: 1 }] };
    expect(open(sci, guide, there)).toContain('Make slides');
    const out = open(sci, guide, { ...there, classPace: { a: { for: 'science|7', picks: { '2026-07-13': ['Separate mixtures'] } } } });
    expect(out).toContain('Please check its file');
    expect(out).not.toMatch(/Make slides|Make a test/);
  });
});
