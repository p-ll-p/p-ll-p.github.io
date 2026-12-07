# 红利量化助手（手机 PWA）

个人用的安卓 PWA：打开就能看 515080、600177 等标的的日线指标、技术评分和 70/30 核心-卫星信号。不推送、不自动交易、不需要后端。

## 快速开始

### 电脑上本地预览

双击 `start_server.bat`，或：

```bat
cd mobile
python -m http.server 8000
```

浏览器打开 <http://localhost:8000>。

### 安卓手机访问（同一 Wi-Fi）

1. 电脑上运行上面的命令；
2. 查看电脑局域网 IP：`ipconfig`，例如 `192.168.1.23`；
3. 手机 Chrome 打开 `http://192.168.1.23:8000`；
4. Chrome 菜单 → **添加到主屏幕**。

> 本地 HTTP 下 Service Worker 可能不注册，但不影响打开和刷新数据；要完整体验 PWA，请用下面的 HTTPS 托管。

## 推荐：免费 HTTPS 托管（手机随时打开）

把 `mobile/` 整个目录上传到任意静态托管（如果生成了 JSON，记得连 `data/chan_*.json`、`data/basket_*.json`、`data/fund_*.json`、`data/breadth.json` 一起上传）：

- **Cloudflare Worker（当前使用）**：在项目根目录运行 `wrangler deploy`，配置见 `wrangler.toml`；
- **Cloudflare Pages**：拖拽 `mobile/` 目录即可，免费 HTTPS；
- **GitHub Pages**：把 `mobile/` 放进仓库，Settings → Pages 选择目录；
- **Netlify / Vercel**：拖拽部署。

当前可用地址：

```text
GitHub Pages（手机推荐）：
https://p-ll-p.github.io/stock/

Cloudflare Worker（保留备用）：
https://orange-violet-4e60.804343997.workers.dev/
```

GitHub Pages 更新：

```bat
tools\deploy_pages.bat
```

部署后用手机 Chrome 打开网址，菜单 → **添加到主屏幕**，就像 App 一样。

## 数据来源

- 腾讯前复权日线：`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get`
- 腾讯实时行情：`https://qt.gtimg.cn/q=sh515080`
- 日线最多 640 根（约 2.5 年），足够算 RSI、MA60/MA250、技术评分；
- 数据在收盘后更新；免费接口可能延迟或变更，不保证实时。

## 当前策略

| 策略 | 说明 |
| --- | --- |
| 70/30 核心-卫星 | 515080 长期底仓 + RSI6 卫星 |
| ETF 60 日动量轮动 | 515080 / 512890 / 510300 / 518880，511880 防守 |
| RSI/KDJ 均值回归 | ADX + RSI6 + KDJ + 布林 + ATR |
| 技术评分 | 趋势/动量/资金/结构 |
| 缠论结构 | chan.py 确认买卖点 + 中枢 |
| 仓位计算 | A股/ETF 100 份/手，按风险/单票上限/现金约束，显示手数 |
| 篮子层 | ETF 前十大、行业集中、breadth、份额变化 |
| 拥挤层 | 溢价、成交额/RSI/20日分位 |
| 基本面 | PE/PB/股息率/财报/分红，ETF 规模/跟踪误差 |
| 市场广度 | 全 A 涨跌家数、涨跌停、成交额、领涨领跌 |
| 短线期望 | 胜率/盈亏比/成本 → 单笔与年化期望 |

## 包含内容

- 515080 中证红利ETF、600177 雅戈尔、510880、512890、510300；
- RSI6 / RSI14、MA5/10/20/60/120/250、MACD、KDJ、PSY、BIAS、ATR、60 日回撤、量比；
- 技术评分（趋势/动量/资金/结构）；
- 70/30 核心-卫星状态：RSI6 < 20 买、> 70 卖；
- **RSI/KDJ 均值回归观察**：ADX14 过滤强空头、RSI6/KDJ 超卖、布林 %B、KDJ 低位金叉、ATR 止损与布林中轨目标；
- **ETF 60 日动量轮动**：515080 / 512890 / 510300 / 518880，正动量取前 2，空缺转 511880；
- **缠论结构（可选）**：最新确认买卖点、中枢区间、位置、笔/段/中枢数量；
- 关键支撑/阻力、52 周高低、股息率（手动配置）；
- 离线缓存：上次成功数据会保存在手机本地。

## 缠论结构（可选）

PWA 不直接跑缠论计算，而是读取 `data/chan_*.json`（当前支持 515080、600177、510880、512890、510300、513390）。

生成方式（在项目根目录执行）：

```bat
REM 先下载 https://github.com/Vespa314/chan.py 到 C:\chan.py
REM 需要 Python 3.11+ 和 pandas/numpy/matplotlib
python src/chan_export.py --chan-path C:\chan.py --all
```

脚本会：

- 读取 `data/515080.csv`、`data/600177_qfq.csv`；
- 转成 chan.py 的 CSV 格式；
- 计算笔、线段、中枢、买卖点；
- 输出 `mobile/data/chan_*.json`。

更新行情后需要重新运行一次脚本并重新部署 JSON。PWA 里只展示 `is_sure=true` 的确认买卖点，未确认的只做提示。

ETF 篮子 JSON：

```bat
python src/build_etf_basket.py
```

会更新 `mobile/data/basket_*.json`，PWA 的「篮子层」和「拥挤层」会读取。

基本面和市场广度：

```bat
python src/build_fundamentals.py
python src/build_breadth.py
```

生成 `mobile/data/fund_*.json` 和 `mobile/data/breadth.json`。

## 自定义

改 `app.js` 顶部的 `SYMBOLS` 和 `PLAN`：

```js
const PLAN = { cash: 100000, core: 0.7, rsiPeriod: 6, oversold: 20, overbought: 70 };
const ROTATION = {
  pool: ["sh515080", "sh512890", "sh510300", "sh518880"],
  safe: "sh511880",
  lookback: 60,
  topN: 2
};
```

- `cash`：本金；
- `core`：核心仓比例；
- `oversold` / `overbought`：卫星 RSI 阈值；
- `ROTATION.pool`：轮动候选；
- `ROTATION.safe`：防守资产；
- `lookback`：动量窗口（交易日）；
- `topN`：最多持有几只。

改完刷新页面即可。

## 限制

- 这是个人研究工具，不构成投资建议；
- 免费数据源可能延迟、限流或改接口；
- 不做推送、不做自动交易、不保存券商账号；
- 手机端不跑参数扫描/回测，回测请在电脑用 `src/quant.py` / `src/portfolio.py`；
- 如需给别人使用或上架应用商店，请先确认证券投资咨询、数据授权和应用商店金融类合规要求。
