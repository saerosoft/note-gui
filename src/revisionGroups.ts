import type { Revision } from './model';

export interface RevisionGroup {
  /** How the note stood at the end of this piece of work. */
  current: Revision;
  /** What stood there before it; missing for the first version, or while older versions are not loaded. */
  previous?: Revision;
  count: number;
}

const SITTING = 30 * 60_000;

/** Automatic saving writes many versions; what one person saved within half an hour counts as one. Newest first. */
export function groupRevisions(revisions: Revision[]): RevisionGroup[] {
  const groups: RevisionGroup[] = [];
  for (const revision of revisions) {
    const group = groups.at(-1);
    if (group && group.current.editorName === revision.editorName && Date.parse(group.current.createdAt) - Date.parse(revision.createdAt) <= SITTING) { group.count++; continue; }
    if (group) group.previous = revision;
    groups.push({ current: revision, count: 1 });
  }
  return groups;
}
