# Lotwise redesign: notes (27 Nov 2026)

## Inventory (only Lotwise has these)
1. The name: a *lot* is the run you buy from the factory; *wise* is knowing it before you pay.
2. A sample of each product sits on a numbered shelf in Australia: Sydney B2, Brisbane A2, master in Sydney A1.
3. Product codes: CF-CN208-0385 (category, supplier, item).
4. Landed price per unit, worked line by line: FOB × fx 1.55, freight A$0.28, duty 0 with a ChAFTA certificate (5% without), broker A$350 spread over the run, GST 10%.
5. Tiers on the jug: US$3.15 from 300, US$2.70 from 1,000. Landed A$6.85 / A$5.27 / A$5.04.
6. Supplier CN208: trading company, Foshan, exporting since 2019, visited 9 Apr 2026, filmed 12 Apr 2026, scored 74 of 75.
7. Sample: A$25, leaves the shelf within 2 business days, 14 days to decide, fee credited back within 90 days.
8. Lot: MOQ 300, 36 days to make, FOB Guangzhou, 30% deposit, inspection against the sample you held (A$470).
9. Membership: A$60 for the first three months, then A$45 a month or A$450 a year. Factories pay 5%; no fee on orders. ABN checked, active within one business day.
10. Materials of its world: Dexion-style orange pallet beams, steel uprights, kraft cartons printed in one ink, hazard striping at loading bays, shelf labels.
11. Footage: factory floors, racking aisles, sample picker, QC tablet, conveyor rollers (licensed stock, captioned "Illustrative footage").

## Argument
- Hero: you can hold the product before you buy the lot → a sample on a shelf in Sydney or Brisbane, A$25.
- Showcase: the price you see is the price landed at your door → live tier switch, every line of the landed sum.
- How it works: visit → shelve → send → decide → ship → the real days and fees.
- Proof: every listing discloses the same facts → the list of fields a listing carries.
- Pricing: membership, no fee on orders → A$45 monthly / A$450 yearly, A$60 first quarter.
- FAQ: the questions a buyer asks before the first sample.
- CTA: start with one unit.

## Direction
Dealt `split-stage` (seed 233889690) from split-stage / page-is-the-object / pinned-poster.
Chose split-stage: the fixed half *is* the sample you hold while you read. Rejected page-is-the-object: it is the receipt idea the owner already turned down.
Redraw: how-it-works itinerary-on-a-slip → one-verb-at-a-time. Reason: a zigzag receipt slip repeats the rejected Docket direction; the verb panels also break the split once, full width, carried by our own footage.
Palette: kept the dealt proportions (one dominant ground, a dark field and a white field alternating, accent on small things only); colours taken from the subject instead of forest/lime (lime on dark green is the near-black + acid accent tell): kraft carton ground, carton-ink black, steel field, cold white field, hazard yellow accent.

## Idea
On this page, **the one unit kept on shelf B2 in Sydney** becomes **the fixed half**: the sample stays in view, in your hands, the whole time you read about the lot.
Competitor test: Alibaba, Faire, a Sydney sourcing agent: none keeps the unit on a shelf here. Passes.
Live thing: switch the run (300 / 1,000 / 3,000) and the landed price per unit is recalculated with every line shown, while the lot stacks up behind the sample in 3D.

## Motion grammar (goods only move three ways)
- **Lift**: things arrive by being picked up. Entrances rise 24px with opacity, 640ms, ease-out, staggered 70ms.
- **Roll**: things travel on rollers at a steady speed. Stripe band, link underlines, page transitions, price digits rolling like a counter wheel. 520ms, ease-in-out.
- **Stack**: things are set down and settle. Cartons in 3D, button press (2px down, settle back), the sealed carton (Lottie).
- **Light** (the one loud move, from the sheet): the fixed photograph crossfades over 1.6s as chapters change.
Reduced motion: every move ends at its final state; no travel, no crossfade loop, 3D still and draggable.
