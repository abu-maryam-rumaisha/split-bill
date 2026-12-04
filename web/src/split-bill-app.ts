import { LitElement, html, nothing, type PropertyDeclarations, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { calculateSplit, type DiscountType, type SplitRequest, type SplitResult } from './api';

interface Person {
  id: number;
  name: string;
}

interface ItemRow {
  id: number;
  name: string;
  unitPrice: string;
  /** One entry per unit: the ids of the people sharing it. Quantity is units.length. */
  units: number[][];
}

const MAX_QTY = 99;

function inputValue(e: Event): string {
  const t = e.target;
  return t instanceof HTMLInputElement ? t.value : '';
}

/**
 * The bill splitter page. All maths and rounding happen on the server;
 * this component only collects the bill and shows the answer.
 */
export class SplitBillApp extends LitElement {
  static override properties: PropertyDeclarations = {
    people: { state: true },
    items: { state: true },
    total: { state: true },
    discountType: { state: true },
    discountValue: { state: true },
    newPerson: { state: true },
    result: { state: true },
    error: { state: true },
    loading: { state: true },
  };

  declare people: Person[];
  declare items: ItemRow[];
  declare total: string;
  declare discountType: DiscountType;
  declare discountValue: string;
  declare newPerson: string;
  declare result: SplitResult | null;
  declare error: string;
  declare loading: boolean;

  private nextId = 1;

  constructor() {
    super();
    this.people = [];
    this.items = [];
    this.total = '';
    this.discountType = 'amount';
    this.discountValue = '';
    this.newPerson = '';
    this.result = null;
    this.error = '';
    this.loading = false;
  }

  // Render into the page itself (no shadow DOM) so Tailwind's classes apply.
  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.items.length === 0) this.addItem();
  }

  private newId(): number {
    return this.nextId++;
  }

  /** Any edit makes the last answer out of date. */
  private changed(): void {
    this.result = null;
    this.error = '';
  }

  // People

  private addPerson(): void {
    const name = this.newPerson.trim();
    if (name === '') return;
    this.people = [...this.people, { id: this.newId(), name }];
    this.newPerson = '';
    this.changed();
  }

  private renamePerson(id: number, name: string): void {
    this.people = this.people.map((p) => (p.id === id ? { ...p, name } : p));
    this.changed();
  }

  private removePerson(id: number): void {
    this.people = this.people.filter((p) => p.id !== id);
    this.items = this.items.map((it) => ({
      ...it,
      units: it.units.map((u) => u.filter((pid) => pid !== id)),
    }));
    this.changed();
  }

  // Items

  private addItem(): void {
    this.items = [...this.items, { id: this.newId(), name: '', unitPrice: '', units: [[]] }];
    this.changed();
  }

  private updateItem(id: number, patch: Partial<Omit<ItemRow, 'id'>>): void {
    this.items = this.items.map((it) => (it.id === id ? { ...it, ...patch } : it));
    this.changed();
  }

  private removeItem(id: number): void {
    this.items = this.items.filter((it) => it.id !== id);
    this.changed();
  }

  private setQuantity(item: ItemRow, qty: number): void {
    const n = Math.min(MAX_QTY, Math.max(1, Math.floor(qty)));
    if (Number.isNaN(n) || n === item.units.length) return;
    const units =
      n < item.units.length
        ? item.units.slice(0, n)
        : [...item.units, ...Array.from({ length: n - item.units.length }, (): number[] => [])];
    this.updateItem(item.id, { units });
  }

  private toggleSharer(item: ItemRow, unit: number, personId: number): void {
    const units = item.units.map((u, i) => {
      if (i !== unit) return u;
      return u.includes(personId) ? u.filter((pid) => pid !== personId) : [...u, personId];
    });
    this.updateItem(item.id, { units });
  }

  private setEveryone(item: ItemRow, unit: number): void {
    const all = this.people.map((p) => p.id);
    const units = item.units.map((u, i) => (i === unit ? (u.length === all.length ? [] : all) : u));
    this.updateItem(item.id, { units });
  }

  // Example and calculation

  private loadExample(): void {
    const names = ['Luis', 'Marta', 'Pablo', 'Sara', 'Ana'];
    this.people = names.map((name) => ({ id: this.newId(), name }));
    const ids = new Map(this.people.map((p) => [p.name, p.id]));
    const who = (...n: string[]): number[] => n.map((x) => ids.get(x) ?? 0);
    const item = (name: string, unitPrice: string, units: number[][]): ItemRow => ({
      id: this.newId(),
      name,
      unitPrice,
      units,
    });
    this.items = [
      item('Menú del día', '13.50', [who('Luis'), who('Marta'), who('Ana')]),
      item('Paella marisco', '32.00', [who('Pablo', 'Sara')]),
      item('Rioja crianza', '22.00', [who('Luis', 'Pablo', 'Sara', 'Ana')]),
      item('Agua mineral', '2.20', [who('Marta'), who('Sara')]),
      item('Tarta de queso', '6.50', [who('Marta', 'Pablo', 'Sara', 'Ana')]),
      item('Café solo', '1.60', [who('Pablo'), who('Ana')]),
    ];
    this.total = '97.74';
    this.discountType = 'amount';
    this.discountValue = '10.86';
    this.changed();
  }

  private request(): SplitRequest {
    const names = new Map(this.people.map((p) => [p.id, p.name.trim()]));
    return {
      people: this.people.map((p) => p.name.trim()),
      items: this.items.map((it) => ({
        name: it.name.trim(),
        unitPrice: it.unitPrice.trim(),
        units: it.units.map((u) => u.map((pid) => names.get(pid) ?? '')),
      })),
      total: this.total.trim(),
      discount: { type: this.discountType, value: this.discountValue.trim() },
    };
  }

  private async calculate(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    this.loading = true;
    this.error = '';
    this.result = null;
    try {
      this.result = await calculateSplit(this.request());
    } catch (err: unknown) {
      this.error = err instanceof Error ? err.message : 'Something went wrong';
    } finally {
      this.loading = false;
    }
  }

  // Rendering

  override render(): TemplateResult {
    return html`
      <main class="mx-auto max-w-3xl space-y-6 px-4 py-10">
        <header class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 class="text-3xl font-bold tracking-tight">Split the bill</h1>
            <p class="mt-1 text-stone-600">Who had what, and how much each person spent.</p>
          </div>
          <button type="button" class=${btnGhost} @click=${() => { this.loadExample(); }}>
            Load example dinner
          </button>
        </header>

        <form class="space-y-6" @submit=${(e: SubmitEvent) => { void this.calculate(e); }}>
          ${this.renderPeople()} ${this.renderItems()} ${this.renderTotals()}
          <div class="flex items-center gap-4">
            <button type="submit" class=${btnPrimary} ?disabled=${this.loading}>
              ${this.loading ? 'Calculating…' : 'Calculate'}
            </button>
          </div>
        </form>

        ${this.error
          ? html`<p role="alert" class="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-800">
              ${this.error}
            </p>`
          : nothing}
        ${this.result ? this.renderResult(this.result) : nothing}
      </main>
    `;
  }

  private renderPeople(): TemplateResult {
    return html`
      <section class=${card}>
        <h2 class=${heading}>People</h2>
        <ul class="mt-3 flex flex-wrap gap-2">
          ${this.people.map(
            (p) => html`
              <li class="flex items-center rounded-full border border-stone-300 bg-white pr-1 pl-3">
                <input
                  class="w-24 bg-transparent py-1 outline-none"
                  aria-label="Name"
                  .value=${p.name}
                  @input=${(e: Event) => { this.renamePerson(p.id, inputValue(e)); }}
                />
                <button
                  type="button"
                  class="rounded-full px-2 text-stone-400 hover:bg-stone-100 hover:text-red-600"
                  aria-label=${`Remove ${p.name}`}
                  @click=${() => { this.removePerson(p.id); }}
                >
                  ×
                </button>
              </li>
            `,
          )}
        </ul>
        <div class="mt-3 flex gap-2">
          <input
            class="${field} min-w-0 flex-1"
            placeholder="Name"
            aria-label="New person's name"
            .value=${live(this.newPerson)}
            @input=${(e: Event) => { this.newPerson = inputValue(e); }}
            @keydown=${(e: KeyboardEvent) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                this.addPerson();
              }
            }}
          />
          <button type="button" class=${btnGhost} @click=${() => { this.addPerson(); }}>Add person</button>
        </div>
      </section>
    `;
  }

  private renderItems(): TemplateResult {
    return html`
      <section class=${card}>
        <h2 class=${heading}>Items</h2>
        <p class="mt-1 text-sm text-stone-600">
          For each unit, pick who had it. A unit picked by several people is split equally between them.
        </p>
        <div class="mt-4 space-y-4">${this.items.map((it, i) => this.renderItem(it, i))}</div>
        <button type="button" class="${btnGhost} mt-4" @click=${() => { this.addItem(); }}>Add item</button>
      </section>
    `;
  }

  private renderItem(item: ItemRow, index: number): TemplateResult {
    const qty = item.units.length;
    return html`
      <div class="rounded-lg border border-stone-200 p-4">
        <div class="flex flex-wrap items-end gap-3">
          <label class="min-w-40 flex-1">
            <span class=${labelText}>Item ${index + 1}</span>
            <input
              class="${field} w-full"
              placeholder="e.g. Paella"
              .value=${item.name}
              @input=${(e: Event) => { this.updateItem(item.id, { name: inputValue(e) }); }}
            />
          </label>
          <label class="w-28">
            <span class=${labelText}>Unit price</span>
            <input
              class="${field} w-full"
              inputmode="decimal"
              placeholder="0.00"
              .value=${item.unitPrice}
              @input=${(e: Event) => { this.updateItem(item.id, { unitPrice: inputValue(e) }); }}
            />
          </label>
          <div>
            <span class=${labelText}>Qty</span>
            <div class="flex items-center">
              <button
                type="button"
                class=${stepper}
                aria-label="Fewer"
                ?disabled=${qty <= 1}
                @click=${() => { this.setQuantity(item, qty - 1); }}
              >
                −
              </button>
              <input
                class="${field} w-14 text-center"
                type="number"
                min="1"
                max=${MAX_QTY}
                aria-label="Quantity"
                .value=${String(qty)}
                @change=${(e: Event) => { this.setQuantity(item, Number(inputValue(e))); }}
              />
              <button
                type="button"
                class=${stepper}
                aria-label="More"
                ?disabled=${qty >= MAX_QTY}
                @click=${() => { this.setQuantity(item, qty + 1); }}
              >
                +
              </button>
            </div>
          </div>
          <button
            type="button"
            class="ml-auto rounded-md px-2 py-2 text-sm text-stone-500 hover:bg-red-50 hover:text-red-700"
            @click=${() => { this.removeItem(item.id); }}
          >
            Remove
          </button>
        </div>
        <div class="mt-3 space-y-2">
          ${this.people.length === 0
            ? html`<p class="text-sm text-stone-500">Add people above to choose who had this.</p>`
            : item.units.map((u, i) => this.renderUnit(item, u, i))}
        </div>
      </div>
    `;
  }

  private renderUnit(item: ItemRow, sharers: number[], unit: number): TemplateResult {
    const everyone = sharers.length === this.people.length;
    return html`
      <div class="flex flex-wrap items-center gap-2">
        <span class="w-14 text-sm text-stone-500">${item.units.length > 1 ? `Unit ${String(unit + 1)}` : 'Who'}</span>
        ${this.people.map((p) => {
          const on = sharers.includes(p.id);
          return html`
            <button
              type="button"
              aria-pressed=${on ? 'true' : 'false'}
              class="rounded-full border px-3 py-1 text-sm transition ${on
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-stone-300 bg-white text-stone-700 hover:border-stone-400'}"
              @click=${() => { this.toggleSharer(item, unit, p.id); }}
            >
              ${p.name || '(no name)'}
            </button>
          `;
        })}
        <button
          type="button"
          class="px-2 py-1 text-sm text-emerald-700 hover:underline"
          @click=${() => { this.setEveryone(item, unit); }}
        >
          ${everyone ? 'Clear' : 'Everyone'}
        </button>
        ${sharers.length > 1
          ? html`<span class="text-xs text-stone-500">split ${sharers.length} ways</span>`
          : nothing}
      </div>
    `;
  }

  private renderTotals(): TemplateResult {
    const seg = (type: DiscountType, label: string): TemplateResult => html`
      <button
        type="button"
        aria-pressed=${this.discountType === type ? 'true' : 'false'}
        class="px-3 py-2 text-sm ${this.discountType === type
          ? 'bg-stone-800 text-white'
          : 'bg-white text-stone-700 hover:bg-stone-50'}"
        @click=${() => {
          this.discountType = type;
          this.changed();
        }}
      >
        ${label}
      </button>
    `;
    return html`
      <section class=${card}>
        <h2 class=${heading}>Total and discount</h2>
        <p class="mt-1 text-sm text-stone-600">
          As printed on the receipt. The subtotal is worked out from these, and must match the items.
        </p>
        <div class="mt-4 flex flex-wrap gap-4">
          <label class="w-40">
            <span class=${labelText}>Total paid</span>
            <input
              class="${field} w-full"
              inputmode="decimal"
              placeholder="0.00"
              .value=${this.total}
              @input=${(e: Event) => {
                this.total = inputValue(e);
                this.changed();
              }}
            />
          </label>
          <div>
            <span class=${labelText}>Discount</span>
            <div class="flex">
              <input
                class="${field} w-28 rounded-r-none"
                inputmode="decimal"
                placeholder=${this.discountType === 'percent' ? '0' : '0.00'}
                aria-label="Discount"
                .value=${this.discountValue}
                @input=${(e: Event) => {
                  this.discountValue = inputValue(e);
                  this.changed();
                }}
              />
              <div class="flex overflow-hidden rounded-r-md border border-l-0 border-stone-300">
                ${seg('amount', '€')} ${seg('percent', '%')}
              </div>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  private renderResult(r: SplitResult): TemplateResult {
    return html`
      <section class=${card} aria-live="polite">
        <h2 class=${heading}>What each person spent</h2>
        <dl class="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          ${[
            ['Items', `€${r.itemsTotal}`],
            ['Subtotal', `€${r.subtotal}`],
            ['Discount', `−€${r.discount}`],
            ['Total paid', `€${r.total}`],
          ].map(
            ([label, value]) => html`
              <div class="rounded-lg bg-stone-50 px-3 py-2">
                <dt class="text-stone-500">${label}</dt>
                <dd class="font-semibold tabular-nums">${value}</dd>
              </div>
            `,
          )}
        </dl>
        <table class="mt-5 w-full text-left">
          <thead class="border-b border-stone-200 text-sm text-stone-500">
            <tr>
              <th class="py-2 font-medium">Person</th>
              <th class="py-2 pl-6 text-right font-medium whitespace-nowrap">At menu prices</th>
              <th class="py-2 pl-6 text-right font-medium whitespace-nowrap">Spent</th>
            </tr>
          </thead>
          <tbody>
            ${r.people.map(
              (p) => html`
                <tr class="border-b border-stone-100 align-top">
                  <td class="py-3">
                    <div class="font-medium">${p.name}</div>
                    <div class="text-sm text-stone-500">
                      ${p.lines.length === 0
                        ? 'Nothing'
                        : p.lines.map((l) => `${l.item} ×${l.quantity}`).join(' · ')}
                    </div>
                  </td>
                  <td class="py-3 pl-6 text-right whitespace-nowrap text-stone-500 tabular-nums">€${p.beforeDiscount}</td>
                  <td class="py-3 pl-6 text-right text-lg font-semibold whitespace-nowrap tabular-nums">€${p.share}</td>
                </tr>
              `,
            )}
          </tbody>
          <tfoot>
            <tr>
              <td class="pt-3 font-medium">Total</td>
              <td></td>
              <td class="pt-3 text-right text-lg font-semibold tabular-nums">€${r.total}</td>
            </tr>
          </tfoot>
        </table>
        <p class="mt-3 text-xs text-stone-500">
          The discount is shared in proportion to what each person had. Shares are rounded to the cent
          and always add up to the total paid.
        </p>
      </section>
    `;
  }
}

const card = 'rounded-xl border border-stone-200 bg-white p-5 shadow-sm';
const heading = 'text-lg font-semibold';
const labelText = 'mb-1 block text-xs font-medium tracking-wide text-stone-500 uppercase';
const field =
  'rounded-md border border-stone-300 bg-white px-3 py-2 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20';
const btnPrimary =
  'rounded-md bg-emerald-600 px-5 py-2.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60';
const btnGhost = 'whitespace-nowrap rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium hover:bg-stone-50';
const stepper = 'h-10 w-9 rounded-md text-lg text-stone-600 hover:bg-stone-100 disabled:opacity-30';

customElements.define('split-bill-app', SplitBillApp);

declare global {
  interface HTMLElementTagNameMap {
    'split-bill-app': SplitBillApp;
  }
}
