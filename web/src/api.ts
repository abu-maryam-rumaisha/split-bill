// Types and client for POST /api/split. They mirror internal/split/split.go.

export type DiscountType = 'amount' | 'percent';

export interface SplitRequest {
  people: string[];
  items: {
    name: string;
    unitPrice: string;
    /** One entry per unit bought: the people who share that unit. */
    units: string[][];
  }[];
  total: string;
  discount: { type: DiscountType; value: string };
}

export interface Line {
  item: string;
  /** Units the person had, as a fraction: "1", "1/2", "3/4". */
  quantity: string;
  cost: string;
}

export interface PersonShare {
  name: string;
  beforeDiscount: string;
  share: string;
  lines: Line[];
}

export interface SplitResult {
  itemsTotal: string;
  subtotal: string;
  discount: string;
  total: string;
  people: PersonShare[];
}

type Json = Record<string, unknown>;

function isRecord(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function hasStrings(v: Json, keys: readonly string[]): boolean {
  return keys.every((k) => typeof v[k] === 'string');
}

function isLine(v: unknown): v is Line {
  return isRecord(v) && hasStrings(v, ['item', 'quantity', 'cost']);
}

function isPersonShare(v: unknown): v is PersonShare {
  return (
    isRecord(v) &&
    hasStrings(v, ['name', 'beforeDiscount', 'share']) &&
    Array.isArray(v['lines']) &&
    v['lines'].every(isLine)
  );
}

function isSplitResult(v: unknown): v is SplitResult {
  return (
    isRecord(v) &&
    hasStrings(v, ['itemsTotal', 'subtotal', 'discount', 'total']) &&
    Array.isArray(v['people']) &&
    v['people'].every(isPersonShare)
  );
}

/** Asks the server to split the bill. Throws an Error with a message to show the user. */
export async function calculateSplit(req: SplitRequest): Promise<SplitResult> {
  const res = await fetch('/api/split', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new Error(`The server sent an unreadable answer (HTTP ${String(res.status)})`);
  }
  if (!res.ok) {
    const message = isRecord(body) && typeof body['error'] === 'string' ? body['error'] : '';
    throw new Error(message || `The server could not split the bill (HTTP ${String(res.status)})`);
  }
  if (!isSplitResult(body)) {
    throw new Error('The server sent an unexpected answer');
  }
  return body;
}
