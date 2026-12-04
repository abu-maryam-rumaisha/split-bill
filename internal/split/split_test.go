package split

import (
	"errors"
	"strings"
	"testing"
)

// dinner is receipt.txt with who had what from group-chat.md.
func dinner() Request {
	return Request{
		People: []string{"Luis", "Marta", "Pablo", "Sara", "Ana"},
		Items: []Item{
			{Name: "Menú del día", UnitPrice: "13,50", Units: [][]string{{"Luis"}, {"Marta"}, {"Ana"}}},
			{Name: "Paella marisco", UnitPrice: "32.00", Units: [][]string{{"Pablo", "Sara"}}},
			{Name: "Rioja crianza", UnitPrice: "22.00", Units: [][]string{{"Luis", "Pablo", "Sara", "Ana"}}},
			{Name: "Agua mineral", UnitPrice: "2.20", Units: [][]string{{"Marta"}, {"Sara"}}},
			{Name: "Tarta de queso", UnitPrice: "6.50", Units: [][]string{{"Marta", "Pablo", "Sara", "Ana"}}},
			{Name: "Café solo", UnitPrice: "1.60", Units: [][]string{{"Pablo"}, {"Ana"}}},
		},
		Total:    "97.74",
		Discount: Discount{Type: DiscountAmount, Value: "10.86"},
	}
}

func shares(t *testing.T, res *Result) map[string]string {
	t.Helper()
	m := map[string]string{}
	for _, p := range res.People {
		m[p.Name] = p.Share
	}
	return m
}

func TestDinner(t *testing.T) {
	for _, d := range []Discount{
		{Type: DiscountAmount, Value: "10.86"},
		{Type: DiscountPercent, Value: "10"},
	} {
		req := dinner()
		req.Discount = d
		res, err := Calculate(req)
		if err != nil {
			t.Fatalf("%s discount: %v", d.Type, err)
		}
		if res.ItemsTotal != "108.60" || res.Subtotal != "108.60" || res.Discount != "10.86" || res.Total != "97.74" {
			t.Errorf("%s discount: totals = %+v", d.Type, res)
		}
		// Marta, Pablo, Sara and Ana each come to x.xx25; the one leftover cent
		// goes to the first of them in the list, Marta.
		want := map[string]string{"Luis": "17.10", "Marta": "15.60", "Pablo": "22.25", "Sara": "22.79", "Ana": "20.00"}
		got := shares(t, res)
		for name, w := range want {
			if got[name] != w {
				t.Errorf("%s discount: %s = %s, want %s", d.Type, name, got[name], w)
			}
		}
	}
}

func TestDinnerLines(t *testing.T) {
	res, err := Calculate(dinner())
	if err != nil {
		t.Fatal(err)
	}
	sara := res.People[3]
	if sara.BeforeDiscount != "25.33" { // 25.325 exactly
		t.Errorf("Sara before discount = %s", sara.BeforeDiscount)
	}
	want := []Line{
		{Item: "Paella marisco", Quantity: "1/2", Cost: "16.00"},
		{Item: "Rioja crianza", Quantity: "1/4", Cost: "5.50"},
		{Item: "Agua mineral", Quantity: "1", Cost: "2.20"},
		{Item: "Tarta de queso", Quantity: "1/4", Cost: "1.63"},
	}
	if len(sara.Lines) != len(want) {
		t.Fatalf("Sara lines = %+v", sara.Lines)
	}
	for i := range want {
		if sara.Lines[i] != want[i] {
			t.Errorf("Sara line %d = %+v, want %+v", i, sara.Lines[i], want[i])
		}
	}
}

func TestOnePersonSeveralUnits(t *testing.T) {
	res, err := Calculate(Request{
		People: []string{"A", "B"},
		Items: []Item{
			{Name: "Beer", UnitPrice: "3", Units: [][]string{{"A"}, {"A"}, {"B"}}},
		},
		Total: "9",
	})
	if err != nil {
		t.Fatal(err)
	}
	if got := shares(t, res); got["A"] != "6.00" || got["B"] != "3.00" {
		t.Errorf("shares = %v", got)
	}
	if q := res.People[0].Lines[0].Quantity; q != "2" {
		t.Errorf("A quantity = %s", q)
	}
}

func TestRoundingAddsUpToTotal(t *testing.T) {
	res, err := Calculate(Request{
		People: []string{"A", "B", "C"},
		Items:  []Item{{Name: "Pizza", UnitPrice: "10.00", Units: [][]string{{"A", "B", "C"}}}},
		Total:  "10.00",
	})
	if err != nil {
		t.Fatal(err)
	}
	got := shares(t, res)
	if got["A"] != "3.34" || got["B"] != "3.33" || got["C"] != "3.33" {
		t.Errorf("shares = %v", got)
	}
}

func TestPersonWithNothing(t *testing.T) {
	res, err := Calculate(Request{
		People: []string{"A", "B"},
		Items:  []Item{{Name: "Soup", UnitPrice: "5", Units: [][]string{{"A"}}}},
		Total:  "5",
	})
	if err != nil {
		t.Fatal(err)
	}
	if b := res.People[1]; b.Share != "0.00" || len(b.Lines) != 0 {
		t.Errorf("B = %+v", b)
	}
}

func TestErrors(t *testing.T) {
	tests := []struct {
		name   string
		change func(*Request)
		want   string
	}{
		{"wrong total", func(r *Request) { r.Total = "90.00" }, "The items add up to 108.60"},
		{"wrong discount", func(r *Request) { r.Discount.Value = "5" }, "subtotal of 102.74"},
		{"bad total", func(r *Request) { r.Total = "abc" }, "Total"},
		{"three decimals", func(r *Request) { r.Total = "97.741" }, "Total"},
		{"negative price", func(r *Request) { r.Items[0].UnitPrice = "-1" }, "Menú del día) price"},
		{"percent 100", func(r *Request) { r.Discount = Discount{Type: DiscountPercent, Value: "100"} }, "below 100"},
		{"bad discount type", func(r *Request) { r.Discount.Type = "coupon" }, "type must be"},
		{"no people", func(r *Request) { r.People = nil }, "at least one person"},
		{"blank person", func(r *Request) { r.People[1] = " " }, "Person 2"},
		{"duplicate person", func(r *Request) { r.People[1] = "Luis" }, "Luis is listed twice"},
		{"unknown person", func(r *Request) { r.Items[1].Units[0] = []string{"Pedro"} }, `"Pedro" is not one of the people`},
		{"nobody had it", func(r *Request) { r.Items[3].Units[1] = nil }, "Agua mineral), unit 2: choose who had it"},
		{"same person twice", func(r *Request) { r.Items[1].Units[0] = []string{"Sara", "Sara"} }, "Sara is listed twice"},
		{"no units", func(r *Request) { r.Items[0].Units = nil }, "quantity must be at least 1"},
		{"no items", func(r *Request) { r.Items = nil }, "at least one item"},
		{"blank item", func(r *Request) { r.Items[0].Name = "" }, "Item 1: enter a name"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := dinner()
			tt.change(&req)
			_, err := Calculate(req)
			var e *Error
			if !errors.As(err, &e) {
				t.Fatalf("err = %v, want *Error", err)
			}
			if !strings.Contains(err.Error(), tt.want) {
				t.Errorf("err = %q, want it to contain %q", err, tt.want)
			}
		})
	}
}
