# Lab 45 · Which pulses change verdict after rounding?

[Lab](index.html?lang=en#durationLab) · [中文](duration.md) · [Pulse gate](gate.en.md) · [Time bound](pulse.en.md)

![First request and ceiling losses at 14762 mV in profile 0](duration.png)

## Start with one request

Select **Remainder 1**. At 14762 mV in profile 0, the direct duration test passes 6,424,627,232 timing tuples. Rounding up passes 6,422,774,304, a loss of 1,852,928. Click a populated bar for the first tuple in that bin. Select **Last**, then enter index 0. The first request lasts 1024 clocks, with no tail and an RC floor of 1025 clocks.

Select **Trace gate** to send this request to lab 44 with cancellation disabled. Division gives 1023 with remainder 1, rounded up to 1024 ticks. The lookup limit is 14761 mV, so the gate stays low. The direct budget of 1024/1025 permits 14773 mV. Both calculations use the same mechanical energy lower bound.

Select **Floor overreach**. Index 832 requests 128 clocks with zero tail and an RC floor of 127. Rounding down permits 14663 mV, while the direct limit is 14662 mV. Lab 41 loses the displacement guarantee. Actual contact depends on the dynamics.

## What the counts mean

For each profile and voltage, take request N=1…8191, tail B=0…63 and RC floor r=1…16383, all in clocks. Write n=N+B and x=n/r. There are 8,588,361,792 tuples. Over eight profiles and 1…24000 mV the first three rows partition the 330,091,105,232 extra passes of the floor policy relative to the ceiling policy in [lab 44](gate.en.md). The last row goes in the opposite direction. Count each input once, assuming acceptance and no cancellation.

| Selection | Condition | Five-field combinations |
| --- | --- | ---: |
| Ceiling loss | Direct passes and ceiling fails | 165,204,435,004 |
| Floor excess | x≤8, floor passes and direct is inconclusive | 164,876,654,698 |
| Outside horizon | x>8 and floor passes at the final tick | 10,015,530 |
| Rounds to zero | Ceiling passes and floor gives an invalid zero width | 133,670,400,000 |

The zero-width table entry reads 24000 mV but the gate rejects a zero width. This occurs for 696200 tuples per profile and voltage. The direct formula passes 1,347,025,603,148,256 combinations. The ceiling passes 1,346,860,398,713,252. These are grid counts without a probability model.

## Why two fractions suffice

Of the 192000 profile and voltage pairs, 47693 pass through x=8 and use the marker (8,1,0,0). For every other pair, the [solver](../src/duration.mjs) finds a passing a/b and a failing c/d. The floating-point inverse only guides the search. Both endpoints must be confirmed by the [outward-rounded energy test](../src/gate.mjs). A pass requires the upper bound on cost to lie strictly below the mechanical energy floor. A failure requires the lower bound on cost to reach or exceed that floor. Any unresolved comparison stops the computation.

The endpoints must satisfy bc−ad=1 and b+d>16383. If a/b<n/r<c/d then both bn−ar and cr−dn are positive integers. Hence

~~~text
r = d(bn−ar) + b(cr−dn) ≥ d+b > 16383
~~~

This contradicts the register limit. By monotonicity the direct test reduces to bn≤ar. The endpoints can have numerators larger than 8254. Actual tuples must still obey the clock limits. The last passing tick is w=⌊1024a/b⌋ because 1024 is within the denominator bound.

## How to recover a request by index

At each r the direct, ceiling and floor upper bounds on n are

~~~text
D = floor(a r / b)
U = floor(w r / 1024)
L = floor(((w+1) r − 1) / 1024)
~~~

The three extra-pass intervals are (U,D], (D,min(L,8r)] and (8r,L]. The zero-width interval is (0,⌊(r−1)/1024⌋]. Intersect all four with 1…8254. Write H(t)=t(t+1)/2 for positive t and zero otherwise. The number of input pairs with N+B≤t is

~~~text
P(t) = H(t) − H(t−64) − H(t−8191) + H(t−8255)
~~~

The difference in P at the ends of each interval gives its row count. Every bound is the floor of a linear function of r. Restrict each term H to its positive range. The browser sums f, i f and f² by Euclidean recursion, with f=⌊(A i+C)/M⌋. Remove whole quotients, then swap axes. For 0≤i<n₀ and 0≤A,C<M the maximum height is h=f(n₀−1). Stop if h=0. Otherwise column j+1 begins at gⱼ=⌊(Mj+M−C+A−1)/A⌋ and

~~~text
Σ f   = n₀ h − Σ g
Σ i f = h n₀(n₀−1)/2 − (Σ g² − Σ g)/2
Σ f²  = n₀ h² − 2 Σ j g − Σ g
~~~

Binary searches on cumulative counts locate r and then n. At a given n, tails start at max(0,n−8191) and increase by one. The solver obtains B, recovers N and verifies the original zero-based index. Empty groups have no request. If a valid command-line index exceeds the group length the record retains that requested value and reports the actual last index.

## Offline verification

~~~text
node --test tests/duration.test.mjs
node tools/duration.mjs --case most
node tools/duration.mjs --profile 2 --mv 22856 --group floorExcess --rank 8381912
node tools/duration.mjs --csv
node tools/duration.mjs --case extra --record | python -B duration/replay.py -
node duration/audit.mjs
g++ -std=c++17 -O3 duration/count.cpp -o duration-count.exe
python -B duration/reference.py duration-count.exe
~~~

Pass **Check record JSON** to `python -B duration/replay.py FILE`. The [independent checker](../duration/replay.py) uses 70-digit decimal arithmetic for the two endpoints, scans 16383 RC floors and verifies the selected index and request. The full [reference](../duration/reference.py) uses a 55-digit inverse and continued fractions. [C++](../duration/count.cpp) builds the histogram by enumerating all request and tail pairs, then scans r until the counts saturate or the register limit is reached. The [audit](../duration/audit.mjs) verifies source digests and compares four endpoint integers and four counts for all 192000 rows. Both paths use the mechanical energy data from lab 41.
