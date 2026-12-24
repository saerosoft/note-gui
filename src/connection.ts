import { ApiError } from './access';

const REFUSED = ['ACCESS_DENIED', 'FORBIDDEN', 'NOT_FOUND', 'UNAUTHENTICATED', 'UNAUTHORIZED'];

/** The server answered, and the answer was no. Everything else is a question of the connection. */
export const isRefusal = (failure: unknown) => failure instanceof ApiError && REFUSED.includes(failure.code);
/** The request did not reach the server, or its answer did not come back. */
export const isConnectionLoss = (failure: unknown) => failure instanceof ApiError && failure.code === 'NETWORK';

/** What a pane says about saves that did not reach the server. */
export interface Outage { retry: () => void; /** The unsaved text is on this device. */ kept: boolean }
