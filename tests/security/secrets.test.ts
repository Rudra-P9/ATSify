import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');

describe('Secret management & frontend bundle isolation', () => {
  it('vite.config.ts does not define process.env.GEMINI_API_KEY', () => {
    const content = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    expect(content).not.toContain('GEMINI_API_KEY');
  });

  it('src/lib/gemini.ts does not import @google/genai or reference GEMINI_API_KEY', () => {
    const content = fs.readFileSync(path.join(ROOT, 'src/lib/gemini.ts'), 'utf8');
    expect(content).not.toContain('@google/genai');
    expect(content).not.toContain('GoogleGenAI');
    expect(content).not.toContain('GEMINI_API_KEY');
  });

  it('.github/workflows/deploy.yml does not inject GEMINI_API_KEY into frontend build', () => {
    const content = fs.readFileSync(path.join(ROOT, '.github/workflows/deploy.yml'), 'utf8');
    expect(content).not.toContain('GEMINI_API_KEY');
  });
});
