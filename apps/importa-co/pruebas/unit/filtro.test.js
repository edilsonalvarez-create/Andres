import { test } from "node:test";
import assert from "node:assert/strict";
import { esProductoImportable } from "../../fuentes/comun/filtro.js";

test("descarta publicaciones que no son un producto importable", () => {
  for (const t of [
    "Walmart Extended Cyber Monday Toy Deals: Up to 70% off + free shipping w/ $35",
    "lululemon We Made Too Much Event: Up to 67% off + free shipping",
    "32 Degrees Cyber Week Deals: Men's Cool Active Boxer Brief $3 & More",
    "Select Accts: 18-Pack 180-Count Kleenex Ultra Soft Facial Tissues $26 w/ S&S",
    "Emerald Cruises 7-Night Rhine & Moselle River Cruise for From $5,228 for 2",
    "Ultra Mobile Cyber Week Sale for 50% off plans, from $6.50/mo.",
    "Chase Secure Banking (Young Adult) for Enjoy a $175 account bonus",
    "REI $30 Bonus Card: Free w/ $50 spend for new members + free shipping",
    "On Cyber Week Men's Shoe Deals at REI for From $96 + free shipping w/ $100",
    "Microsoft Windows 11 Pro + Office Professional Plus 2024 + Bonus Personal & Paycheck Budget",
    "Taco Bell Naked Chicken Chalupa Combo for $3 + pickup or delivery available",
  ]) assert.equal(esProductoImportable(t), false, t);
});

test("conserva productos concretos", () => {
  for (const t of [
    "DeWALT 20V MAX 1/4\" Impact Driver w/ 2.0 Ah Battery & Charger $99 + Free S/H",
    "Samsung Odyssey G9 Series 49\" Curved Gaming Monitor for $790 + free shipping",
    "Keen Men's Hightrail Mid Waterproof Hiking Boots for $80 + pickup",
    "Open-Box Samsung 3.1 Channel S-Series Soundbar w/ Subwoofer for $124 + free shipping",
    "Marvel's Spider-Man: Miles Morales (PS5): Ultimate $40, Standard $20 + Free S&H",
  ]) assert.equal(esProductoImportable(t), true, t);
});
