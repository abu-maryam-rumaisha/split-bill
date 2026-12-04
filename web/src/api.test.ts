import { afterEach, describe, expect, it, vi } from 'vitest';
import { calculateSplit, type SplitRequest, type SplitResult } from './api';

const request: SplitRequest = {
  people: ['A', 'B'],
  items: [{ name: 'Pizza', unitPrice: '20.00', units: [['A', 'B']] }],
  total: '18.00',
  discount: { type: 'percent', value: '10' },
};

const result: SplitResult = {
  itemsTotal: '20.00',
  subtotal: '20.00',
  discount: '2.00',
  total: '18.00',
  people: [
    { name: 'A', beforeDiscount: '10.00', share: '9.00', lines: [{ item: 'Pizza', quantity: '1/2', cost: '10.00' }] },
    { name: 'B', beforeDiscount: '10.00', share: '9.00', lines: [{ item: 'Pizza', quantity: '1/2', cost: '10.00' }] },
  ],
};

function mockFetch(response: Response): ReturnType<typeof vi.fn<typeof fetch>> {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('calculateSplit', () => {
  it('posts the bill as JSON and returns the result', async () => {
    const fetchMock = mockFetch(Response.json(result));

    await expect(calculateSplit(request)).resolves.toEqual(result);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/split');
    expect(init?.method).toBe('POST');
    const sent = init?.body;
    expect(typeof sent).toBe('string');
    const body: unknown = JSON.parse(typeof sent === 'string' ? sent : '');
    expect(body).toEqual(request);
  });

  it("throws the server's error message", async () => {
    mockFetch(Response.json({ error: 'The items add up to 20.00' }, { status: 422 }));
    await expect(calculateSplit(request)).rejects.toThrow('The items add up to 20.00');
  });

  it('throws a generic message when an error has no message', async () => {
    mockFetch(Response.json({}, { status: 500 }));
    await expect(calculateSplit(request)).rejects.toThrow('HTTP 500');
  });

  it('rejects an answer that is not JSON', async () => {
    mockFetch(new Response('<html>oops</html>', { status: 502 }));
    await expect(calculateSplit(request)).rejects.toThrow('unreadable answer (HTTP 502)');
  });

  it('rejects an answer with the wrong shape', async () => {
    mockFetch(Response.json({ ...result, people: [{ name: 'A', share: 9 }] }));
    await expect(calculateSplit(request)).rejects.toThrow('unexpected answer');
  });
});
