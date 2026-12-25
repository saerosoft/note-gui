import type { JSONContent } from '@tiptap/core';

export type Visibility = 'SPACE' | 'PRIVATE' | 'ADMINISTRATORS';
export type KnowledgeBodyOrigin = 'HUMAN' | 'LEGACY_UNCLASSIFIED';
export interface Note {
  id: string; spaceId: string; title: string; revision: number; bodyJson: JSONContent; bodyOrigin?: KnowledgeBodyOrigin;
  presentation?: NotePresentation;
  visibility: Visibility; canEdit: boolean; parentId: string | null;
  /** When the text was last changed, and by whom. */
  updatedAt?: string; editorName?: string | null;
}
export interface TreeNote {
  id: string; title: string; parentId: string | null; hasChildren: boolean; revision: number;
  /** Optional host-owned note icon (for example an emoji) shown instead of the default page icon. */
  icon?: string;
  /** Optional CSS colour for the row icon. */
  iconColor?: string;
}
export interface Page<T> { items: T[]; nextCursor: string | null }
export interface Space { id: string; name: string; accessEpoch: number; myRole: 'OWNER' | 'EDITOR' | 'VIEWER' }
export interface NoteSummary {
  id: string;
  title: string;
  /** Optional parent folder title shown beside or under the note title in pickers. */
  folder?: string;
  /** Optional host-owned note icon (for example an emoji) shown instead of the default page icon. */
  icon?: string;
  /** Optional CSS colour for the row icon. */
  iconColor?: string;
}
export interface RelationTargetPage extends Page<NoteSummary> { noteId: string; total: number }
export interface NotePresentation { bodyOrigin?: KnowledgeBodyOrigin }
export interface Revision { id: string; revision: number; title: string; createdAt: string; bodyJson: JSONContent; editorName?: string | null; bodyOrigin?: KnowledgeBodyOrigin; presentation?: NotePresentation }
export interface Comment { id: string; body: string; createdAt: string; authorName: string }
export interface CommentPage extends Page<Comment> { total?: number }
export type PropertyValue = { id?: string; key: string; valueType: 'TEXT' | 'NUMBER' | 'BOOLEAN' | 'DATE'; value: string };
export type RelationPredicate = 'DERIVED_FROM' | 'SUPPORTS' | 'SUPERSEDES' | 'RELATED_TO';
export type RelationKind = 'RECORDED' | 'INFERRED' | 'UNCERTAIN';
export type RelationReviewState = 'PROPOSED' | 'ACCEPTED' | 'REJECTED';
export interface Relation {
  id: string; targetNoteId: string; title: string; predicate: RelationPredicate; legacyPredicate: string | null; kind: RelationKind;
  reviewState: RelationReviewState; revision: number; validFrom: string | null; validTo: string | null; evidenceCount: number; provenance: string;
  actorLabel: string | null; direction: 'OUTGOING' | 'INCOMING'; createdAt?: string;
}
export interface RelationEvidence {
  id: string; sourceRevisionId: string; sourceRevision: number; spaceId: string; sourceTitle: string;
  locator: string; excerpt: string; excerptTruncated: boolean;
}
export interface RelationValidity { validFrom: string | null; validTo: string | null }
/** Records a note came from or leads to; every entry is one the server returned to this account. */
export interface Provenance {
  sources: { revisionId: string; spaceId: string; title: string }[];
  rules: { rulesetId: string; versionId: string; spaceId: string; label: string }[];
  reviews: { id: string; spaceId: string; title: string; kind: 'proposal' | 'changeSet'; status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | null }[];
  actions: { id: string; spaceId: string; title: string }[];
}
export interface NoteFile { id: string; fileName: string; mediaType: string; byteSize: number; checksum: string; revision: number; previousId: string | null; createdAt: string; canDelete?: boolean;
  /** How far the server got with reading the file. */ reading?: 'WAITING' | 'READING' | 'READ' | 'ORIGINAL_ONLY' | 'FAILED';
  /** Opens the text that was read from the file. */ hasText?: boolean; ownerName?: string | null }
export interface AttachmentRevision { attachmentId: string; revision: number; name: string; mimeType: string }
export interface NoteAccumulation {
  id: string; spaceId: string; changeSetId: string; kind: string; title: string; preview: string;
  appliedAt: string; actorName: string | null; automatic: boolean; reviewerName: string | null; resultRevision: number;
  evidenceCount: number;
  evidence: {
    id: string; revisionId: string; spaceId: string; title: string; locator: string; quote: string; quoteTruncated: boolean;
    occurredAt: string | null; effectiveAt: string | null; visibility: Visibility;
  }[];
  rules: { rulesetId: string; versionId: string; name: string; versionNumber: number }[];
}
export interface NoteAccumulationChange {
  operationBody: string;
  before: { revision: number; title: string; body: string } | null;
  after: { revision: number; title: string; body: string } | null;
  preserveHumanFields: boolean; requireEvidence: boolean; excludePrivateExamples: boolean;
  reviewPolicy: string; allowedDocumentTypes: string[];
}
export interface CurrentKnowledgeItem {
  id: string; claimKind: 'UNSPECIFIED' | 'REQUEST' | 'CONFIRMED_FACT' | 'INFERENCE'; body: string;
  resultRevision: number; appliedAt: string; evidenceCount: number;
  evidence: NoteAccumulation['evidence']; rules: NoteAccumulation['rules'];
}
export interface CurrentKnowledgePage extends Page<CurrentKnowledgeItem> { noteId: string; revision: number; bodyOrigin: KnowledgeBodyOrigin }
export interface SaveNote { title: string; bodyJson: JSONContent; expectedRevision: number; idempotencyKey: string }
export interface CreateNote { spaceId: string; title: string; parentId: string | null; visibility: Visibility; idempotencyKey: string; /** Plain text to start with. */ body?: string }
export interface AddComment { body: string; idempotencyKey: string }
export interface NoteCoreApi {
  spaces(): Promise<Space[]>;
  tree(spaceId: string, parentId: string | null, cursor: string | null): Promise<Page<TreeNote>>;
  ancestors(id: string): Promise<NoteSummary[]>;
  /** Revision 0 is a note that the server does not have yet; its first `save` may answer with another id, and the GUI goes on under that one. */
  note(id: string): Promise<Note>;
  findNotes(spaceId: string, query: string): Promise<NoteSummary[]>;
  create(input: CreateNote): Promise<Note>;
  save(id: string, input: SaveNote): Promise<Note>;
  move(ids: string[], parentId: string | null, spaceId: string): Promise<void>;
  history(id: string, cursor: string | null): Promise<Page<Revision>>;
  restore(id: string, revision: number, expectedRevision: number): Promise<Note>;
  comments(id: string, cursor: string | null): Promise<CommentPage>;
  comment(id: string, input: AddComment): Promise<void>;
  properties(id: string): Promise<PropertyValue[]>;
  setProperties(id: string, values: PropertyValue[], expectedRevision: number): Promise<void>;
  deleteProperty(noteId: string, propertyId: string, expectedRevision: number): Promise<void>;
  files(id: string, cursor: string | null): Promise<Page<NoteFile>>;
  upload(id: string, file: File, previous?: AttachmentRevision): Promise<AttachmentRevision>;
  attachment(id: string, revision: number): Promise<Blob>;
  /** Reads a file that was pasted from another note. A refusal is about this file only and says NOT_FOUND. */
  foreignAttachment?(id: string): Promise<Blob>;
  deleteAttachment?(id: string): Promise<void>;
}
export interface NoteKnowledgeContextApi {
  provenance(note: Note): Promise<Provenance>;
  accumulations(id: string, cursor: string | null): Promise<Page<NoteAccumulation>>;
  currentKnowledge(id: string, cursor: string | null): Promise<CurrentKnowledgePage>;
  accumulationChange(id: string): Promise<NoteAccumulationChange>;
}
export interface NoteRelationsApi {
  findRelationNotes(noteId: string, query: string, cursor: string | null): Promise<RelationTargetPage>;
  relations(id: string, cursor: string | null): Promise<Page<Relation>>;
  relationEvidence(id: string, cursor: string | null): Promise<Page<RelationEvidence>>;
  relate(id: string, targetNoteId: string, predicate: RelationPredicate, validity: RelationValidity): Promise<void>;
  decideRelation(id: string, expectedRevision: number, decision: Exclude<RelationReviewState, 'PROPOSED'>, reason: string): Promise<void>;
  /** Without it relations cannot be removed here. */
  removeRelation?(id: string, expectedRevision: number): Promise<void>;
}
/** Complete compatibility adapter; new hosts implement only the named capabilities they support. */
export interface NoteApi extends NoteCoreApi, NoteKnowledgeContextApi, NoteRelationsApi {}
