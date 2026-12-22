import { describe, it, expect } from 'vitest';
import {
  assertValidFileSize,
  assertMagicBytes,
  MAX_FILE_SIZE_BYTES,
} from '../../src/lib/parser/security';

describe('Document parsing security', () => {
  it('rejects empty files', () => {
    const emptyFile = new File([], 'empty.pdf', { type: 'application/pdf' });
    expect(() => assertValidFileSize(emptyFile)).toThrow('File is empty.');
  });

  it('rejects files exceeding 5 MB', () => {
    const bigBuffer = new Uint8Array(MAX_FILE_SIZE_BYTES + 1);
    const bigFile = new File([bigBuffer], 'huge.pdf', { type: 'application/pdf' });
    expect(() => assertValidFileSize(bigFile)).toThrow('5 MB');
  });

  it('rejects spoofed PDF magic bytes', () => {
    const fakePdf = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]).buffer; // MZ executable
    expect(() => assertMagicBytes(fakePdf, [0x25, 0x50, 0x44, 0x46, 0x2d], 'PDF')).toThrow(
      'Invalid PDF file signature.'
    );
  });

  it('accepts valid PDF magic bytes', () => {
    const validPdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]).buffer;
    expect(() => assertMagicBytes(validPdf, [0x25, 0x50, 0x44, 0x46, 0x2d], 'PDF')).not.toThrow();
  });

  it('rejects spoofed DOCX magic bytes', () => {
    const fakeDocx = new Uint8Array([0x3c, 0x68, 0x74, 0x6d]).buffer; // <htm
    expect(() => assertMagicBytes(fakeDocx, [0x50, 0x4b, 0x03, 0x04], 'DOCX')).toThrow(
      'Invalid DOCX file signature.'
    );
  });
});
