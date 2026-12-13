# TracRank

Free, read-only ranking of every **Trac mainnet** validator, as an [AgentHub](https://github.com/Trac-Systems/agent-hub)
app (app id `validator-rank`, tools `vrank_*`). [中文说明](#中文说明)

- **Add your validator** by its trac1… address or its license number; it is pinned on top and gets a card: place over
  24 h and 7 days with the change since a day ago, share, comparison with the median and the top 10, days without
  downtime, balance in TNK;
- **active 4-hour blocks**: the share of the 4-hour UTC blocks with at least one validation over 7 days (30 days once
  the app has 30 days of history), with the network percentile and the chance of an empty block at its pace;
- **estimated earnings** over 24 h, 7 days and 30 days, from the fees of the records it validated (an estimate: it
  assumes the validator did not deploy the subnet; not a balance, no USD);
- **alerts**: silent longer than usual for it; **lost the validator role** (with the `/add_writer` hint); **low
  balance** (under 0.5 TNK warn, under 0.33 TNK alarm); place fell sharply in a day. When one of yours is silent while
  the network is fine, the card says so and lists what to check on the node; a network-wide incident is shown as such;
- places, validations, share, last validation and license of every validator; search by address, name, nickname or
  license; ranking by 24 h or 7 days; validations per hour (48 h / 7 days);
- **nicknames** made from the address ("Orange Falcon #129"), and **signed names**: the validator's owner signs a short
  TracRank text with the validator's own key and the app checks it against the public key inside the address;
- tags from simple public rules (Top 10, 7 days without downtime, Up 20 places, Newcomer, Veteran, Silent) and a share
  card (a PNG drawn on your computer);
- optional **probable owner groups** (off by default): validators funded from the same wallet;
- page in English, 中文 and Русский; MCP tools for agents: `vrank_status`, `vrank_table`, `vrank_validator`,
  `vrank_groups`, `vrank_claim`, `vrank_watch`, `vrank_watch_from_keys`.

How it counts, the alert rules and the tools: see [SKILL.md](SKILL.md).

## What it does not do

- **No keys and nothing on your node.** It only reads the public explorer `explorer.trac.network/api`. It never asks
  for a key, holds no wallet, signs nothing and moves no money. Signed names are signed on your own machine; only the
  signature is pasted.
- Nobody's addresses are built in: your list starts empty and stays in this install.
- Load on the explorer: one request at a time, at most one a second, slower after an HTTP 429; a pass every 5–10
  minutes (1–3 requests once the week is filled). The first fill of the week is about 2 000 requests spread over the
  first ~45 minutes. The User-Agent names this repository.

## Install

In AgentHub: Library → Add source → `github:btcthc/validator-rank`, then install **TracRank**. Open it from the
Dashboard tab of the app. The page itself is at http://127.0.0.1:7490/ (if that port is busy, the next free one:
`vrank_status` and the app's status show the real address).

Without AgentHub (Node.js ≥ 22.13):

```sh
npm ci
node bin/validator-rank.mjs add trac1… "my validator"   # or a license number: add 129 "my validator"
node bin/validator-rank.mjs start                       # prints the page address, usually http://127.0.0.1:7490/
```

### Alerts in Telegram

Inside AgentHub, alerts go to AgentHub notifications: its page, system notifications and Telegram, as you set them up.
AgentHub sends only **alarm** level to Telegram by default (role lost, balance under 0.33 TNK, silent far longer than
usual). To get warnings too (silent longer than usual, balance under 0.5 TNK, place dropped), open AgentHub's settings,
Telegram, "What to send", and choose **Danger and warnings**. Alerts pass through Trac's shared Telegram relay; their
text carries only your own label for the validator, never its address. You can turn alerts off on the TracRank page.

### On a VPS

The page listens on 127.0.0.1 only. If TracRank runs on a server, open it through an SSH tunnel:

```sh
ssh -L 7490:127.0.0.1:7490 user@your-server
# then open http://127.0.0.1:7490/ on your computer
```

### Notes in the install review

The AgentHub install review of 0.4.1 shows two notes, no warnings: both point at `localhost` inside the `hono` web
framework that ships with the MCP SDK (`node_modules/hono/dist/…/hono-base.js`). TracRank never loads that code; its
own page listens on 127.0.0.1 only. The app starts no other programs and reads no files outside its data folder.

### Uninstall

Uninstalling in AgentHub removes the app. Your list, history and signed names stay in `~/.validator-rank` (the data
folder is outside AgentHub's own folder, so AgentHub does not delete it). Delete that folder yourself if you want them
gone.

## Prove your validator's name

On the page open your validator, type the name, press **Make text to sign**, and sign that exact text with the
validator's wallet on your machine, for example with [trac-crypto-api](https://www.npmjs.com/package/trac-crypto-api):

```js
import api from 'trac-crypto-api';
// secretKey: the validator wallet's 64-byte ed25519 secret key, loaded the way you load it for your node
console.log(api.sign(Buffer.from(text, 'utf8'), secretKey).toString('hex'));
```

Paste the 128-character signature and press **Check signature**. The key never leaves your machine. The name is kept in
this install; to show it in another TracRank, give its owner the signed text and the signature (they paste both under
"Have a claim signed in another TracRank?", or an agent uses `vrank_claim` with `message`).

## License

MIT © 88. Fonts: IBM Plex, Roboto Flex, Tektur (SIL Open Font License, see `assets/fonts`).

---

## 中文说明

TracRank 是一个免费、只读的 **Trac 主网** 验证节点排名应用，运行在 [AgentHub](https://github.com/Trac-Systems/agent-hub) 中
（应用 id `validator-rank`，工具 `vrank_*`）。

- **添加您的验证节点**：输入 trac1… 地址或许可证编号；它会置顶并显示卡片：24 小时和 7 天排名及一天内的变化、占比、与中位数和前 10 名的比较、无停机天数、TNK 余额；
- **活跃 4 小时时段**：7 天内至少有一次验证的 4 小时 UTC 时段比例（有 30 天历史后显示 30 天），附网络百分位和按其速度偶然出现空时段的概率；
- **预估收益**（24 小时、7 天、30 天）：根据其验证记录的手续费估算（假设子网不是由它部署的；不是余额，不换算美元）；
- **报警**：沉默时间比平时长；**失去验证节点角色**（提示 `/add_writer`）；**余额不足**（低于 0.5 TNK 警告，低于 0.33 TNK 报警）；一天内排名大幅下降。网络正常而您的节点沉默时，卡片会提示检查节点；全网故障会单独标明；
- 全部验证节点的排名、验证次数、占比、最近验证、许可证；按地址、名称、昵称或许可证搜索；每小时验证次数图；
- 由地址生成的 **昵称**，以及 **签名名称**：节点所有者用验证节点自己的密钥签署一段 TracRank 文本，应用用地址中的公钥核对；
- 可选的 **同一所有者分组**（默认关闭）；页面支持 English、中文、Русский；供代理使用的 MCP 工具。

**不做的事**：不需要私钥，不在您的节点上安装任何东西。只读取公开的区块浏览器 `explorer.trac.network/api`，每次一个请求、每秒最多一个，遇到 HTTP 429 会放慢。不持有钱包、不签名、不转账。

**安装**：在 AgentHub 中：Library → Add source → `github:btcthc/validator-rank`，然后安装 **TracRank**，在应用的 Dashboard 标签页打开。页面地址通常是 http://127.0.0.1:7490/（端口被占用时使用下一个空闲端口，`vrank_status` 会显示实际地址）。

**Telegram 报警**：AgentHub 默认只向 Telegram 发送 **alarm**（危险）级别。要同时接收警告，请在 AgentHub 设置的 Telegram 部分把 “What to send” 设为 **Danger and warnings**。报警经由 Trac 的共享 Telegram 中继，内容只包含您给节点起的名称，不含地址。

**在 VPS 上**：页面只监听 127.0.0.1，可通过 SSH 隧道打开：`ssh -L 7490:127.0.0.1:7490 user@your-server`，然后在本机打开 http://127.0.0.1:7490/。

**安装审查中的提示**：0.4.1 的 AgentHub 安装审查只有两条提示、没有警告：都指向 MCP SDK 附带的 `hono` 框架中的 `localhost`（`node_modules/hono/dist/…/hono-base.js`）。TracRank 不会加载这段代码；它自己的页面只监听 127.0.0.1。应用不启动其他程序，也不读取数据文件夹以外的文件。

**卸载**：在 AgentHub 中卸载会移除应用；您的列表、历史和签名名称保留在 `~/.validator-rank`，如需删除请手动删除该文件夹。
