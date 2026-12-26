/** Every condition uses the Near Mint market price; `null` means the market has none. */
export const showPrice = (price: string | null | undefined) => (price ? `$${Number(price).toFixed(2)}` : "No price");

/** Both prices on one line, for places without room for two columns. */
export const showPrices = (p: { price: string | null; buyPrice: string | null } | undefined) =>
  `Sell ${showPrice(p?.price).replace("No price", "–")} · Buylist ${showPrice(p?.buyPrice).replace("No price", "–")}`;
