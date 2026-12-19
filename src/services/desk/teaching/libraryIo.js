/** libraryIo.js: the Competency library's file on the open KaTuro folder, for competencyLibrary.js. */
import { fileExists, readFileBytes, writeFileToDirectory } from '../../localFileSystem.js';

export const libraryIo = (handle) => ({
  exists: (p) => fileExists(handle, p),
  readText: async (p) => new TextDecoder().decode(await readFileBytes(handle, p)),
  writeText: (p, text) => writeFileToDirectory(handle, p, text, 'application/json', { overwrite: true }),
});
