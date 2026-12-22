import mammoth from 'mammoth';
import {
  assertValidFileSize,
  assertMagicBytes,
  withParserTimeout,
  MAX_EXTRACTED_CHARS,
} from './security';

interface DOCXParseResult {
  text: string;
  lines: string[];
  hasTables: boolean;
  hasImages: boolean;
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];

// extracts text from a DOCX file via mammoth, preserving paragraph/list structure
export async function parseDOCX(file: File): Promise<DOCXParseResult> {
  assertValidFileSize(file);
  const buffer = await file.arrayBuffer();
  assertMagicBytes(buffer, ZIP_MAGIC, 'DOCX');

  return withParserTimeout(
    (async () => {
      const textResult = await mammoth.extractRawText({ arrayBuffer: buffer });
      const text = textResult.value.slice(0, MAX_EXTRACTED_CHARS);

      // also get HTML to detect tables and images
      const htmlResult = await mammoth.convertToHtml({ arrayBuffer: buffer });
      const html = htmlResult.value;

      const hasTables = /<table[\s>]/i.test(html);
      const hasImages = /<img[\s>]/i.test(html);

      const lines = text
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

      return {
        text,
        lines,
        hasTables,
        hasImages,
      };
    })(),
    'DOCX'
  );
}