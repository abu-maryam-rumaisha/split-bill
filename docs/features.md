# Bill splitter: features

A web page where you enter a restaurant bill (who was there, what was ordered, who had
what, and the total and discount from the receipt) and get back how much each person spent.

The Go server does every calculation and all the rounding; the page only collects the
input and shows the answer. See [development.md](development.md) for how to build, run and
test it.

Status: **built** = done and tested; **planned** = not built yet.

## 1. People — built

Add people by name, rename them, remove them. Removing a person also takes them off every
item they were on. Names must be non-empty and different from each other (checked by the
server).

## 2. Items, quantities and sharing — built

Each item has a name, a **unit price** and a **quantity**. For every unit you pick who
had it:

- **One person, several units:** the same person can be picked on more than one unit
  (two beers for Luis).
- **One unit, several people:** a unit picked by several people is split **equally**
  between them (one paella for Pablo and Sara → €16.00 each). The *Everyone* button picks
  the whole table.
- Every unit must be picked by at least one person.

The result lists, for each person, what they had as a fraction of units, e.g.
`Paella marisco ×1/2 · Rioja crianza ×1/4`.

Code: `internal/split` (calculation), `web/src/split-bill-app.ts` (page).

## 3. Total and discount → subtotal — built

You enter the **total paid** and the **discount** as printed on the receipt. The discount is
either an amount (`€`, e.g. 10.86) or a percentage (`%`, e.g. 10). The server works back to
the subtotal:

- amount: `subtotal = total + discount`
- percentage: `subtotal = total ÷ (1 − discount/100)`

The subtotal must match the sum of the items (to within one cent). If it doesn't, nothing is
split and the page says what's wrong, e.g. *"The items add up to 108.60, but the total plus
the discount gives a subtotal of 102.74."* This catches mistyped prices.

Amounts may use `.` or the Spanish `,` as the decimal separator (`13,50` = 13.50), with at
most two decimals. Tax (IVA) is already included in the prices and is not entered.

## 4. What each person spent — built

Each person's share is their part of the items, applied to the total actually paid, so the
discount is shared **in proportion** to what each person had. All arithmetic is exact
(fractions, no floating point).

## 5. Rounding to cents — built

Shares are rounded **by the server** so that they add up to the total paid exactly:

1. Round every share down to the cent.
2. Give the cents left over, one each, to the shares that lost the most in rounding.
3. On a tie, the person listed first gets the cent.

Example: €10.00 split three ways → 3.34, 3.33, 3.33.

## 6. Settle up — planned

Choose who paid and show how much each other person owes them.

## 7. Tip — planned

Optionally add a tip as a percentage (the group usually leaves ~10% in cash), reported
separately because it is not part of the card payment.

## API

`POST /api/split`

```json
{
  "people": ["Pablo", "Sara"],
  "items": [{ "name": "Paella marisco", "unitPrice": "32.00", "units": [["Pablo", "Sara"]] }],
  "total": "28.80",
  "discount": { "type": "percent", "value": "10" }
}
```

`units` has one entry per unit bought (so its length is the quantity), each listing the
people who share that unit. Money is sent and returned as strings.

`200` returns `itemsTotal`, `subtotal`, `discount`, `total` and, per person, `name`,
`beforeDiscount` (at menu prices, rounded for display), `share` (what they spent) and
`lines` (`item`, `quantity` as a fraction, `cost`). Input the user can fix returns `422`
with `{"error": "..."}`, and a body that isn't JSON returns `400`.

## Worked example (this dinner)

*Load example dinner* on the page fills in `receipt.txt` with who had what from
`group-chat.md`. Ana paid €97.74 after a €10.86 (10%) discount:

| Item | Price | Who |
|---|---|---|
| Menú del día ×3 | 13.50 each | Luis, Marta, Ana (one each) |
| Paella marisco | 32.00 | Pablo + Sara (shared) |
| Rioja crianza | 22.00 | Luis, Pablo, Sara, Ana (shared) |
| Agua mineral ×2 | 2.20 each | Marta, Sara (one each) |
| Tarta de queso | 6.50 | Marta, Pablo, Sara, Ana (shared) |
| Café solo ×2 | 1.60 each | Pablo, Ana (one each) |

| Person | At menu prices | Spent |
|---|---|---|
| Luis | 19.000 | **17.10** |
| Marta | 17.325 | **15.60** |
| Pablo | 24.725 | **22.25** |
| Sara | 25.325 | **22.79** |
| Ana | 22.225 | **20.00** |
| **Total** | **108.600** | **97.74** |

Marta, Pablo, Sara and Ana each come to x.xx25 before rounding, so they tie for the one
leftover cent, and Marta, listed first of them, gets it. This exact result is checked by
`TestDinner` in `internal/split/split_test.go`.
