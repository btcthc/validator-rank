# Trac Validator Rank

Free, read-only ranking of every **Trac mainnet** validator, as an [AgentHub](https://github.com/Trac-Systems/agent-hub) app.

- places over **24 h and 7 days**, number of validations, share, last validation, license number, balance in TRAC;
- search by address, name or license; ranking by 24 h or 7 days; "only mine";
- **your validators** highlighted (a list you keep), with an alert when one is silent longer than usual for it;
- validations per hour (48 h / 7 days) for any validator;
- an on-demand **holders scan** that finds license holders that never validate;
- page in English, 中文 and Русский; MCP tools for agents: `vrank_status`, `vrank_table`, `vrank_validator`, `vrank_watch`.

It only reads the public explorer `explorer.trac.network/api`: one request at a time, at most ~1.4 a second, a cache on
disk, a pass every 5–10 minutes (1–3 requests once the week is filled). No keys, no wallet, no money.

How it counts, the alert limits and the tools: see [SKILL.md](SKILL.md).

## Install

In AgentHub: Library → Add source → `github:btcthc/validator-rank`, then install **Trac Validator Rank**.
The page is at http://127.0.0.1:7490/ (or the Dashboard tab of the app).

Without AgentHub (Node.js ≥ 22.13):

```sh
npm ci
node bin/validator-rank.mjs add trac1… "my validator"
node bin/validator-rank.mjs start          # page on http://127.0.0.1:7490/
```

## License

MIT © Bitcoiners. Fonts: IBM Plex, Roboto Flex, Tektur (SIL Open Font License, see `assets/fonts`).
