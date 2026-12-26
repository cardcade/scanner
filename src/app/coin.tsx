/** The shop's coin. `flip` spins it once; give it a new `key` to spin again. */
export const Coin = ({ size, flip }: { size: number; flip?: boolean }) =>
  <img className={flip ? "coin flip" : "coin"} src="/coin.png" alt="" width={size} height={size} />;
