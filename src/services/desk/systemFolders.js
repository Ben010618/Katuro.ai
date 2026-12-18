import { NUMBERED_FOLDERS, NUMBERED_SUB_FOLDERS } from './katuroFolders.js';

/** KaTuroDesk's own folders inside the teacher's folder (backups and outputs), left out of lists and watches. */
export const SYSTEM_DIRS = /(^|\/)(KaTuro Backups|KaTuro Outputs)(\/|$)/i;

/**
 * The KaTuro folder's main folders (made on every start, never renamed or deleted from KaTuroDesk):
 * the teaching workflow 1 to 7 (katuroFolders.js), each holding its robot's work, and KaTuro's own
 * folders inside them. The same lists as electron/defaultFolders.cjs.
 */
export const MAIN_FOLDERS = NUMBERED_FOLDERS;
export const SUB_FOLDERS = NUMBERED_SUB_FOLDERS;
