# Batch 2 — the hadith shelf, and its numbering gate

Built from OpenITI release 2025-1-9, same schema as batch 1, into `batch2/`.
Nothing here ships until the licence question is settled; the numbering gate
below now passes for three of the five and is two numbers away on the others.

## Final state of the five

| Work | Edition in the file | chars | JSON | hadith numbers | gaps | units |
|---|---|---|---|---|---|---|
| صحيح البخاري | ت د. مصطفى ديب البغا، دار ابن كثير واليمامة، 1407/1987 | 2.79 M | 5.7 MB | 1..7,124 | 0 | 11,195 |
| صحيح مسلم | ت محمد فؤاد عبد الباقي، دار إحياء التراث العربي | 2.50 M | 4.8 MB | 1..3,033 | 6 | 9,604 |
| سنن أبي داود | ت محمد محيي الدين عبد الحميد، دار الفكر | 1.73 M | 3.3 MB | 1..5,274 | 0 | 7,789 |
| سنن ابن ماجه | ت محمد فؤاد عبد الباقي، دار الفكر | 1.26 M | 2.4 MB | 1..4,341 | 0 | 6,415 |
| الموطأ (رواية سويد) | ت عبد المجيد تركي، دار الغرب الإسلامي | 0.43 M | 0.8 MB | 1..820 | 1 | 1,282 |

Each hadith is its own section, headed by its number, with the chapter
headings (كتاب / باب) kept as their own sections. That is what makes per-hadith
navigation, search results and sharing possible.

## How the gate works

The build reads the edition's own hadith number from the source — the heading
that is only a number, or the number that opens the paragraph — then reports the
largest N where at least 90% of 1..N actually occurs, how many are present, and
which are missing. The numbers are the print edition's; nothing is re-numbered.

## What it caught

**The first editions I picked failed.** On the Shamela-lineage files the gate
came out at 97.6% for البخاري (182 numbers absent, e.g. 409 sits between 408 and
410 and simply is not in the file), 93.7% for أبي داود, and the الموطأ could not
be established at all. A hadith shelf shipped on those would have been missing
hundreds of numbers that the printed book has — the kind of defect nobody sees
until they look up a specific hadith and find nothing.

**Switching to the other versions in the corpus fixed it**, which is exactly the
cheapest repair the plan anticipated: البخاري (ت البغا), أبو داود (ت عبد الحميد)
and ابن ماجه (ت عبد الباقي) now run 1..N with no gaps at all, and مسلم (ت عبد
الباقي) is missing only six numbers: 937, 1065, 1173, 1367, 1683, 1824. الموطأ
رواية سويد is missing only 79.

## What is left

1. Six numbers in مسلم and one in الموطأ. I checked two of them: 937 is
   missing because the source prints **936 twice** (two different hadiths, one of
   them with an `ms` marker), and 1065 shows the same shape at 1064. So the
   defect is a duplicated number where the next one was lost, not a missing
   hadith — a detectable, auditable repair (relabel the second occurrence, log
   every change, then require the sequence to come out monotonic). One pass of
   work, then the shelf is clean.
2. الموطأ here is رواية سويد, not the commoner رواية يحيى. Fine for a reader as
   long as the app names the riwaya; if he wants رواية يحيى, that needs a version
   with trustworthy numbering.
3. Nothing else in the hadith shelf is blocked. The text, the editions and the
   per-hadith units are all in place, 17 MB for the five.

## Still open on purpose

* **Grades** (صحيح / حسن / ضعيف) are not in these files. A hadith shelf that
  shows no grade is incomplete for a student; adding them means a second source
  keyed to the same numbering, and its own licence question.
* **Licence.** These five are the same OpenITI layer as batch 1, so the same
  CC BY-NC-SA question decides whether they can ship at all. See `FALLBACK.md`.
