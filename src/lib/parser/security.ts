export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_PDF_PAGES = 20;
export const MAX_EXTRACTED_CHARS = 50_000;
export const PARSER_TIMEOUT_MS = 15_000;

export function assertValidFileSize(file: File): void {
  if (file.size <= 0) {
    throw new Error('File is empty.');
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error('File exceeds the 5 MB size limit.');
  }
}

export function assertMagicBytes(buffer: ArrayBuffer, expected: number[], label: string): void {
  const bytes = new Uint8Array(buffer, 0, Math.min(expected.length, buffer.byteLength));
  if (bytes.length < expected.length) {
    throw new Error(`Invalid ${label} file.`);
  }
  for (let i = 0; i < expected.length; i++) {
    if (bytes[i] !== expected[i]) {
      throw new Error(`Invalid ${label} file signature.`);
    }
  }
}

export function withParserTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} parsing timed out.`));
    }, PARSER_TIMEOUT_MS);

    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}
