import { symlinkSync } from 'node:fs';

// Windows can create directory junctions without the developer-mode or
// administrator privilege required for ordinary symbolic links. Node reports
// those junctions as symbolic links through lstat, which is the behavior the
// path-guard tests need to exercise.
export function createDirectoryLink(target, link) {
  symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
}
