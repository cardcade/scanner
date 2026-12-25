/** Every condition uses the Near Mint market price; `null` means the market has none. */
export const showPrice = (price: string | null | undefined) => (price ? `$${Number(price).toFixed(2)}` : "No price");
