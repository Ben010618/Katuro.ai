import { ROBOT_FOLDERS } from './agents/roster.js';

/** KaTuroDesk's own folders inside the teacher's folder (backups and outputs), left out of lists and watches. */
export const SYSTEM_DIRS = /(^|\/)(KaTuro Backups|KaTuro Outputs)(\/|$)/i;

/**
 * The KaTuro folder's main folders (made on every start, never renamed or deleted from KaTuroDesk)
 * and KaTuro's own folders inside them. The same lists as electron/defaultFolders.cjs.
 */
export const MAIN_FOLDERS = Object.freeze(['Records', 'Lessons', 'Templates', 'Inbox']);
// Each robot's own folder (roster.ROBOT_FOLDERS; electron/defaultFolders.cjs makes the same ones).
export const SUB_FOLDERS = Object.freeze(['Records/Learner Progress', ...ROBOT_FOLDERS]);
