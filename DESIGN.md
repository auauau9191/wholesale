# Lotwise Round 4

The approved reference is the fourth round in [the concept folder](docs/rebuild/concepts-r3/NOTES.md). The directory still carries the third round's name. Use the working guide at `/design` to inspect type, materials, quantity changes, form fields and billing controls. All examples there use demonstration data.

## Surfaces and type

Use STIX Two Text, regular for headlines and reading, semibold for actions. Set numbers in tabular figures and keep labels adjacent to inputs. Use a square outline, a visible keyboard focus indicator and a minimum of 16px for inputs on phones.

| Material | Colour | Use |
| --- | --- | --- |
| Ink | #15130f | Text, active navigation and actions |
| Kraft | #c6a06d | Navigation and introductions |
| Paper | #eef0f0 | Work areas and forms |
| Graphite | #24282b | Inverse panels with light text |
| Stripe | #ffd400 with ink | Section boundary and action accent |

Use the original textures in the concept folder. Keep illustrative media labelled in the visible language. Product records, balances and queues come from their existing data services. A text label must convey the state independently of colour. Keep physical labels legible in black and white.

## Layouts

- The public documents use `src/storefront/` and [the original motion reference](docs/rebuild/concepts-r3/MOTION.md). Account forms and recovery states share the access layout.
- The main app uses `src/styles/workspace.css`, shared type, Tailwind tokens and a common navigation layout. At widths under 1024px use the modal navigation and member shortcuts. Support Escape, a visible close button and keyboard focus return.
- Member search and sample credits share the catalogue lead. The team console keeps the language and hub controls together. Keep dense tables scrollable inside their own panels.
- Field, inventory, pilot and expansion share a separately cached app shell. Only static assets belong in its offline manifest. Include both Latin character sets for Turkish. Keep the staging notice visible.
- The earlier Docket experiments remain in source history. The current design guide uses the real estimate function with fixed demo inputs.

## Verification

Build the main app before the field bundle because the main build replaces `dist`. Run `npm run test:release` with PostgreSQL 16 and Playwright installed. For the full dashboard tour run `node scripts/qa/expansion-member.mjs --workspace` after building, with `FIELD_TEST_DB` pointing to a disposable PostgreSQL cluster on 127.0.0.1. The fixture creates and drops its own database. It does not need a hosted account.

Use `scripts/qa/check.mjs` and `scripts/qa/storefront.mjs` on the local production preview. Review small and large screenshots and check the field sign-in after an offline reload. Browser simulation does not establish physical device or printer compatibility.
