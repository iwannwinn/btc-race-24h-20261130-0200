# BTC Race 24h Bot 3

Dip-buy bot for the cbBTC/USDC 24-hour race, long only, all-in, at most
one open position.

- **Dip leg:** buy when the close is at least 120 bps below EMA(60).
  On the dev window the only tradable move is the one big V (down to
  ~58,281, back toward ~60,859), and a 120 bps dip under EMA(60)
  catches its foot.
- **Exits** (from the fill price the batch reports): take profit +200 bps,
  stop −150 bps, trailing stop 200 bps under the post-entry high of the
  closes; flatten from scored bar 1400.
- **Guarantee:** if no trade has filled by scored bar 1200, take a
  best-effort entry (up to bar 1380), so the one-trade guardrail can never
  zero the entry. The forced leg also covers a steadily rising window,
  where the dip never fires: it buys into the trend instead of sitting out.
- **No momentum leg:** a close-cross-above-a-rising-EMA leg was tried and
  dropped. On this choppy window family it whipsaws — it turned dev
  +18.57 into −18.84 and the falling window −8.64 into −67.78, for only
  ~+3 on a rising one.

Why the targets are wide: a $1,000 all-in buy fills ~16 bps above the
open on price impact alone (pool depth ~$615k), so a round trip costs
~44 bps in fee + slippage + impact. A 60 bps target nets ~16 bps a win
and the stop loses ~124 bps — a losing shape. TP 200 / SL 150 flips it:
a win nets ~156 bps, a loss ~194 bps, and the trailing stop lets a real
recovery run.

Dev grade (local, process driver): **net PnL +$18.57, 1 round trip
(buy bar 637, sell bar 1012), max drawdown 1.00%**, deterministic across
runs (identical action_log_sha256, also when throttled to 1 CPU).

Pure function of the bars: no clock, no environment, no randomness.
Runs on Node 22 via `node main.ts` (see `vendor/makefun-bars.ts`, a
byte-identical copy of the kit SDK shim).
