import { ApiError } from './access';

const REFUSED = ['ACCESS_DENIED', 'FORBIDDEN', 'NOT_FOUND', 'UNAUTHENTICATED', 'UNAUTHORIZED'];

/** Extracts an authorization or protocol code from either ApiError or an adapter GraphQL error. */
export function errorCode(failure: unknown): string {
  if (failure instanceof ApiError) return failure.code;
  if (failure && typeof failure === 'object') {
    const direct = Reflect.get(failure, 'code');
    if (typeof direct === 'string' && direct) return direct;
    const errors = Reflect.get(failure, 'errors');
    if (Array.isArray(errors)) {
      for (const item of errors) {
        const ext = item && typeof item === 'object' ? Reflect.get(item, 'extensions') : undefined;
        const code = ext && typeof ext === 'object' ? Reflect.get(ext, 'code') : undefined;
        if (typeof code === 'string' && code) return code;
      }
    }
  }
  return '';
}

/** The server answered, and the answer was no. Everything else is a question of the connection. */
export const isRefusal = (failure: unknown) => REFUSED.includes(errorCode(failure));
/** The request did not reach the server, or its answer did not come back. */
export const isConnectionLoss = (failure: unknown) => failure instanceof ApiError && failure.code === 'NETWORK';

/** Turns an Error, Tauri string rejection, or unknown failure into a guaranteed non-empty sentence. */
export function formatFailure(failure: unknown, fallback: string): string {
  if (typeof failure === 'string' && failure.trim()) return failure.trim();
  if (failure instanceof Error && failure.message.trim()) return failure.message.trim();
  if (failure && typeof failure === 'object') {
    const message = Reflect.get(failure, 'message');
    if (typeof message === 'string' && message.trim()) return message.trim();
  }
  return fallback;
}

/** What a pane says about saves that did not reach the server. */
export interface Outage { retry: () => void; /** The unsaved text is on this device. */ kept: boolean }
