import { createContext, useContext, useLayoutEffect, useMemo, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ApiError, createNoteAccess, legacyAccess } from './access';
import { errorCode } from './connection';
import { clearSpaceCachedDrafts } from './draftCache';
import type { NoteCoreGuiOptions, NoteDestination, NoteHost } from './host';
import type { NoteCoreApi, NoteKnowledgeContextApi, NoteRelationsApi, Space } from './model';
import type { NoteContentAccess } from './collaboration';

const Runtime = createContext<ReturnType<typeof createNoteSession> | null>(null);
const emptyHost: NoteHost = { access: legacyAccess, destinations: {} };
export const NoteHostContext = createContext<NoteHost>(emptyHost);
export const NoteDirtyContext = createContext<(dirty: boolean) => void>(() => {});
export const NotePolicyContext = createContext<ReadonlyMap<string, NoteContentAccess> | undefined>(undefined);
const readOperations = new Set(['spaces', 'tree', 'ancestors', 'note', 'findNotes', 'history', 'comments', 'properties', 'files', 'attachment', 'provenance', 'accumulations', 'currentKnowledge', 'accumulationChange', 'findRelationNotes', 'relations', 'relationEvidence', 'contentAccess', 'targets', 'list', 'state']);
const noteScopedReadOperations = new Set(['note', 'ancestors', 'history', 'comments', 'properties', 'files', 'attachment']);
// Without the right to change a note its text stays readable; only a refused read takes it away.
const scopedActionOperations = new Set(['deleteAttachment', 'upload', 'save']);
const identityLossCodes = ['UNAUTHENTICATED', 'UNAUTHORIZED'];

/** Guards every adapter result, including extension data and attachment bytes, by mount/access generation. */
export function createNoteSession(options: NoteCoreGuiOptions) {
  const access = createNoteAccess();
  let disposed = false;
  let revoked = false;
  let unsubscribe: (() => void)[] = [];
  // Access loss retires the drafts of the spaces this mount read; identity loss retires every cached draft.
  const readSpaces = new Set<string>();
  const clearReadSpaceDrafts = () => readSpaces.forEach(spaceId => clearSpaceCachedDrafts(spaceId));
  interface Refresh { generation: number; pending: Set<Promise<unknown>>; failures: { reason: unknown; core: boolean; noteScoped: boolean }[] }
  let refreshing: Refresh | undefined;
  const notifyRefresh = access.refresh;
  async function refresh(scope: 'host' | 'authority') {
    const cycle: Refresh = { generation: access.generation + 1, pending: new Set(), failures: [] };
    refreshing = cycle;
    try {
      // Flush invalidation first so reads started by its React effects join this generation's barrier.
      let notification!: Promise<void>;
      flushSync(() => { notification = notifyRefresh(); });
      try { await notification; } catch (failure) {
        if (!cycle.failures.some(value => value.reason === failure)) cycle.failures.push({ reason: failure, core: true, noteScoped: false });
      }
      for (;;) {
        await Promise.resolve();
        flushSync(() => {});
        if (!cycle.pending.size) break;
        await Promise.allSettled([...cycle.pending]);
      }
      if (cycle.generation !== access.generation) throw new ApiError('Access changed during revalidation.', 'STALE_ACCESS');
      // A single revoked note returns NOT_FOUND on its own reads while the workspace stays reachable;
      // Pane handles that note loss locally so authority refresh must not report a workspace outage.
      const relevant = scope === 'authority'
        ? cycle.failures.filter(value => !(value.noteScoped && errorCode(value.reason) === 'NOT_FOUND'))
        : cycle.failures;
      const coreFailure = relevant.find(value => value.core);
      if (coreFailure) throw coreFailure.reason;
      if (scope === 'host' && relevant.length) throw relevant[0].reason;
    } finally { if (refreshing === cycle) refreshing = undefined; }
  }
  access.refresh = () => refresh('host');
  function guard<T extends object>(client: T, core = false): T {
    return new Proxy(client, { get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const name = String(key);
        const cycle = readOperations.has(name) ? refreshing : undefined;
        const noteScoped = noteScopedReadOperations.has(name);
        const operation = (async () => {
          if (disposed || revoked) throw new ApiError('Access is no longer available.', 'ACCESS_DENIED');
          const generation = access.generation;
          try {
            const result = await Reflect.apply(value, target, args);
            if (disposed || generation !== access.generation) throw new ApiError('Access changed while loading.', 'STALE_ACCESS');
            if (core && key === 'spaces' && Array.isArray(result)) (result as Space[]).forEach(space => readSpaces.add(space.id));
            return result;
          } catch (failure) {
            if (disposed || generation !== access.generation) throw new ApiError('Access changed while loading.', 'STALE_ACCESS');
            if (core && failure instanceof ApiError) {
              const revokeCodes = scopedActionOperations.has(name)
                ? ['UNAUTHENTICATED', 'UNAUTHORIZED']
                : ['ACCESS_DENIED', 'UNAUTHENTICATED', 'UNAUTHORIZED', 'FORBIDDEN'];
              if (revokeCodes.includes(failure.code)) {
                if (identityLossCodes.includes(failure.code)) clearSpaceCachedDrafts(); else clearReadSpaceDrafts();
                access.revoke();
              }
            }
            throw failure;
          }
        })();
        if (cycle && cycle.generation === access.generation) {
          cycle.pending.add(operation);
          operation.then(() => cycle.pending.delete(operation), failure => { cycle.pending.delete(operation); cycle.failures.push({ reason: failure, core, noteScoped }); });
        }
        return operation;
      };
    } });
  }
  access.onAccessLost(() => { revoked = true; });
  return {
    api: guard(options.api, true),
    knowledgeContext: options.knowledgeContext && guard(options.knowledgeContext),
    relations: options.relations && guard(options.relations),
    policy: options.policy && guard(options.policy),
    associations: options.associations && guard(options.associations),
    host: options.host, access,
    refreshAuthority: () => refresh('authority'),
    connect() {
      if (disposed || unsubscribe.length) return;
      unsubscribe = [options.host.access.onAccessLost(() => { clearReadSpaceDrafts(); access.revoke(); }), options.host.access.onAccessRefresh(() => access.refresh())];
    },
    dispose() { if (disposed) return; disposed = true; access.revoke(); unsubscribe.forEach(stop => stop()); unsubscribe = []; },
  };
}

export type NoteSession = ReturnType<typeof createNoteSession>;
export function NoteHostProvider({ children, session: suppliedSession, ...options }: NoteCoreGuiOptions & { children: ReactNode; session?: NoteSession }) {
  const session = useMemo(() => suppliedSession ?? createNoteSession(options), [suppliedSession, options.api, options.host, options.knowledgeContext, options.relations, options.policy, options.associations]);
  useLayoutEffect(() => { if (!suppliedSession) { session.connect(); return () => session.dispose(); } }, [session, suppliedSession]);
  return <Runtime.Provider value={session}>{children}</Runtime.Provider>;
}
export function useNoteAccess() { return useContext(Runtime)?.access ?? legacyAccess; }
export function useNoteAuthorityRefresh() { return useContext(Runtime)?.refreshAuthority ?? legacyAccess.refresh; }
export function useNoteHost() { const runtime = useContext(Runtime); const host = useContext(NoteHostContext); return runtime?.host ?? host; }
export function useNoteCore(api: NoteCoreApi): NoteCoreApi;
export function useNoteCore(api: NoteCoreApi | undefined): NoteCoreApi | undefined;
export function useNoteCore(api: NoteCoreApi | undefined) { return useContext(Runtime)?.api ?? api; }
export function useKnowledgeContext(api?: NoteKnowledgeContextApi) { const runtime = useContext(Runtime); return runtime ? runtime.knowledgeContext : api; }
export function useRelations(api?: NoteRelationsApi) { const runtime = useContext(Runtime); return runtime ? runtime.relations : api; }
export function useNotePolicy() { return useContext(Runtime)?.policy; }
export function useNoteAssociations() { return useContext(Runtime)?.associations; }
export function useNoteContentAccess(spaceId: string) { return useContext(NotePolicyContext)?.get(spaceId); }
export function useNoteDestination() {
  const host = useNoteHost();
  return (value: NoteDestination) => value.kind === 'home' || value.kind === 'login'
    ? host.destinations[value.kind] ?? host.destinations.resolve?.(value) : host.destinations.resolve?.(value);
}
export function HostLink({ destination, children }: { destination: NoteDestination; children: ReactNode }) {
  const resolve = useNoteDestination(); const href = resolve(destination);
  return href ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <span>{children}</span>;
}
