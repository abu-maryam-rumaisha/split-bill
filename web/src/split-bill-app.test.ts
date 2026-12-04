import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SplitResult } from './api';
import './split-bill-app';
import type { SplitBillApp } from './split-bill-app';

let app: SplitBillApp;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

const result: SplitResult = {
  itemsTotal: '108.60',
  subtotal: '108.60',
  discount: '10.86',
  total: '97.74',
  people: [
    {
      name: 'Luis',
      beforeDiscount: '19.00',
      share: '17.10',
      lines: [
        { item: 'Menú del día', quantity: '1', cost: '13.50' },
        { item: 'Rioja crianza', quantity: '1/4', cost: '5.50' },
      ],
    },
  ],
};

function button(label: string): HTMLButtonElement {
  const found = [...app.querySelectorAll('button')].find(
    (b) => b.textContent.trim() === label || b.getAttribute('aria-label') === label,
  );
  if (!found) throw new Error(`no button "${label}"`);
  return found;
}

async function click(label: string): Promise<void> {
  button(label).click();
  await app.updateComplete;
}

async function submit(): Promise<void> {
  const form = app.querySelector('form');
  if (!form) throw new Error('no form');
  form.requestSubmit();
  await vi.waitFor(() => {
    expect(fetchMock).toHaveBeenCalled();
  });
  await vi.waitFor(() => {
    expect(app.loading).toBe(false);
  });
  await app.updateComplete;
}

/** The JSON body of the last request sent to the server. */
function sentBody(): unknown {
  const init = fetchMock.mock.lastCall?.[1];
  const sent = init?.body;
  if (typeof sent !== 'string') throw new Error('no JSON body was sent');
  return JSON.parse(sent);
}

beforeEach(async () => {
  fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(result));
  vi.stubGlobal('fetch', fetchMock);
  app = document.createElement('split-bill-app');
  document.body.append(app);
  await app.updateComplete;
});

afterEach(() => {
  app.remove();
  vi.unstubAllGlobals();
});

describe('<split-bill-app>', () => {
  it('starts with one empty item and no people', () => {
    expect(app.items).toHaveLength(1);
    expect(app.people).toHaveLength(0);
    expect(app.textContent).toContain('Add people above');
  });

  it('adds a person from the name field', async () => {
    const input = app.querySelector<HTMLInputElement>('input[aria-label="New person\'s name"]');
    if (!input) throw new Error('no name field');
    input.value = '  Ana ';
    input.dispatchEvent(new Event('input'));
    await click('Add person');
    expect(app.people.map((p) => p.name)).toEqual(['Ana']);
    expect(input.value).toBe('');
  });

  it('sends the example dinner to the server as entered', async () => {
    await click('Load example dinner');
    await submit();
    expect(sentBody()).toEqual({
      people: ['Luis', 'Marta', 'Pablo', 'Sara', 'Ana'],
      items: [
        { name: 'Menú del día', unitPrice: '13.50', units: [['Luis'], ['Marta'], ['Ana']] },
        { name: 'Paella marisco', unitPrice: '32.00', units: [['Pablo', 'Sara']] },
        { name: 'Rioja crianza', unitPrice: '22.00', units: [['Luis', 'Pablo', 'Sara', 'Ana']] },
        { name: 'Agua mineral', unitPrice: '2.20', units: [['Marta'], ['Sara']] },
        { name: 'Tarta de queso', unitPrice: '6.50', units: [['Marta', 'Pablo', 'Sara', 'Ana']] },
        { name: 'Café solo', unitPrice: '1.60', units: [['Pablo'], ['Ana']] },
      ],
      total: '97.74',
      discount: { type: 'amount', value: '10.86' },
    });
  });

  it("shows the server's result", async () => {
    await click('Load example dinner');
    await submit();
    const text = app.querySelector('table')?.textContent ?? '';
    expect(text).toContain('Luis');
    expect(text).toContain('€17.10');
    expect(text).toContain('Menú del día ×1 · Rioja crianza ×1/4');
    expect(app.textContent).toContain('−€10.86');
  });

  it("shows the server's error", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: 'The items add up to 108.60' }, { status: 422 }));
    await click('Load example dinner');
    await submit();
    expect(app.querySelector('[role="alert"]')?.textContent).toContain('The items add up to 108.60');
    expect(app.querySelector('table')).toBeNull();
  });

  it('removing a person takes them off every item', async () => {
    await click('Load example dinner');
    const pabloId = app.people.find((p) => p.name === 'Pablo')?.id;
    expect(pabloId).toBeDefined();
    await click('Remove Pablo');
    expect(app.people.map((p) => p.name)).not.toContain('Pablo');
    for (const item of app.items) {
      for (const unit of item.units) expect(unit).not.toContain(pabloId);
    }
  });

  it('changing the quantity adds and removes units', async () => {
    await click('Load example dinner');
    const paella = app.items[1];
    if (!paella) throw new Error('no paella');
    const more = app.querySelectorAll<HTMLButtonElement>('button[aria-label="More"]')[1];
    more?.click();
    await app.updateComplete;
    expect(app.items[1]?.units).toHaveLength(2);
    expect(app.items[1]?.units[1]).toEqual([]);

    app.querySelectorAll<HTMLButtonElement>('button[aria-label="Fewer"]')[1]?.click();
    await app.updateComplete;
    expect(app.items[1]?.units).toEqual(paella.units);
  });

  it('switches the discount to a percentage', async () => {
    await click('Load example dinner');
    await click('%');
    await submit();
    expect(sentBody()).toMatchObject({ discount: { type: 'percent', value: '10.86' } });
  });

  it('clears the old result when the bill changes', async () => {
    await click('Load example dinner');
    await submit();
    expect(app.querySelector('table')).not.toBeNull();
    await click('Add item');
    expect(app.querySelector('table')).toBeNull();
  });
});
