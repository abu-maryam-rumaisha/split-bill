// Package split works out how much each person spent on a shared bill.
//
// All arithmetic is exact (math/big.Rat). Only the final shares are rounded to
// cents, and they are rounded so that they add up exactly to the total paid.
package split

import (
	"fmt"
	"math/big"
	"regexp"
	"sort"
	"strings"
)

// DiscountType says how Discount.Value is expressed.
type DiscountType string

const (
	// DiscountAmount is a money amount taken off the bill, e.g. "10.86".
	DiscountAmount DiscountType = "amount"
	// DiscountPercent is a percentage of the subtotal, e.g. "10" for 10%.
	DiscountPercent DiscountType = "percent"
)

// Request is everything the user enters.
type Request struct {
	People   []string `json:"people"`
	Items    []Item   `json:"items"`
	Total    string   `json:"total"`
	Discount Discount `json:"discount"`
}

// Item is one line of the receipt. Its quantity is len(Units).
type Item struct {
	Name      string `json:"name"`
	UnitPrice string `json:"unitPrice"`
	// Units has one entry per unit bought, listing the people who share that
	// unit. A unit shared by n people costs each of them UnitPrice/n.
	Units [][]string `json:"units"`
}

// Discount is the discount printed on the receipt.
type Discount struct {
	Type  DiscountType `json:"type"`
	Value string       `json:"value"`
}

// Result is the calculated split. Money values are strings with two decimals.
type Result struct {
	ItemsTotal string        `json:"itemsTotal"`
	Subtotal   string        `json:"subtotal"`
	Discount   string        `json:"discount"`
	Total      string        `json:"total"`
	People     []PersonShare `json:"people"`
}

// PersonShare is what one person had and what they spent.
type PersonShare struct {
	Name string `json:"name"`
	// BeforeDiscount is the person's items at menu prices, rounded for display.
	BeforeDiscount string `json:"beforeDiscount"`
	// Share is what the person spent: their part of the total paid.
	Share string `json:"share"`
	Lines []Line `json:"lines"`
}

// Line is one item a person had.
type Line struct {
	Item string `json:"item"`
	// Quantity is how many units the person had, as a fraction: "1", "1/2", "3/4".
	Quantity string `json:"quantity"`
	Cost     string `json:"cost"`
}

// Error is a problem with the request that the user can fix.
type Error struct{ msg string }

func (e *Error) Error() string { return e.msg }

func errorf(format string, args ...any) error {
	return &Error{msg: fmt.Sprintf(format, args...)}
}

var (
	moneyRe   = regexp.MustCompile(`^\d+(\.\d{1,2})?$`)
	percentRe = regexp.MustCompile(`^\d+(\.\d+)?$`)
	hundred   = big.NewRat(100, 1)
	oneCent   = big.NewRat(1, 100)
)

// parseNumber accepts "13.50" and the Spanish "13,50".
func parseNumber(field, value string, re *regexp.Regexp, example string) (*big.Rat, error) {
	s := strings.ReplaceAll(strings.TrimSpace(value), ",", ".")
	if !re.MatchString(s) {
		return nil, errorf("%s: %q is not a number like %s", field, value, example)
	}
	r, ok := new(big.Rat).SetString(s)
	if !ok {
		return nil, errorf("%s: %q is not a number like %s", field, value, example)
	}
	return r, nil
}

func parseMoney(field, value string) (*big.Rat, error) {
	return parseNumber(field, value, moneyRe, "12.50")
}

func money(r *big.Rat) string { return r.FloatString(2) }

// Calculate splits the bill. Every error it returns is an *Error.
func Calculate(req Request) (*Result, error) {
	people, index, err := parsePeople(req.People)
	if err != nil {
		return nil, err
	}

	total, err := parseMoney("Total", req.Total)
	if err != nil {
		return nil, err
	}

	// spent[p] is what person p had at menu prices; lines[p] details it.
	spent := make([]*big.Rat, len(people))
	for i := range spent {
		spent[i] = new(big.Rat)
	}
	type lineAcc struct{ qty, cost *big.Rat }
	lines := make([]map[int]*lineAcc, len(people))
	for i := range lines {
		lines[i] = map[int]*lineAcc{}
	}

	if len(req.Items) == 0 {
		return nil, errorf("Add at least one item")
	}
	itemsTotal := new(big.Rat)
	for i, item := range req.Items {
		name := strings.TrimSpace(item.Name)
		label := fmt.Sprintf("Item %d", i+1)
		if name != "" {
			label = fmt.Sprintf("Item %d (%s)", i+1, name)
		} else {
			return nil, errorf("%s: enter a name", label)
		}
		price, err := parseMoney(label+" price", item.UnitPrice)
		if err != nil {
			return nil, err
		}
		if len(item.Units) == 0 {
			return nil, errorf("%s: quantity must be at least 1", label)
		}
		for u, sharers := range item.Units {
			unitLabel := label
			if len(item.Units) > 1 {
				unitLabel = fmt.Sprintf("%s, unit %d", label, u+1)
			}
			if len(sharers) == 0 {
				return nil, errorf("%s: choose who had it", unitLabel)
			}
			seen := map[int]bool{}
			for _, s := range sharers {
				p, ok := index[strings.TrimSpace(s)]
				if !ok {
					return nil, errorf("%s: %q is not one of the people", unitLabel, s)
				}
				if seen[p] {
					return nil, errorf("%s: %s is listed twice", unitLabel, people[p])
				}
				seen[p] = true
			}
			portion := new(big.Rat).SetFrac64(1, int64(len(sharers)))
			cost := new(big.Rat).Mul(price, portion)
			for p := range seen {
				spent[p].Add(spent[p], cost)
				acc, ok := lines[p][i]
				if !ok {
					acc = &lineAcc{qty: new(big.Rat), cost: new(big.Rat)}
					lines[p][i] = acc
				}
				acc.qty.Add(acc.qty, portion)
				acc.cost.Add(acc.cost, cost)
			}
			itemsTotal.Add(itemsTotal, price)
		}
	}
	if itemsTotal.Sign() == 0 {
		return nil, errorf("The items add up to 0.00; enter their prices")
	}

	subtotal, discount, err := subtotalFrom(total, req.Discount)
	if err != nil {
		return nil, err
	}
	diff := new(big.Rat).Sub(subtotal, itemsTotal)
	if diff.Abs(diff).Cmp(oneCent) > 0 {
		return nil, errorf(
			"The items add up to %s, but the total plus the discount gives a subtotal of %s. Check the prices, the total and the discount.",
			money(itemsTotal), money(subtotal))
	}

	// Each person pays their fraction of the items, applied to the total paid.
	// This spreads the discount in proportion to what each person had.
	exact := make([]*big.Rat, len(people))
	ratio := new(big.Rat).Quo(total, itemsTotal)
	for p := range people {
		exact[p] = new(big.Rat).Mul(spent[p], ratio)
	}
	cents := roundToCents(exact, total)

	res := &Result{
		ItemsTotal: money(itemsTotal),
		Subtotal:   money(subtotal),
		Discount:   money(discount),
		Total:      money(total),
		People:     make([]PersonShare, len(people)),
	}
	for p, name := range people {
		share := PersonShare{
			Name:           name,
			BeforeDiscount: money(spent[p]),
			Share:          money(big.NewRat(cents[p], 100)),
			Lines:          []Line{},
		}
		for i := range req.Items {
			if acc, ok := lines[p][i]; ok {
				share.Lines = append(share.Lines, Line{
					Item:     strings.TrimSpace(req.Items[i].Name),
					Quantity: acc.qty.RatString(),
					Cost:     money(acc.cost),
				})
			}
		}
		res.People[p] = share
	}
	return res, nil
}

func parsePeople(names []string) ([]string, map[string]int, error) {
	if len(names) == 0 {
		return nil, nil, errorf("Add at least one person")
	}
	people := make([]string, len(names))
	index := make(map[string]int, len(names))
	for i, n := range names {
		name := strings.TrimSpace(n)
		if name == "" {
			return nil, nil, errorf("Person %d: enter a name", i+1)
		}
		if _, dup := index[name]; dup {
			return nil, nil, errorf("%s is listed twice; give each person a different name", name)
		}
		people[i] = name
		index[name] = i
	}
	return people, index, nil
}

// subtotalFrom works back from the total paid and the discount to the
// subtotal before the discount. It returns the subtotal and the discount amount.
func subtotalFrom(total *big.Rat, d Discount) (*big.Rat, *big.Rat, error) {
	switch d.Type {
	case DiscountAmount, "":
		amount := new(big.Rat)
		if strings.TrimSpace(d.Value) != "" {
			var err error
			if amount, err = parseMoney("Discount", d.Value); err != nil {
				return nil, nil, err
			}
		}
		return new(big.Rat).Add(total, amount), amount, nil
	case DiscountPercent:
		pct := new(big.Rat)
		if strings.TrimSpace(d.Value) != "" {
			var err error
			if pct, err = parseNumber("Discount", d.Value, percentRe, "10"); err != nil {
				return nil, nil, err
			}
		}
		if pct.Cmp(hundred) >= 0 {
			return nil, nil, errorf("Discount: a percentage must be below 100")
		}
		// total = subtotal × (1 − pct/100)
		keep := new(big.Rat).Sub(big.NewRat(1, 1), new(big.Rat).Quo(pct, hundred))
		subtotal := new(big.Rat).Quo(total, keep)
		return subtotal, new(big.Rat).Sub(subtotal, total), nil
	default:
		return nil, nil, errorf("Discount: type must be %q or %q", DiscountAmount, DiscountPercent)
	}
}

// roundToCents rounds each exact share down to a cent, then hands out the
// cents left over, one each, to the shares that lost the most in rounding
// (ties go to whoever is listed first). The result adds up exactly to total.
func roundToCents(exact []*big.Rat, total *big.Rat) []int64 {
	totalCents := new(big.Rat).Mul(total, hundred).Num().Int64() // total has at most 2 decimals
	cents := make([]int64, len(exact))
	fracs := make([]*big.Rat, len(exact))
	var sum int64
	for i, e := range exact {
		c := new(big.Rat).Mul(e, hundred)
		floor := new(big.Int).Quo(c.Num(), c.Denom()) // shares are never negative
		cents[i] = floor.Int64()
		fracs[i] = c.Sub(c, new(big.Rat).SetInt(floor))
		sum += cents[i]
	}
	order := make([]int, len(exact))
	for i := range order {
		order[i] = i
	}
	sort.SliceStable(order, func(a, b int) bool { return fracs[order[a]].Cmp(fracs[order[b]]) > 0 })
	for k := int64(0); k < totalCents-sum; k++ {
		cents[order[k]]++
	}
	return cents
}
