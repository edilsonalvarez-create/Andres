const NO_PRODUCTO = [
  /\bup to \d{1,3}% off\b/i,
  /\bdeals?\b[^:]{0,60}:/i,
  /\bdeals? at\b/i,
  /\b(?:sale|event|clearance)\s*:/i,
  /&\s*more\b/i,
  /^select accts?\b/i,
  /\b(?:cruise|flights?|hotel|vacation|resort|airfare|car rental)\b/i,
  /\/mo\b|\bper month\b|\bplans?\b.*\bfrom \$/i,
  /\b(?:account bonus|banking|credit card|checking account|savings account|membership|bonus card|gift card|e-?gift|subscription)\b/i,
  /\b(?:ebook|kindle edition|license|lifetime access|windows 1[01] pro|office (?:home|professional)|digital code|digital download|audiobook|streaming)\b/i,
  /\b(?:chalupa|burger|pizza|taco bell|mcdonald'?s|wendy'?s|starbucks|doordash|uber eats|meal)\b/i,
];

export function esProductoImportable(titulo) {
  const t = String(titulo ?? "");
  return !NO_PRODUCTO.some((re) => re.test(t));
}
