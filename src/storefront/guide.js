// Inline module on the standalone guide. ABN helpers are shared with the application.
/* global formatAbn, isValidAbn, abnDigits */
const find = (selector) => document.querySelector(selector);
const example = find("#example");
const prices = JSON.parse(find("#estimates").textContent);
const quantities = document.querySelectorAll("#quantities button");
const costs = document.querySelectorAll(".lw-estimate dd");
let index = 1;
function renderExample() {
  const tiers = prices[example.selectedIndex];
  const tier = tiers[index];
  find(".lw-estimate h3").textContent = example.value;
  quantities.forEach((button, i) => {
    button.textContent = tiers[i].qty;
    button.setAttribute("aria-pressed", String(i === index));
  });
  costs.forEach((amount, i) => {
    amount.textContent = tier.costs[i];
  });
  find("#total").textContent =
    tier.qty + " units · " + tier.total + " before inspection";
}
example.addEventListener("change", renderExample);
quantities.forEach((button, i) =>
  button.addEventListener("click", () => {
    index = i;
    renderExample();
  }),
);
const breakdown = find("#breakdown");
breakdown.addEventListener("click", () => {
  const show = breakdown.getAttribute("aria-expanded") !== "true";
  breakdown.setAttribute("aria-expanded", String(show));
  breakdown.textContent = show ? "Hide breakdown" : "Show breakdown";
  costs.forEach((amount, i) => {
    amount.parentElement.hidden = !show && i < costs.length - 1;
  });
});
const cycle = document.querySelectorAll("#billing button");
cycle.forEach((button, i) =>
  button.addEventListener("click", () => {
    cycle.forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
    find("#cycle").textContent =
      "After the first three months, " +
      (i ? "A$450 per year." : "A$45 per month.");
  }),
);
const input = find("#abn");
input.addEventListener("input", () => {
  const digits = abnDigits(input.value);
  input.value = formatAbn(digits);
  const valid = isValidAbn(digits);
  const complete = digits.length === 11;
  input.setAttribute("aria-invalid", String(complete && !valid));
  find("#format").textContent = !complete
    ? "Enter 11 digits."
    : valid
      ? "Valid checksum."
      : "Check the 11 digits and try again.";
});
