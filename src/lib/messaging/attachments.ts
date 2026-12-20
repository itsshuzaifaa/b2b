export const CHAT_ATTACHMENT_BUCKET = 'chat-attachments';
export const MAX_CHAT_ATTACHMENT_BYTES = 4 * 1024 * 1024;
export const CHAT_ATTACHMENT_ACCEPT = '.pdf,.png,.jpg,.jpeg,.txt,.csv,.docx,.xlsx';

export interface ChatAttachment {
  id: string;
  name: string;
}

export function isSupportedChatAttachment(name: string) {
  const extension = name.slice(name.lastIndexOf('.')).toLowerCase();
  return CHAT_ATTACHMENT_ACCEPT.split(',').includes(extension);
}
