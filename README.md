# THE WORLD — Wednesday, 25 November 2026

A classic one-page newspaper front page summing up the world's news of
Wednesday, 25 November 2026, drawn entirely by code: a hand-inked
rasterizer with its own 5x7 bitmap font and PNG encoder (Node 22 standard
library only, no network, no downloaded assets).

Lead story: two oil tankers struck sea mines and caught fire in the Strait
of Hormuz. Below it, six more stories from the day: the Houthi claim of an
attack on Saudi Arabia's Ras Tanura refinery, the Macy's Thanksgiving
Parade put off two days by a storm, at least 31 dead in a fuel tanker
crash near Cairo, Shenzhou-24 docking at Tiangong with Pakistan's first
astronaut, the Australia–Solomon Islands security pact, and the U.S.
proposal of new tariffs on imports from Brazil.

Run it with `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts` — it
writes `entry.png` (1024x1024, deterministic: two runs produce identical
bytes).

[![make.fun · news-image-20261125](https://make.fun/badge/news-image-20261125.svg)](https://make.fun/bounty/news-image-20261125?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261125)
[![rank](https://make.fun/badge/news-image-20261125/fahroz1/news-image-20261125/rank.svg)](https://make.fun/bounty/news-image-20261125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261125)
[![reward](https://make.fun/badge/news-image-20261125/fahroz1/news-image-20261125/reward.svg)](https://make.fun/bounty/news-image-20261125?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261125)
