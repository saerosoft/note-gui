import { ApiError } from './access';
import { docmostI18n } from './docmost/i18n';
import type { NoteUploadLimits } from './host';

/** Says in one sentence why the host would refuse this file, before anything of it is sent. */
export function checkUpload(file: File, limits: NoteUploadLimits | undefined) {
  const refuse = (message: string): never => { throw new ApiError(message, 'INVALID_INPUT'); };
  if (!file.size) refuse(docmostI18n.t('An empty file cannot be uploaded.'));
  if (limits?.maxBytes && file.size > limits.maxBytes) refuse(docmostI18n.t('The file is too large. Files up to {{limit}} MB can be uploaded.', { limit: Math.floor(limits.maxBytes / 1024 ** 2) }));
  if (limits?.mediaTypes && file.type && !limits.mediaTypes.includes(file.type.split(';')[0].trim())) refuse(docmostI18n.t('This kind of file cannot be uploaded. Pictures (PNG, JPEG, WebP), PDF, Office, HWPX and text files and MP4 videos can.'));
}
