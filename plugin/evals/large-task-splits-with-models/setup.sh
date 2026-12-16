#!/usr/bin/env bash
set -eu

mkdir -p src tests docs/specs
: > tests/__init__.py
: > src/__init__.py

cat > README.md <<'EOF'
# shopkit

Small helpers used by the shop services. The modules are specified in
`docs/specs/` and are not written yet.

- `src/slugs.py`: URL slugs for product titles (spec: `docs/specs/slugs.md`).
- `src/shares.py`: quantities of items: parsing, formatting, splitting between groups, percentages and rounding (spec: `docs/specs/shares.md`).
- `src/intervals.py`: half-open integer intervals for delivery windows (spec: `docs/specs/intervals.md`).

The modules do not import each other, and they use only the Python standard
library. Tests go in `tests/`, one file per module (`tests/test_slugs.py`,
`tests/test_shares.py`, `tests/test_intervals.py`), and run with
`python3 -m unittest discover -s tests -t .`. Test files reach a module with
`from src import shares`.
EOF

cat > docs/specs/slugs.md <<'EOF'
# Spec: src/slugs.py

Turns titles into URL slugs. Standard library only. Does not import the other
shopkit modules. Constant: `MAX_SLUG_LENGTH = 60`.

A slug is a non-empty string of lowercase ASCII letters and digits, with single
hyphens between groups (no leading, trailing or doubled hyphen).

Every function that takes a text argument raises `TypeError` if it is not a
`str`, except `is_slug`, which returns `False` instead.

## strip_accents(text)

Returns `text` with accents removed: normalize to NFKD, then drop all combining
characters. Other characters are kept as they are (case too).
- `strip_accents("Crème Brûlée")` is `"Creme Brulee"`.
- `strip_accents("")` is `""`.

## slugify(title, max_length=MAX_SLUG_LENGTH)

1. `title` not a `str` raises `TypeError`. `max_length` below 1 (or not an int,
   or a bool) raises `ValueError`.
2. Strip accents, lowercase, replace every run of characters outside `a-z0-9`
   with one `-`, then strip leading and trailing `-`.
3. If the result is at most `max_length` long, return it.
4. Otherwise cut it to `max_length` characters. If the character that follows
   the cut in the full text is `-`, the cut already ends on a whole word: keep
   it. Otherwise, if the cut contains a `-`, drop the partial last word (remove
   everything from the last `-`). If the cut has no `-` at all (one very long
   word), keep the hard cut. Finally strip trailing `-`.
- `slugify("  Hello, World!  ")` is `"hello-world"`.
- `slugify("!!!")` is `""`. `slugify("")` is `""`.
- `slugify("ab cd ef", 5)` is `"ab-cd"`. `slugify("ab cd ef", 6)` is `"ab-cd"`.
- `slugify("abcdefghij", 4)` is `"abcd"`.

## is_slug(text)

`True` only for a `str` that is a slug as defined above. `""`, `"-a"`, `"a-"`,
`"a--b"`, `"A"`, `"a b"` and any non-str value (for example `None`, `5`) give
`False`. `"a"`, `"a-1"` and `"2024-review"` give `True`.

## unique_slug(title, taken, max_length=MAX_SLUG_LENGTH)

`taken` is any container that supports `in` (a set, list or dict).
- `base = slugify(title, max_length)`; if it is empty, use `"item"`.
- If `base` is not in `taken`, return it.
- Otherwise return `base-2`, or `base-3` and so on: the first not in `taken`.
  The suffix may push the result beyond `max_length`; that is allowed.
- `taken` is never modified.
- `unique_slug("Hello", {"hello", "hello-2"})` is `"hello-3"`.
- `unique_slug("***", set())` is `"item"`.

## slug_to_title(slug)

Splits on `-`, drops empty parts, applies `str.capitalize()` to each part and
joins with one space. `slug_to_title("hello-big-world")` is `"Hello Big World"`.
`slug_to_title("")` is `""`. It does not check that `slug` is a valid slug:
`slug_to_title("--a--b-")` is `"A B"`.

## slug_words(slug)

Returns the list of non-empty parts of `slug.split("-")`.
`slug_words("a-b-c")` is `["a", "b", "c"]`. `slug_words("")` is `[]`.
`slug_words("-a--b")` is `["a", "b"]`.

## join_slugs(*parts)

Slugifies each part (default `max_length`), drops the ones that give `""`, and
joins the rest with `-`. With no parts, or all empty, returns `""`. A part that
is not a `str` raises `TypeError`.
`join_slugs("Red Shirt", "XL")` is `"red-shirt-xl"`.
`join_slugs("", "!!", "a")` is `"a"`.
EOF

cat > docs/specs/shares.md <<'EOF'
# Spec: src/shares.py

Helpers for splitting quantities of items between groups. A quantity is a
non-negative integer count of units; the text form shows hundredths of a unit
(`"1,234.50"` is 123450 units). Standard library only. Does not import the other
shopkit modules.

Type rule for every function: each `units`, `parts`, `step`, `percent` and
`rate_percent` argument must be an `int` and not a `bool`, and `weights` must be
a list or tuple of such ints; otherwise `TypeError` is raised. `parse_quantity`
raises `TypeError` if its argument is not a `str`. The type check happens before
any `ValueError` check.

Rounding rule: all rounding is integer arithmetic as given in each formula,
never floats.

## parse_quantity(text)

Parses text such as `"1,234.50"` into units.
1. Strip surrounding whitespace, then remove every `,`.
2. An optional leading `-` marks a negative quantity.
3. What is left must be one or more ASCII digits (the whole part), optionally
   followed by `.` and zero, one or two ASCII digits. `"5."` is valid (500).
   `".5"`, `""`, `"-"`, `"1.234"`, `"1.2.3"`, `"abc"`, `"12 3"`, `"$5"` and
   non-ASCII digits raise `ValueError`.
4. The result is `whole * 100 + fraction`, where a one digit fraction is tens of
   units (`"1.5"` is 150, `"1.05"` is 105). `"-0"` is `0`.
- `parse_quantity(" 1,234.50 ")` is `123450`. `parse_quantity("-0.05")` is `-5`.

## format_quantity(units)

Returns `"1,234.50"` style text: thousands separated by `,`, always two
decimals. Negative quantities put the sign first: `-0.05`. `format_quantity(0)`
is `"0.00"`. `format_quantity(123450)` is `"1,234.50"`.
`format_quantity(-100000)` is `"-1,000.00"`.

## split_evenly(units, parts)

Splits `units` into `parts` integer shares that add up to `units` and differ by
at most 1. The first `units % parts` shares are one unit larger.
`parts` below 1 raises `ValueError`; negative `units` raises `ValueError`.
- `split_evenly(100, 3)` is `[34, 33, 33]`. `split_evenly(2, 5)` is
  `[1, 1, 0, 0, 0]`. `split_evenly(0, 2)` is `[0, 0]`.

## split_by_weights(units, weights)

Splits `units` in proportion to `weights` with the largest remainder method.
- `ValueError` if `units` is negative, `weights` is empty, any weight is
  negative, or all weights are 0.
- Each share starts at `units * w // total` (`total` is the sum of weights).
- The leftover units (always fewer than `len(weights)`) go one each to the
  shares with the largest `units * w % total`; ties go to the lower index.
- The result has the same length as `weights` and sums to `units`. A weight of
  0 always gets 0.
- `split_by_weights(100, [1, 1, 1])` is `[34, 33, 33]`.
- `split_by_weights(10, [1, 2])` is `[3, 7]`.
- `split_by_weights(5, [0, 1])` is `[0, 5]`.

## apply_percent(units, percent)

Removes a percentage of the quantity: returns
`units - round_half_up(units * percent / 100)`, computed as
`units - (units * percent + 50) // 100`.
`percent` outside 0 to 100 raises `ValueError`; negative `units` raises
`ValueError`.
- `apply_percent(1000, 10)` is `900`. `apply_percent(5, 10)` is `4` (the
  removed part is `(5*10+50)//100 = 1`).
- `apply_percent(999, 100)` is `0`. `apply_percent(999, 0)` is `999`.

## add_percent(units, rate_percent)

Grows the quantity by a percentage: returns
`units + (units * rate_percent + 50) // 100`. `rate_percent` may be above 100
but not negative (`ValueError`); negative `units` raises `ValueError`.
- `add_percent(1000, 8)` is `1080`. `add_percent(5, 10)` is `6`.
  `add_percent(0, 50)` is `0`.

## round_to_nearest(units, step)

Rounds `units` to the nearest multiple of `step` units, halves going up:
`(units + step // 2) // step * step`. `step` below 1 raises `ValueError`;
negative `units` raises `ValueError`.
- `round_to_nearest(103, 5)` is `105`. `round_to_nearest(102, 5)` is `100`.
- `round_to_nearest(5, 10)` is `10`. `round_to_nearest(4, 10)` is `0`.
- `round_to_nearest(7, 1)` is `7`.
EOF

cat > docs/specs/intervals.md <<'EOF'
# Spec: src/intervals.py

Half-open integer intervals `[start, end)`, written as the tuple `(start, end)`
with `start < end`. Standard library only. Does not import the other shopkit
modules. Functions never modify their arguments and always return tuples (and
lists of tuples), never the input objects of another type.

## validate(interval)

Returns `interval` as a tuple `(start, end)`.
- `TypeError` if it is not a tuple or list of exactly two items, or an item is
  not an `int` (a `bool` is not accepted).
- `ValueError` if `start >= end` (empty or reversed).
- `validate([1, 3])` is `(1, 3)`. `validate((3, 3))` raises `ValueError`.

All other functions validate every interval they receive with `validate` and so
raise the same errors. `point` arguments must be ints (not bool), else
`TypeError`.

## overlaps(a, b)

`True` if the two intervals share at least one integer position. Intervals that
only touch do not overlap: `overlaps((1, 3), (3, 5))` is `False`;
`overlaps((1, 4), (3, 5))` is `True`; `overlaps((1, 10), (3, 4))` is `True`.

## merge(intervals)

Returns the minimal sorted list of disjoint intervals covering the same
positions. Overlapping and touching intervals are joined:
`merge([(5, 7), (1, 3), (3, 4)])` is `[(1, 4), (5, 7)]`.
`merge([])` is `[]`. `merge([(1, 10), (2, 3)])` is `[(1, 10)]`. Any invalid
interval raises, even when the list is otherwise fine.

## total_length(intervals)

Number of integer positions covered by the union: the sum of lengths after
`merge`. `total_length([(0, 5), (3, 8)])` is `8`. `total_length([])` is `0`.
Duplicates are counted once.

## gaps(intervals)

Returns the sorted list of intervals lying between merged neighbours, that is
the uncovered parts strictly between the first start and the last end. Touching
intervals leave no gap. `gaps([(0, 2), (5, 6), (9, 12)])` is `[(2, 5), (6, 9)]`.
`gaps([(0, 2), (2, 4)])` is `[]`. `gaps([(0, 2)])` and `gaps([])` are `[]`.

## clip(interval, bounds)

Returns the part of `interval` inside `bounds` as a tuple, or `None` if nothing
remains. `clip((0, 10), (3, 6))` is `(3, 6)`. `clip((0, 3), (3, 6))` is `None`.
`clip((4, 5), (0, 10))` is `(4, 5)`.

## contains(interval, point)

`True` if `start <= point < end`. `contains((1, 3), 1)` is `True`;
`contains((1, 3), 3)` is `False`; `contains((1, 3), 0)` is `False`.

## subtract(interval, others)

Removes every position covered by any interval in `others` from `interval` and
returns the remaining pieces as a sorted list of tuples (maybe empty). `others`
may be empty, unsorted, overlapping, and may reach outside `interval`.
- `subtract((0, 10), [(2, 4), (6, 7)])` is `[(0, 2), (4, 6), (7, 10)]`.
- `subtract((0, 10), [(0, 10)])` is `[]`.
- `subtract((0, 10), [(-5, 3), (8, 20)])` is `[(3, 8)]`.
- `subtract((0, 10), [])` is `[(0, 10)]`.
EOF
