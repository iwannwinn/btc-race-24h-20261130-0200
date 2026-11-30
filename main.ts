// BTC Race Bot 3: dip-buy, long only, all-in.
//
// The bot reads one batch (bar) per minute and answers with at most one
// order. Two ways in, both all-in on the single symbol:
//   - dip: the close sits at least DIP_BPS below its EMA(SPAN) — buy the
//     dip and sell the recovery. On the dev window the only tradable move
//     is the one big V (down to ~58,281, back toward ~60,859), and a 120 bps
//     dip under EMA(60) catches its foot.
//   - forced: if no trade has filled by FORCE_SEQ, take a best-effort entry
//     so the one-trade guardrail can never zero the entry (0 trades = fail).
//     The forced leg also covers a steadily rising window, where the dip
//     never fires: it buys into the trend instead of sitting out.
// Exits, all measured from the fill price the batch reports:
//   - take profit TP_BPS above the fill, stop SL_BPS below it, and a
//     trailing stop TRAIL_BPS under the post-entry high of the closes.
//   - flatten from FLAT_SEQ so no position is left to drift into the end.
// Why the targets are wide: a $1,000 all-in buy fills ~16 bps above the
// open on price impact alone (pool depth ~$615k), so a round trip costs
// ~44 bps in fee + slippage + impact. A 60 bps target nets ~16 bps a win
// and the stop loses ~124 bps — a losing shape. TP 200 / SL 150 flips it:
// a win nets ~156 bps, a loss ~194 bps, and the trailing stop lets a real
// recovery run. A momentum (cross) leg was tried and dropped: on this
// choppy window family it whipsaws, turning dev +18.57 into -18.84 and
// the falling window -8.64 into -67.78, for only ~+3 on a rising one.
// Everything is a pure function of the bars: no clock, no environment,
// no randomness. The same bars give the same orders, run after run.

import { runBars, type BarsState, type Batch, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const SPAN = 60;
const DIP_BPS = 120;
const TP_BPS = 200;
const SL_BPS = 150;
const TRAIL_BPS = 200;
const FLAT_SEQ = 1400;
const FORCE_SEQ = 1200;
const FORCE_END_SEQ = 1380;
const MAX_SLIPPAGE_BPS = 100;

/** EMA(SPAN) over the closes, seeded as the mean of its first SPAN closes. */
class Ema {
  private warm: number[] = [];
  private value: number | null = null;
  push(close: number): number | null {
    if (this.value !== null) {
      this.value += (2 / (SPAN + 1)) * (close - this.value);
    } else {
      this.warm.push(close);
      if (this.warm.length === SPAN) {
        this.value = this.warm.reduce((a, x) => a + x, 0) / SPAN;
      }
    }
    return this.value;
  }
  get now(): number | null {
    return this.value;
  }
}

const ema = new Ema();
let entryFill: number | null = null;
let postHigh: number | null = null;
let trades = 0;

await runBars({
  onBatch(state: BarsState, batch: Batch): (BuyInput | SellInput)[] {
    // Fold in the fills the batch reports: a buy that filled opens the
    // position at its fill price; a sell that filled closes it.
    for (const fill of batch.fills) {
      if (fill.client_id.startsWith('_')) continue;
      if (fill.status !== 'filled') continue;
      if (fill.side === 'buy') {
        entryFill = Number(fill.price);
        postHigh = entryFill;
        trades += 1;
      } else {
        entryFill = null;
        postHigh = null;
      }
    }
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const close = Number(bar.c);
    const emaNow = ema.push(close);
    if (state.warmingUp || emaNow === null) return [];
    // Scored-bar index (seq counts warm-up batches too, if any).
    const idx = state.seq - state.warmupBars;
    const held = state.positions.get(SYMBOL);
    // Exits while holding.
    if (held !== undefined) {
      if (entryFill === null) {
        // Fallback: derive the entry price from the cost basis.
        entryFill = (Number(held.cost) * 10 ** 7) / Number(held.qty);
        postHigh = entryFill;
      }
      if (postHigh !== null && close > postHigh) postHigh = close;
      const tp = close >= entryFill * (1 + TP_BPS / 10000);
      const sl = close <= entryFill * (1 - SL_BPS / 10000);
      const trail = postHigh !== null && close <= postHigh * (1 - TRAIL_BPS / 10000);
      if (tp || sl || trail || idx >= FLAT_SEQ) {
        return [{ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }
    // Entries while flat. Never past FLAT_SEQ: a position opened there
    // would be flattened on the next bar anyway.
    if (idx >= FLAT_SEQ) return [];
    const dip = close <= emaNow * (1 - DIP_BPS / 10000);
    const forced = trades === 0 && idx >= FORCE_SEQ && idx < FORCE_END_SEQ;
    if (dip || forced) {
      const notional = state.cash;
      if (notional < BigInt(state.hello.fees.min_notional_quote_units)) return [];
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  },
});
