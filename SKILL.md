---
name: validator-rank
description: Free, read-only ranking of every Trac mainnet validator through AgentHub tools vrank_*. For each validator it gives the place and the number of validations over the last 24 h and 7 days, its share of all validations, the last validation, license number and balance in TRAC; your own validators (a list you keep) are highlighted and raise an alert when one is silent longer than usual for it; validations per hour over 7 days for a chart. Use it to see where a Trac mainnet validator stands and whether yours are validating, without logging in to their servers.
---

# Trac Validator Rank — agent manual

Trac Validator Rank is a free, open-source AgentHub app by Bitcoiners. It only reads public data of the Trac mainnet
explorer (`explorer.trac.network/api`). It holds no keys, signs nothing and moves no money.

## How it counts

Every record of the network carries `va`, the validator that validated it. The app keeps the records of the last
8 days on disk and counts, for every validator, the validations over the last 24 h and 7 days.
Place = 1 + the number of validators with more validations (equal counts share a place). Share = its validations over
all validations in the period. Role, license and balance come from `validator-info` (once a day; your own validators
every 30 min). The table holds every validator that validated in the 7 days, your validators, and license holders found
by the holders scan.

There is no public list of all license holders. A license holder that never validates does not appear in the records;
to find those, the app can read every holder once (**holders scan**, on request only: several thousand gentle requests,
about 1–2 h; `vrank_status {scanHolders: true}` or the button on the page). It resumes after errors and restarts.

## Load on the explorer

One request at a time through one queue (one keep-alive connection), at most one every 0.7 s; on HTTP 429 a 60-second
pause and slower from then on. The first fill of the week is about 2 000 pages spread over the first passes
(about 25–35 min); after that a pass every 5 min (setting: 5–10) needs 1–3 requests plus a few validator-info reads.
The records are read from disk for a pass and let go after it.

## Alerts (your validators)

Validators are picked in turn at random, so each one is judged by its own pace over the window: warn after
max(4 × its median gap, 1.25 × its 90th-percentile gap, 30 min) without a validation, bad after twice that. With fewer
than 6 validations of its own (a new validator) the median validator's average gap × 4 is used (at least 2 h), counted
from its own newest record (for example when it became a validator). Nothing is judged (`unknown`) while the explorer
data is older than 30 min or the whole network is quiet. A validator that is not a validator any more shows `info`.

## Tools

- `vrank_status {scanHolders?}` — my validators (places, validations, share, last validation, license, balance, level and
  the reason in `text`, alert limits), the network (validators, active, median validations, licenses seen, leader), data
  freshness (`stale`, `dataAgeMinutes`, `coverHours` of 168 while the first week fills), the holders scan, recent alerts.
- `vrank_table {period?: "24h"|"7d", limit?, offset?, search?, mine?}` — the ranking table, sorted by the period;
  `search` matches part of an address, a name of mine or a license number.
- `vrank_validator {address}` — one validator: places, validations, last validation, license, balance, judgement (mine),
  and `hourly.counts`: 168 numbers, validations per hour, oldest first, the last one is the current hour (UTC).
- `vrank_watch {action?: "list"|"add"|"remove", address?, label?}` — my validators (up to 50).

When you report, say the period (24 h or 7 days) and "of N validators"; if `stale` is true, say how old the data is.
While `coverHours` is below 168, places over 7 days are not final.

## Page

http://127.0.0.1:7490/ (also the Dashboard tab of the app in AgentHub): my validators, the network, the full table with
search, 24 h / 7 d ranking and "only mine", a click on a row shows its hourly chart (48 h or 7 days); the holders scan;
alerts; my validators list and the refresh interval. Languages: English, 中文, Русский.

## Install with AgentHub

```text
If AgentHub is not installed and connected to this agent, follow the install prompt in
https://github.com/Trac-Systems/agent-hub first. Start a new chat if needed to load its tools before continuing.

Use AgentHub to add the source github:btcthc/validator-rank and install Trac Validator Rank.
Then call vrank_watch with my validator address (trac1…) and a short name, and tell me what vrank_status says.
```
