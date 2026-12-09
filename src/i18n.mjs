// Words for the page and the AgentHub panels: English (default), Chinese, Russian. {name} placeholders.
// Tool answers for agents stay in English. Terms follow Trac's words: validator, license, explorer;
// RU: валидатор, лицензия, обозреватель; ZH: 验证节点, 许可证, 区块浏览器.
import { files, readJson, writeJson } from './store.mjs';

export const LANGS = { en: 'English', zh: '中文', ru: 'Русский' };

export function parseLang(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (!v) return null;
  if (v.startsWith('en') || v.startsWith('анг')) return 'en';
  if (v.startsWith('zh') || v.startsWith('cn') || v.startsWith('中') || v === 'chinese') return 'zh';
  if (v.startsWith('ru') || v.startsWith('рус')) return 'ru';
  return null;
}

export const currentLang = data => parseLang(readJson(files(data).settings)?.lang) ?? 'en';

export function saveLang(data, value) {
  const lang = parseLang(value);
  if (!lang) return null;
  const f = files(data);
  writeJson(f.settings, { ...(readJson(f.settings) ?? {}), lang });
  return lang;
}

export const TEXT = {
  en: {
    by: 'by Bitcoiners', dataAt: 'Data {time}', waiting: 'Collecting the first data…',
    stale: 'Data from {time}: the explorer does not answer ({error}). The page shows the last data.',
    filling: 'Filling the week: the data covers {h} h of 168. Places over 7 days are not final yet.',
    mineTitle: 'My validators', mineEmpty: 'No validators of yours yet: add a trac1… address in the list below.',
    place24: 'Place · 24 h', place7: 'Place · 7 d', of: 'of {n}', v24: 'Validations · 24 h', v7: 'Validations · 7 d', vsMedian: 'median {n}',
    lastVal: 'Last validation', license: 'License', balance: 'Balance', share: 'Share',
    level_ok: 'Validating', level_warn: 'Silent longer than usual', level_bad: 'Silent far longer than usual', level_info: 'No validations yet', level_unknown: 'Not judged',
    a_ok: 'Validating: last {minutes} ago, alert after {warn}.', a_silent: 'No validation for {minutes} (usual gap {usual}, alert after {warn}).',
    a_never: 'No validation yet: {minutes} since its last own record or the start of the data (alert after {warn}).', a_noneYet: 'No validation yet ({minutes} since its last own record).',
    a_back: 'Validating again.', a_staleData: 'Not judged: the explorer data is {minutes} old.', a_networkQuiet: 'Not judged: the whole network has been quiet for {minutes}.',
    a_notValidator: 'Not a validator (no license or role).',
    netTitle: 'Network', validators: 'Validators', active24: 'Validated · 24 h', active7: 'Validated · 7 d', silentN: 'Silent this week',
    median24: 'Median · 24 h', median7: 'Median · 7 d', licenses: 'Licenses seen', maxLicense: 'highest no. {n}', validations24: 'Validations · 24 h', leader: 'Leader · 24 h',
    tableTitle: 'All validators', search: 'Address, name or license no.', rankBy: 'Rank by', p24: '24 h', p7: '7 d', onlyMine: 'Only mine',
    cPlace: '#', cValidator: 'Validator', cLicense: 'Lic.', cV24: '24 h', cShare: 'Share', cV7: '7 d', cLast: 'Last validation', cBalance: 'Balance, TRAC',
    silentTag: 'silent', shown: '{n} of {total}', showAll: 'Show all {n}', noMatch: 'Nothing found.',
    chartTitle: 'Validations per hour', c48: '48 h', c7d: '7 d', chartEmpty: 'No validations in this period.', perHour: '{n} per hour on average',
    openExplorer: 'Explorer', addMine: 'Add to mine', removeMine: 'Remove from mine', close: 'Close',
    limitsOwn: 'Alert after {warn} without a validation: 4 × its usual gap ({usual}) or 1.25 × its long pause.',
    limitsNet: 'Alert after {warn} without a validation (few validations of its own yet: judged by the network median).',
    holdersTitle: 'All license holders',
    holdersText: 'The table lists validators that validated in the last 7 days, plus yours. To find license holders that stayed silent, the app reads every holder once: about {req} requests, about {min} min at a gentle pace. Run it when you need it.',
    holdersStart: 'Scan all holders', holdersCancel: 'Stop', holdersList: 'Reading the holder list: {n} of {total}…',
    holdersRun: 'Checking holders: {done} of {total}, {found} with a license so far.',
    holdersDone: 'Last scan {time}: {found} license holders, {silent} of them silent this week.',
    holdersFailed: 'The scan stopped: {error}. It resumes where it stopped.', holdersCancelled: 'The scan was stopped at {done} of {total}.',
    watchTitle: 'My validators list', watchHint: 'Highlighted in the table and watched for silence. Up to 50.', add: 'Add', name: 'Name', address: 'Address',
    remove: 'Remove', sure: 'Sure?',
    alertsTitle: 'Alerts', noAlerts: 'No alerts.', raised: 'alert', cleared: 'back',
    interval: 'Refresh every', minutes: 'min', save: 'Save', saved: 'Saved.',
    readOnly: 'Read-only: public data of explorer.trac.network. No keys, no wallet, no money.',
    how: 'Validations are counted from the network records (who validated each record), 24 h and 7 days. Place = 1 + the number of validators with more validations.',
    never: 'never', justNow: 'just now', ago: '{n} ago',
    summaryOk: '{n} of mine validating', summaryBad: '{n} silent longer than usual', summaryEmpty: 'No validators of mine', summaryWait: 'Collecting data',
    pMine: 'My validators', pTop: 'Top 10 · 24 h', pAlerts: 'Alerts', pWatch: 'Add my validator',
  },
  ru: {
    by: 'by Bitcoiners', dataAt: 'Данные {time}', waiting: 'Собираю первые данные…',
    stale: 'Данные от {time}: обозреватель не отвечает ({error}). На странице — последние данные.',
    filling: 'Набираю неделю: данные покрывают {h} ч из 168. Места за 7 дней пока не окончательные.',
    mineTitle: 'Мои валидаторы', mineEmpty: 'Своих валидаторов пока нет: добавьте адрес trac1… в списке ниже.',
    place24: 'Место · 24 ч', place7: 'Место · 7 дн', of: 'из {n}', v24: 'Валидаций · 24 ч', v7: 'Валидаций · 7 дн', vsMedian: 'медиана {n}',
    lastVal: 'Последняя валидация', license: 'Лицензия', balance: 'Баланс', share: 'Доля',
    level_ok: 'Валидирует', level_warn: 'Молчит дольше обычного', level_bad: 'Молчит намного дольше обычного', level_info: 'Валидаций ещё нет', level_unknown: 'Не оценить',
    a_ok: 'Валидирует: последняя {minutes} назад, тревога после {warn}.', a_silent: 'Нет валидаций {minutes} (обычный промежуток {usual}, тревога после {warn}).',
    a_never: 'Ещё ни одной валидации: {minutes} с его последней записи или начала данных (тревога после {warn}).', a_noneYet: 'Валидаций пока нет ({minutes} с его последней записи).',
    a_back: 'Снова валидирует.', a_staleData: 'Не оценить: данным обозревателя {minutes}.', a_networkQuiet: 'Не оценить: вся сеть молчит {minutes}.',
    a_notValidator: 'Не валидатор (нет лицензии или роли).',
    netTitle: 'Сеть', validators: 'Валидаторов', active24: 'Валидировали · 24 ч', active7: 'Валидировали · 7 дн', silentN: 'Молчат неделю',
    median24: 'Медиана · 24 ч', median7: 'Медиана · 7 дн', licenses: 'Лицензий видно', maxLicense: 'наибольший № {n}', validations24: 'Валидаций · 24 ч', leader: 'Лидер · 24 ч',
    tableTitle: 'Все валидаторы', search: 'Адрес, имя или № лицензии', rankBy: 'Места по', p24: '24 ч', p7: '7 дн', onlyMine: 'Только мои',
    cPlace: '№', cValidator: 'Валидатор', cLicense: 'Лиц.', cV24: '24 ч', cShare: 'Доля', cV7: '7 дн', cLast: 'Последняя валидация', cBalance: 'Баланс, TRAC',
    silentTag: 'молчит', shown: '{n} из {total}', showAll: 'Показать все {n}', noMatch: 'Ничего не найдено.',
    chartTitle: 'Валидации по часам', c48: '48 ч', c7d: '7 дн', chartEmpty: 'За этот период валидаций нет.', perHour: 'в среднем {n} в час',
    openExplorer: 'Обозреватель', addMine: 'В мои', removeMine: 'Убрать из моих', close: 'Закрыть',
    limitsOwn: 'Тревога после {warn} без валидаций: 4 × его обычный промежуток ({usual}) или 1,25 × его долгая пауза.',
    limitsNet: 'Тревога после {warn} без валидаций (своих валидаций пока мало — по медиане сети).',
    holdersTitle: 'Все держатели лицензий',
    holdersText: 'В таблице — валидаторы, которые валидировали за 7 дней, и ваши. Чтобы найти молчащих держателей лицензий, приложение один раз читает всех держателей: ≈ {req} запросов, ≈ {min} мин в бережном темпе. Запускайте, когда нужно.',
    holdersStart: 'Проверить всех держателей', holdersCancel: 'Остановить', holdersList: 'Читаю список держателей: {n} из {total}…',
    holdersRun: 'Проверяю держателей: {done} из {total}, с лицензией пока {found}.',
    holdersDone: 'Последняя проверка {time}: держателей лицензий {found}, из них молчат неделю {silent}.',
    holdersFailed: 'Проверка прервалась: {error}. Продолжится с того же места.', holdersCancelled: 'Проверка остановлена на {done} из {total}.',
    watchTitle: 'Список моих валидаторов', watchHint: 'Подсвечены в таблице, за ними следит тревога. До 50 адресов.', add: 'Добавить', name: 'Имя', address: 'Адрес',
    remove: 'Убрать', sure: 'Точно?',
    alertsTitle: 'Тревоги', noAlerts: 'Тревог нет.', raised: 'тревога', cleared: 'норма',
    interval: 'Обновлять каждые', minutes: 'мин', save: 'Сохранить', saved: 'Сохранено.',
    readOnly: 'Только чтение: публичные данные explorer.trac.network. Без ключей, кошелька и денег.',
    how: 'Валидации считаются по записям сети (кто валидировал каждую запись) за 24 ч и 7 дней. Место = 1 + число валидаторов, у которых валидаций больше.',
    never: 'никогда', justNow: 'только что', ago: '{n} назад',
    summaryOk: 'валидируют {n} моих', summaryBad: 'молчат дольше обычного: {n}', summaryEmpty: 'Своих валидаторов нет', summaryWait: 'Собираю данные',
    pMine: 'Мои валидаторы', pTop: 'Топ-10 · 24 ч', pAlerts: 'Тревоги', pWatch: 'Добавить свой валидатор',
  },
  zh: {
    by: 'by Bitcoiners', dataAt: '数据 {time}', waiting: '正在收集首批数据…',
    stale: '数据截至 {time}：区块浏览器无响应（{error}）。页面显示最后一次数据。',
    filling: '正在补齐一周数据：已覆盖 168 小时中的 {h} 小时。7 天排名尚未最终确定。',
    mineTitle: '我的验证节点', mineEmpty: '还没有您的验证节点：请在下方列表中添加 trac1… 地址。',
    place24: '排名 · 24 小时', place7: '排名 · 7 天', of: '共 {n}', v24: '验证次数 · 24 小时', v7: '验证次数 · 7 天', vsMedian: '中位数 {n}',
    lastVal: '最近一次验证', license: '许可证', balance: '余额', share: '占比',
    level_ok: '正在验证', level_warn: '沉默时间比平时长', level_bad: '沉默时间远比平时长', level_info: '尚无验证', level_unknown: '无法判断',
    a_ok: '正在验证：最近一次在 {minutes} 前，超过 {warn} 报警。', a_silent: '已 {minutes} 没有验证（平时间隔 {usual}，超过 {warn} 报警）。',
    a_never: '尚无验证：距其最近一条记录或数据起点已 {minutes}（超过 {warn} 报警）。', a_noneYet: '尚无验证（距其最近一条记录 {minutes}）。',
    a_back: '恢复验证。', a_staleData: '无法判断：区块浏览器数据已过 {minutes}。', a_networkQuiet: '无法判断：整个网络已沉默 {minutes}。',
    a_notValidator: '不是验证节点（无许可证或角色）。',
    netTitle: '网络', validators: '验证节点', active24: '24 小时内验证过', active7: '7 天内验证过', silentN: '本周沉默',
    median24: '中位数 · 24 小时', median7: '中位数 · 7 天', licenses: '可见许可证', maxLicense: '最大编号 {n}', validations24: '验证次数 · 24 小时', leader: '第一名 · 24 小时',
    tableTitle: '全部验证节点', search: '地址、名称或许可证编号', rankBy: '排名依据', p24: '24 小时', p7: '7 天', onlyMine: '只看我的',
    cPlace: '#', cValidator: '验证节点', cLicense: '许可证', cV24: '24 小时', cShare: '占比', cV7: '7 天', cLast: '最近验证', cBalance: '余额, TRAC',
    silentTag: '沉默', shown: '{n} / {total}', showAll: '显示全部 {n}', noMatch: '未找到。',
    chartTitle: '每小时验证次数', c48: '48 小时', c7d: '7 天', chartEmpty: '此期间没有验证。', perHour: '平均每小时 {n} 次',
    openExplorer: '区块浏览器', addMine: '加入我的', removeMine: '从我的移除', close: '关闭',
    limitsOwn: '超过 {warn} 无验证即报警：其平时间隔（{usual}）的 4 倍或其长停顿的 1.25 倍。',
    limitsNet: '超过 {warn} 无验证即报警（自身验证尚少：按网络中位数判断）。',
    holdersTitle: '全部许可证持有者',
    holdersText: '表格列出最近 7 天内验证过的节点以及您的节点。要找出一直沉默的许可证持有者，应用会逐一读取所有持有者一次：约 {req} 次请求，以温和速度约 {min} 分钟。需要时再运行。',
    holdersStart: '扫描全部持有者', holdersCancel: '停止', holdersList: '正在读取持有者列表：{n} / {total}…',
    holdersRun: '正在检查持有者：{done} / {total}，目前有许可证的 {found} 个。',
    holdersDone: '上次扫描 {time}：许可证持有者 {found} 个，其中本周沉默 {silent} 个。',
    holdersFailed: '扫描中断：{error}。将从中断处继续。', holdersCancelled: '扫描已在 {done} / {total} 处停止。',
    watchTitle: '我的验证节点列表', watchHint: '在表格中高亮显示，并监控沉默。最多 50 个。', add: '添加', name: '名称', address: '地址',
    remove: '移除', sure: '确定？',
    alertsTitle: '报警', noAlerts: '没有报警。', raised: '报警', cleared: '恢复',
    interval: '刷新间隔', minutes: '分钟', save: '保存', saved: '已保存。',
    readOnly: '只读：explorer.trac.network 的公开数据。无私钥、无钱包、不涉及资金。',
    how: '验证次数按网络记录统计（每条记录由谁验证），分 24 小时和 7 天。排名 = 1 + 验证次数更多的节点数。',
    never: '从未', justNow: '刚刚', ago: '{n}前',
    summaryOk: '我的 {n} 个正在验证', summaryBad: '{n} 个沉默时间比平时长', summaryEmpty: '没有我的验证节点', summaryWait: '正在收集数据',
    pMine: '我的验证节点', pTop: '前 10 名 · 24 小时', pAlerts: '报警', pWatch: '添加我的验证节点',
  },
};

const UNITS = { en: ['min', 'h', 'd'], zh: ['分钟', '小时', '天'], ru: ['мин', 'ч', 'дн'] };
const fmt = (lang, v) => (lang === 'ru' ? String(v).replace('.', ',') : String(v));

/** Minutes as "45 min", "7 h", "3 d" (one decimal under 10 h). */
export function dur(lang, minutes) {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  const [m, h, d] = UNITS[lang] ?? UNITS.en;
  const sp = lang === 'zh' ? ' ' : ' ';
  if (minutes < 90) return `${Math.round(minutes)}${sp}${m}`;
  if (minutes < 48 * 60) return `${fmt(lang, minutes < 600 ? Math.round(minutes / 6) / 10 : Math.round(minutes / 60))}${sp}${h}`;
  return `${fmt(lang, Math.round(minutes / 144) / 10)}${sp}${d}`;
}

export function t(lang, key, params = {}) {
  const s = TEXT[lang]?.[key] ?? TEXT.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (params[k] === undefined || params[k] === null ? '' : String(params[k])));
}

/** The sentence for an alert/judgement { key, params }. */
export function judgeText(lang, j) {
  const p = j?.params ?? {};
  return t(lang, 'a_' + (j?.key ?? 'ok'), { minutes: dur(lang, p.minutes), warn: dur(lang, p.warn), usual: dur(lang, p.usual) });
}
