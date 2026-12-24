import { describe, expect, it } from 'vitest';
import type { Revision } from './model';
import { groupRevisions } from './revisionGroups';

const revision = (number: number, minute: number, editorName: string) => ({ id: `r${number}`, revision: number, title: 't', bodyJson: { type: 'doc' }, editorName, createdAt: new Date(Date.UTC(2026, 11, 24, 9, minute)).toISOString() }) as Revision;

describe('groupRevisions', () => {
  it('makes one entry of what one person saved within half an hour', () => {
    const groups = groupRevisions([revision(6, 70, 'Kim'), revision(5, 45, 'Kim'), revision(4, 31, 'Lee'), revision(3, 30, 'Kim'), revision(2, 10, 'Kim'), revision(1, 0, 'Kim')]);
    expect(groups.map(group => [group.current.revision, group.previous?.revision, group.count])).toEqual([[6, 4, 2], [4, 3, 1], [3, undefined, 3]]);
  });
  it('starts a new entry after half an hour of steady writing', () => {
    expect(groupRevisions([revision(3, 50, 'Kim'), revision(2, 25, 'Kim'), revision(1, 0, 'Kim')]).map(group => group.current.revision)).toEqual([3, 1]);
  });
});
