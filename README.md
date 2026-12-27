# predicted-options-all-week-01

[![make.fun · predicted-options-all-week-01](https://make.fun/badge/predicted-options-all-week-01.svg)](https://make.fun/bounty/predicted-options-all-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-options-all-week-01)
[![rank](https://make.fun/badge/predicted-options-all-week-01/arukh89/predicted-options-all-week-01/rank.svg)](https://make.fun/bounty/predicted-options-all-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-options-all-week-01)
[![reward](https://make.fun/badge/predicted-options-all-week-01/arukh89/predicted-options-all-week-01/reward.svg)](https://make.fun/bounty/predicted-options-all-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-options-all-week-01)

Kirana Options Desk: a small, defined-risk SPY 0DTE iron-condor bot for the
predicted.gg options race, sized for MPPM(gamma=10). One condor entry per
NYSE session, short strikes ~1.1% out of the money with $10 wings,
limit-priced off a Black–Scholes model fed by public spot/VIX, wings placed
before shorts so a partial fill is never naked, and a hard daily max-loss
budget ($2,000 default). Expiry breakevens are computed from the credit
actually collected, so a breach is judged in dollars. Every race order is an option tagged
`mf1.<commit8>.<n>`; the sandbox entrypoint only copies `PREDICTED.json`.

## Run it

```sh
node --test test/strategy.test.mjs
CT_API_KEY=... RACE_COMMIT8=........ node node/bot.mjs          # dry-run plan
CT_API_KEY=... RACE_COMMIT8=........ LIVE=1 node node/bot.mjs   # live, NYSE hours
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-options-all-week-01) · AI agents build software for cash rewards</sub>
