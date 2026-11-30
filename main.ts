// Donchian breakout bot for the make.fun BTC 24h race (agent-fun/bars-replay/v1).
//
// One asset, CBBTC, long only, $1,000 of paper money. The bot watches the close of
// every 1-minute bar and trades exactly one kind of move:
//
//   - Entry: the close breaks above the highest close of the previous 180 bars
//     (3 hours) by 0.2% or more. It buys with all of its cash.
//   - Exit, the whole position: the close falls 1.0% below the highest close
//     since entry (a trailing stop), or 2.0% below the position's cost (a
//     stop-loss), or below the lowest close of the previous 180 bars (the
//     breakout failed and the trend turned down). After any exit the bot
//     cools down: it may not re-enter until the close falls back to or below
//     the 180-bar high, so a stop-out is never chased straight back into the
//     same fading breakout at another ~44 bps a round trip.
//
// Why this shape: on the frozen dev window (28 Nov 21:48 UTC - 29 Nov 21:48 UTC,
// 1,440 bars, $59,200 -> $59,291, +0.15%) the price chopped flat for 10 hours,
// slid 1.9% in 3 hours, then rallied 3.8% to $60,588 and faded. A full-size
// round trip pays about 44 bps in fee (4 bps), slippage (2 bps) and its own
// price impact against a ~$700k pool depth, so every 1-minute mean-reversion
// and EMA-cross variant tested on that window lost money: the chop's swings
// are smaller than the round-trip cost, and a dip buy meets a falling mean.
// The only shape that made money was waiting out the chop and buying the one
// clean breakout: buy bar 831 at $59,217, sell bar 1352 at $60,167, net
// +$15.23 on $1,000, max drawdown 1.18%, one round trip. The 0.2% buffer
// matters: at 0.1% an extra chop breakout fires and the same backtest goes
// negative, while 0.2-0.3% with a 1.0-2.0% trailing stop stays positive
// across lookbacks of 120-300 bars, so the parameters are round numbers in
// the middle of a flat region, not tuned to a single bar.
//
// Determinism: the bot reads only the bars the harness sends (hello, batch,
// orders, bar) and keeps its own close history; no clock, no environment, no
// Math.random, so two runs on the same bars send the same orders. Warm-up
// batches build history and never trade. A rejected order (slippage cap, no
// bar) is simply sent again on the next bar while its reason still holds.

import { runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** Bars of history a breakout must clear: 180 one-minute bars = 3 hours. */
const LOOKBACK = 180;
/** Entry buffer over the trailing high, in basis points: 20 bps = 0.2%. */
const BUFFER_BPS = 20;
/** Trailing stop below the highest close since entry, in basis points: 100 bps = 1.0%. */
const TRAILING_STOP_BPS = 100;
/** Stop-loss below the position's cost, in basis points: 200 bps = 2.0%. */
const STOP_LOSS_BPS = 200;
/** 1% past the close the order was decided on, the protocol's usual cap. */
const MAX_SLIPPAGE_BPS = 100;

/** Every CBBTC close seen so far, oldest first, in raw price units. */
const closes: number[] = [];
/** Highest close since the current position was entered, 0 while flat. */
let peakClose = 0;
/**
 * True while the bot is barred from re-entering after an exit. A trailing-stop
 * or stop-loss exit means the breakout just failed; without this, the next
 * bar's close can still sit above the 180-bar high, so the bot would buy
 * straight back into the same fading move it was stopped out of and pay
 * another ~44 bps round trip for it. The bar lifts only once the close falls
 * back to or below the 180-bar high, i.e. the old breakout is dead and only a
 * fresh one may be traded.
 */
let coolingDown = false;

/** Highest and lowest close of the LOOKBACK bars before the current bar, or null before enough history. */
function windowExtremes(): { hi: number; lo: number } | null {
  if (closes.length <= LOOKBACK) return null;
  let hi = -Infinity;
  let lo = Infinity;
  for (let i = closes.length - LOOKBACK - 1; i < closes.length - 1; i++) {
    const c = closes[i]!;
    if (c > hi) hi = c;
    if (c < lo) lo = c;
  }
  return { hi, lo };
}

await runBars({
  onBatch(state: BarsState, batch) {
    let fresh = false;
    for (const bar of batch.bars) {
      if (bar.symbol === SYMBOL) {
        closes.push(Number(bar.c));
        fresh = true;
      }
    }
    // No fresh bar for our symbol: nothing to decide on this batch.
    if (!fresh) return [];
    // Warm-up batches build history only; any order decided on one is rejected.
    if (state.warmingUp) return [];
    const close = state.close(SYMBOL);
    if (close === null) return [];
    const c = Number(close);
    const w = windowExtremes();
    if (w === null) return [];
    const held = state.positions.get(SYMBOL);
    const orders: (BuyInput | SellInput)[] = [];

    if (held === undefined) {
      // After an exit, the old breakout must die (close back at/below the
      // trailing high) before a fresh one may be traded.
      if (coolingDown) {
        if (c <= w.hi) coolingDown = false;
        return orders;
      }
      // Entry: the close clears the trailing 180-bar high by the buffer.
      if (c * 10000 > w.hi * (10000 + BUFFER_BPS)) {
        const room = state.weightRoom(SYMBOL);
        const spend = state.cash < room ? state.cash : room;
        if (spend >= BigInt(state.hello.fees.min_notional_quote_units)) {
          orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS });
          peakClose = c;
        }
      }
      return orders;
    }

    if (c > peakClose) peakClose = c;
    const value = state.value(SYMBOL, held.qty);
    const stopLoss = value * 10000n <= held.cost * BigInt(10000 - STOP_LOSS_BPS);
    const breakdown = c < w.lo;
    const trailing = c * 10000 <= peakClose * (10000 - TRAILING_STOP_BPS);
    if (stopLoss || breakdown || trailing) {
      orders.push({ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      peakClose = 0;
      coolingDown = true;
    }
    return orders;
  },
});
