import { describe, it, expect } from 'vitest';
import handler from '../../api/analyze';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: any = null;
  return {
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = v;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(data: any) {
      body = data;
      return this;
    },
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    get headers() {
      return headers;
    },
  };
}

describe('/api/analyze security controls', () => {
  it('rejects non-POST methods with 405 and Cache-Control: no-store', async () => {
    const res = createMockRes();
    await handler({ method: 'GET', headers: {} }, res);
    expect(res.statusCode).toBe(405);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('rejects non-JSON Content-Type with 415', async () => {
    const res = createMockRes();
    await handler({ method: 'POST', headers: { 'content-type': 'text/plain' } }, res);
    expect(res.statusCode).toBe(415);
  });

  it('rejects oversized Content-Length (>256 KB) with 413', async () => {
    const res = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': String(300 * 1024) },
      },
      res
    );
    expect(res.statusCode).toBe(413);
  });

  it('rejects missing Authorization header with 401', async () => {
    const res = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { resumeText: 'Test resume' },
      },
      res
    );
    expect(res.statusCode).toBe(401);
  });

  it('rejects malformed Bearer token with 401', async () => {
    const res = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' },
        body: { resumeText: 'Test resume' },
      },
      res
    );
    expect(res.statusCode).toBe(401);
  });
});
