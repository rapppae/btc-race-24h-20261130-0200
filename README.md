# BTC Breakout Bot

[![make.fun](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/rapppae/btc-race-24h-20261130-0200/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/rapppae/btc-race-24h-20261130-0200/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)

A Donchian breakout bot built for the [make.fun btc-race-24h-20261130-0200 bounty](https://make.fun/bounty/btc-race-24h-20261130-0200): it trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute on-chain bars with $1,000 of paper money, long only, one clean trend trade per big move.

## Strategy

- **Entry:** the close breaks above the highest close of the previous 180 bars (3 hours) by 0.2% or more. It buys with all of its cash.
- **Exit, the whole position:** the close falls 1.0% below the highest close since entry (trailing stop), or 2.0% below the position's cost (stop-loss), or below the lowest close of the previous 180 bars (breakout failed).

## Why this shape

On the frozen dev window (28 Nov 21:48 UTC – 29 Nov 21:48 UTC, 1,440 bars) BTC chopped flat for 10 hours, slid 1.9%, rallied 3.8% to $60,588, then faded. A full-size round trip pays about 44 bps in fee, slippage and price impact, so every mean-reversion and EMA-cross variant tested lost money in the chop — the swings are smaller than the round-trip cost and a dip buy meets a falling mean. Waiting out the chop and buying the one clean breakout made money: buy bar 831 at $59,217, sell bar 1352 at $60,167, net **+$15.23** on $1,000, max drawdown 1.18%, one round trip. The 0.2% buffer matters (at 0.1% an extra chop breakout fires and the backtest goes negative), and the result holds across lookbacks of 120–300 bars, so the parameters sit in a flat region, not on a tuned spike.

## Run it

```sh
node main.ts
```

`main.ts` (Node 22, standard library only) speaks `agent-fun/bars-replay/v1` over NDJSON stdin/stdout through the vendored shim in `vendor/makefun-bars.ts` (a byte-identical copy of the kit's `sdk/makefun-bars.ts`). It reads only the bars the harness sends — no clock, no environment, no randomness — so two runs on the same bars send the same orders. Warm-up batches build history and never trade.
