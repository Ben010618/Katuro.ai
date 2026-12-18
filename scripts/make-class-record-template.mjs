// Makes electron/assets/Class Record Template.xlsx, the DepEd class record (DO 015 s.2026) that
// KaTuroDesk puts in 6. Score Sheets › Class Record Template when it is missing (defaultFolders.cjs).
// Run after changing src/services/desk/generators/classRecordTemplate.js (a test checks they match):
//   node scripts/make-class-record-template.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildClassRecordTemplate } from '../src/services/desk/generators/classRecordTemplate.js';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'electron', 'assets', 'Class Record Template.xlsx');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, await buildClassRecordTemplate());
console.log(`Made ${path.relative(process.cwd(), out)}`);
