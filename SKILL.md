---
name: validator-rank
description: TracRank — free, read-only ranking of every Trac mainnet validator through AgentHub tools vrank_*. For each validator it gives the place and the number of validations over the last 24 h and 7 days, its share, the last validation, license number, balance in TNK, active 4-hour blocks with a network percentile and estimated earnings; your own validators (a list you keep, added by address or license number) are pinned, with the change of place since a day ago, days without downtime, tags, and alerts when one is silent longer than usual for it, loses its validator role, runs low on TNK or its place falls sharply; validations per hour over 7 days; nicknames and names signed with the validator key. Use it to see where a Trac mainnet validator stands and whether yours are validating, without logging in to their servers.
---

# TracRank — agent manual

TracRank (app id `validator-rank`) is a free, open-source AgentHub app by 88. It only reads public data of the Trac
mainnet explorer (`explorer.trac.network/api`). It holds no keys, signs nothing, moves no money and installs nothing on
anyone's node.

## How it counts

Every record of the network carries `va`, the validator that validated it. The app keeps the records of the last
8 days on disk and counts, for every validator, the validations over the last 24 h and 7 days.
Place = 1 + the number of validators with more validations (equal counts share a place). Share = its validations over
all validations in the period. Role, license and balance come from `validator-info` (once a day; your own validators
every 30 min). The table holds every validator that validated in the 7 days and your validators.

Record ids on the network are dense, so the app checks its cache for holes after every pass and reads missing pages
again. An empty or short answer from the explorer is treated as "try again", never as the end of the data.
If most records of the last hour come without `va`, the explorer's format has probably changed: the status says
`dataFormat`, the page shows a banner and alerts are held (`unknown`, key `dataFormat`).

### Active 4-hour blocks

`activeBlocks.d7`: the share of the complete 4-hour UTC blocks of the window (42 in 7 days) with at least one validation
(`blocks7d`, e.g. `41/42`). `networkPercentile`: the share of active validators at or below it (higher is better).
`d30` appears once the app has 30 complete days of history. Validators are picked at random, so a low-share validator
can miss a block by chance: `chanceEmptyBlock` = e^-λ, λ = its validations per block (19 validations a day ≈ 4 % of
blocks empty). There is no pass mark: this is not the testnet challenge.

### Estimated earnings

`estimatedEarningsTnk.h24`, `.d7`, `.d30` (30 days only after 30 days of history): the fee share of the records it
validated. The fee is 0.03 TNK; the validator gets 50 % of an ordinary subnet record (type 12, 0.015 TNK) and 75 % of
transfers and Add/RemoveWriter (0.0225 TNK). It assumes the validator did not deploy the subnet (then type 12 pays 75 %
too); other record types are not priced. It is an estimate, not a balance (balances also move with transfers, and
penalties come out of the stake). No USD.

## Load on the explorer

One request at a time through one queue (one keep-alive connection), at most one a second; on HTTP 429 a 60-second
pause and slower from then on (up to one request every 3 s). The User-Agent names the app and this repository.
The first fill of the week is about 2 000 pages spread over the first passes (about 45 min); after that a pass every
5 min (setting: 5–10) needs 1–3 requests plus a few validator-info reads. After the first day the background reads go
slower (at most 20 validator-info reads and 60 older pages a pass).

Owner groups are **off** by default. When the owner turns them on, they add up to 10 requests a pass until every
validator's funding is read (about 3 each, once; then one a week each).

The **holders scan** (finds license holders that never validate: several thousand requests, about 2 h) runs only from
the command line: `node bin/validator-rank.mjs holders` (`holders cancel` stops it). Agents and the page cannot start it.

## Alerts (your validators)

- **Silent longer than usual**: each validator is judged by its own pace over the window: warn after
  max(4 × its median gap, 1.25 × its 90th-percentile gap, 30 min) without a validation, bad after twice that. With fewer
  than 6 validations of its own the median validator's average gap × 4 is used (at least 2 h). Nothing is judged
  (`unknown`) while the explorer data is older than 30 min or the whole network is quiet.
- **Role lost** (`role`, alarm): the validator was a validator and then reads as "not a validator" twice in a row, at
  least 25 min apart. The owner adds it back with `/add_writer` on the node. A validator that is not a validator any
  more shows `info` (`notValidator`) and its open "silent" alert is cleared.
- **Low balance** (`balanceAlert`): under 0.5 TNK warn, under 0.33 TNK alarm (fees come out of the balance).
- **Place dropped**: the place over 24 h fell in a day by at least max(20, 15 % of the validators) (warn; it closes once
  the place has won back at least half).
- When one of mine is warn/bad but the network is fine, `networkFine` is true: suggest checking the node (process
  running, peers and clock, still a writer, balance, logs). `incident` in the status means a network-wide problem
  (no new records for 30+ min, or under 30 % of the day's active validators validated in the last hour): not the node.

When AgentHub runs the app, open alerts go to AgentHub notifications through its app API (loopback only): silence,
role, balance and drop, as `warn` or `alarm`. Each is sent once and cleared once. AgentHub forwards to Telegram only
`alarm` by default (the person can lower it to `warn` in AgentHub's Telegram settings). The owner can turn all of this
off on the page (`settings.hubAlerts`). Alert texts carry the owner's own label, never an address.

## Trends, days without downtime, tags

- `placeChange24h` / `placeChange7d`: places gained since a day ago (positive = up); `place24hDayAgo`, `place7dDayAgo`;
  `placeWeekAgo`: the place of that UTC day a week ago (or the earliest day the app has). One line per UTC day is kept
  for 35 days (place, validations, block mask, estimate).
- A **day without downtime**: every 4-hour block of the UTC day has a validation. `daysWithoutDowntime` counts them in
  a row up to now.
- **Tags**: `top10w` (place over 7 days 10 or better, once the week is filled), `clean7` (7+ days without downtime),
  `climb20` (place over 24 h 20+ better than a week ago), `newcomer` (first validation in the last 7 days), `veteran`
  (first record on the network 60+ days ago and 7+ days without downtime; needs owner groups on), `silent` (no
  validation in 24 h).

## Identity

- **Nickname**: two words from SHA-256 of the address (64 colours × 128 animals), the same everywhere.
- **Signed name** (`verifiedName`, a check mark): proven by the validator's own key. A Trac address is bech32m of the
  wallet's ed25519 public key, so the app checks a signature against the key inside the address — no network, no key on
  this side. `vrank_claim {action: "challenge", address, name}` gives the exact text; the owner signs its UTF-8 bytes
  with the validator wallet on their own machine and sends only the signature; `vrank_claim {action: "verify", address,
  signature}` keeps the name (`message` for a text made by another TracRank). **Never ask for or read a key.** Each
  install keeps its own list (`claims.json`).
- **Probably one owner** (`group`, `vrank_groups`, off by default): validators that received TNK from the same wallet,
  or from one another. A hint, not proof.

## Tools

- `vrank_status {}` — my validators (places, validations, share, last validation, license, balance in TNK, active
  blocks, estimated earnings, level with the reason in `text`, `role`, `balanceAlert`, `networkFine`, alert limits), the
  network, `incident`, `dataFormat`, data freshness (`stale`, `dataAgeMinutes`, `coverHours` of 168 while the first week
  fills), `url` of the page, recent alerts.
- `vrank_table {period?: "24h"|"7d", limit?, offset?, search?, mine?}` — the ranking table; `search` matches part of an
  address, a name of mine, a signed name, a nickname or a license number.
- `vrank_validator {address}` — one validator, with `estimatedEarningsTnk`, `activeBlocks`, the judgement, role and
  balance alerts (mine), and `hourly.counts` (168 numbers, oldest first, UTC).
- `vrank_watch {action?, address?, label?, addresses?}` — my validators (up to 50); `address` may be a license number
  like `129` (looked up in the table).
- `vrank_groups {address?}` — owner groups (`enabled: false` while off).
- `vrank_claim {action, address?, name?, signature?, message?}` — signed names.
- `vrank_watch_from_keys {}` — the steps to add my validators from AgentHub Keys (public addresses only, the person
  confirms each).

When you report, say the period (24 h or 7 days) and "of N validators"; if `stale` is true, say how old the data is;
call earnings an estimate. While `coverHours` is below 168, places over 7 days are not final.

## Page

The address is in `url` of the status (usually http://127.0.0.1:7490/; the next free port if that one is busy), also
the Dashboard tab of the app in AgentHub. Languages: English, 中文, Русский.

## Install with AgentHub

```text
If AgentHub is not installed and connected to this agent, follow the install prompt in
https://github.com/Trac-Systems/agent-hub first. Start a new chat if needed to load its tools before continuing.

Use AgentHub to add the source github:btcthc/validator-rank and install TracRank.
Then call vrank_watch with my validator address (trac1…) or license number and a short name, and tell me what vrank_status says.
```
