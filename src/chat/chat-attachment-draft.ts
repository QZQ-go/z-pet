export const CHAT_IMAGE_ATTACHMENT_ACCEPT = 'image/png,image/jpeg,image/webp';
export const CHAT_IMAGE_ATTACHMENT_MAX_COUNT = 4;
export const CHAT_IMAGE_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const CHAT_IMAGE_ATTACHMENT_MAX_EDGE = 2048;

export type ChatImageAttachmentMediaType = 'image/png' | 'image/jpeg' | 'image/webp';

export interface ChatImageAttachmentDraft {
  id: string;
  name: string;
  mediaType: ChatImageAttachmentMediaType;
  sizeBytes: number;
  width?: number;
  height?: number;
  dataUrl: string;
}

export type ChatImageAttachmentDraftErrorCode =
  | 'unsupported-type'
  | 'too-large'
  | 'too-many'
  | 'read-failed';

export interface ChatImageAttachmentDraftError {
  code: ChatImageAttachmentDraftErrorCode;
  message: string;
}

export interface ChatImageAttachmentDraftResult {
  attachments: ChatImageAttachmentDraft[];
  errors: ChatImageAttachmentDraftError[];
}

export type ChatAttachmentIdFactory = () => string;

const ALLOWED_IMAGE_MEDIA_TYPES = new Set<ChatImageAttachmentMediaType>([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export function isChatImageAttachmentMediaType(value: string): value is ChatImageAttachmentMediaType {
  return ALLOWED_IMAGE_MEDIA_TYPES.has(value as ChatImageAttachmentMediaType);
}

export function formatChatAttachmentSize(sizeBytes: number): string {
  if (sizeBytes < 1024) {
    return `${sizeBytes} B`;
  }

  if (sizeBytes < 1024 * 1024) {
    return `${Math.round(sizeBytes / 102.4) / 10} KB`;
  }

  return `${Math.round(sizeBytes / 1024 / 102.4) / 10} MB`;
}

export function validateChatImageAttachmentFile(file: File): ChatImageAttachmentDraftError | undefined {
  if (!isChatImageAttachmentMediaType(file.type)) {
    return {
      code: 'unsupported-type',
      message: '只支持 PNG、JPEG 或 WebP 图片。',
    };
  }

  if (file.size > CHAT_IMAGE_ATTACHMENT_MAX_BYTES) {
    return {
      code: 'too-large',
      message: `单张图片不能超过 ${formatChatAttachmentSize(CHAT_IMAGE_ATTACHMENT_MAX_BYTES)}。`,
    };
  }

  return undefined;
}

export async function createChatImageAttachmentDraft(file: File, createId: ChatAttachmentIdFactory): Promise<ChatImageAttachmentDraft> {
  const validationError = validateChatImageAttachmentFile(file);
  if (validationError) {
    throw new ChatImageAttachmentDraftReadError(validationError);
  }

  const dataUrl = await readFileAsDataUrl(file);
  const dimensions = await readImageDimensions(dataUrl);
  const compressedDataUrl = await compressImageDataUrlIfNeeded(dataUrl, file.type as ChatImageAttachmentMediaType, dimensions);

  return {
    id: createId(),
    name: file.name || '未命名图片',
    mediaType: file.type as ChatImageAttachmentMediaType,
    sizeBytes: file.size,
    width: dimensions?.width,
    height: dimensions?.height,
    dataUrl: compressedDataUrl,
  };
}

export async function appendChatImageAttachmentDrafts({
  existingAttachments,
  files,
  createId,
}: {
  existingAttachments: readonly ChatImageAttachmentDraft[];
  files: readonly File[];
  createId: ChatAttachmentIdFactory;
}): Promise<ChatImageAttachmentDraftResult> {
  const attachments: ChatImageAttachmentDraft[] = [];
  const errors: ChatImageAttachmentDraftError[] = [];
  let remainingSlots = Math.max(0, CHAT_IMAGE_ATTACHMENT_MAX_COUNT - existingAttachments.length);

  for (const file of files) {
    if (remainingSlots <= 0) {
      errors.push({
        code: 'too-many',
        message: `单条消息最多添加 ${CHAT_IMAGE_ATTACHMENT_MAX_COUNT} 张图片。`,
      });
      break;
    }

    const validationError = validateChatImageAttachmentFile(file);
    if (validationError) {
      errors.push(validationError);
      continue;
    }

    try {
      attachments.push(await createChatImageAttachmentDraft(file, createId));
      remainingSlots -= 1;
    } catch (error) {
      errors.push(error instanceof ChatImageAttachmentDraftReadError
        ? error.draftError
        : {
            code: 'read-failed',
            message: '图片读取失败，请换一张图片后再试。',
          });
    }
  }

  return { attachments, errors };
}

class ChatImageAttachmentDraftReadError extends Error {
  constructor(readonly draftError: ChatImageAttachmentDraftError) {
    super(draftError.message);
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
        return;
      }

      reject(new Error('FileReader did not produce a data URL'));
    });
    reader.addEventListener('error', () => reject(reader.error ?? new Error('FileReader failed')));
    reader.readAsDataURL(file);
  });
}

function readImageDimensions(src: string): Promise<{ width: number; height: number } | undefined> {
  if (typeof Image === 'undefined') {
    return Promise.resolve(undefined);
  }

  return new Promise((resolve) => {
    const image = new Image();
    image.addEventListener('load', () => {
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      resolve(width > 0 && height > 0 ? { width, height } : undefined);
    }, { once: true });
    image.addEventListener('error', () => resolve(undefined), { once: true });
    image.src = src;
  });
}

async function compressImageDataUrlIfNeeded(
  dataUrl: string,
  mediaType: ChatImageAttachmentMediaType,
  dimensions: { width: number; height: number } | undefined,
): Promise<string> {
  if (!dimensions || Math.max(dimensions.width, dimensions.height) <= CHAT_IMAGE_ATTACHMENT_MAX_EDGE) {
    return dataUrl;
  }

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context || typeof Image === 'undefined') {
    return dataUrl;
  }

  const scale = CHAT_IMAGE_ATTACHMENT_MAX_EDGE / Math.max(dimensions.width, dimensions.height);
  canvas.width = Math.max(1, Math.round(dimensions.width * scale));
  canvas.height = Math.max(1, Math.round(dimensions.height * scale));

  const image = await new Promise<HTMLImageElement | undefined>((resolve) => {
    const loadedImage = new Image();
    loadedImage.addEventListener('load', () => resolve(loadedImage), { once: true });
    loadedImage.addEventListener('error', () => resolve(undefined), { once: true });
    loadedImage.src = dataUrl;
  });

  if (!image) {
    return dataUrl;
  }

  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(mediaType, mediaType === 'image/jpeg' ? 0.86 : undefined);
}
