# TracRank

Free, read-only ranking of every **Trac mainnet** validator, as an [AgentHub](https://github.com/Trac-Systems/agent-hub) app
(app id `validator-rank`, tools `vrank_*`).

- places over **24 h and 7 days**, number of validations, share, last validation, license number, balance in TRAC;
- search by address, name or license; ranking by 24 h or 7 days; "only mine";
- **my validators**: add one or several trac1… addresses (or let your agent pick them from AgentHub Keys); they are
  pinned on top of the table and get a card: place over 24 h and 7 days with the change since a day ago (↑↓), place a
  week ago, days without downtime, share, comparison with the median and with the top 10;
- **badges** from simple public rules: Top 10 of the week, 7 days without downtime, Up 20 places, Newcomer of the week;
- a **share card**: a PNG with your place and badges for X or Rocket, drawn on your computer (nothing is uploaded);
- **alerts**: my validator is silent longer than usual for it; its place over 24 h fell sharply in a day. Inside
  AgentHub they also go to AgentHub notifications (its page, system notifications, Telegram — as you set them up);
- validations per hour (48 h / 7 days) for any validator;
- an on-demand **holders scan** that finds license holders that never validate;
- page in English, 中文 and Русский; MCP tools for agents: `vrank_status`, `vrank_table`, `vrank_validator`, `vrank_watch`,
  `vrank_watch_from_keys`.

It only reads the public explorer `explorer.trac.network/api`: one request at a time, at most one a second, a cache on
disk, a pass every 5–10 minutes (1–3 requests once the week is filled). No keys, no wallet, no money. Nobody's
addresses are built in: the list of your validators starts empty.

How it counts, the alert limits and the tools: see [SKILL.md](SKILL.md).

## Install

In AgentHub: Library → Add source → `github:btcthc/validator-rank`, then install **TracRank**.
The page is at http://127.0.0.1:7490/ (or the Dashboard tab of the app).

Without AgentHub (Node.js ≥ 22.13):

```sh
npm ci
node bin/validator-rank.mjs add trac1… "my validator"
node bin/validator-rank.mjs start          # page on http://127.0.0.1:7490/
```

## License

MIT © Bitcoiners. Fonts: IBM Plex, Roboto Flex, Tektur (SIL Open Font License, see `assets/fonts`).
