import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function fileShareStore(directory) {
  return {
    async put(id, bytes) {
      await mkdir(directory, { recursive: true });
      await writeFile(join(directory, id), bytes, { flag: 'wx' });
    },
    async get(id) {
      try { return await readFile(join(directory, id)); }
      catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    },
  };
}
