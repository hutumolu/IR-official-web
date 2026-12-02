# XMax Inc. 投资者关系网站（ir.xmax.com）部署与维护文档

已上线站点升级请先看 [UPDATE.md](UPDATE.md)。新装站点按本文第 4 节操作。

本仓库是 XMax Inc.（NASDAQ: XMAX）投资者关系网站的全部代码，部署在公司自己的 Linux 服务器上（建议香港），由 Nginx 提供 HTTPS，Node.js 运行网站程序。**不依赖任何第三方托管平台，也不需要安装任何 npm 依赖包。**

---

## 1. 架构

```
访客 ──HTTPS──> Nginx (443) ──> Node.js server.js (127.0.0.1:3000)
                                   ├─ public/         网页、后台页面、logo、字体（静态文件）
                                   ├─ /api/...        股价、SEC 文件、财务数据、新闻、后台接口
                                   ├─ /news/:id       新闻全文页（服务器端生成，利于搜索引擎收录）
                                   ├─ /files/...      后台上传的文件（存放在 STORAGE_DIR/files）
                                   └─ 响应缓存         防止频繁请求 SEC 和行情接口
服务器外部请求：SEC EDGAR（data.sec.gov、www.sec.gov）、公司主站（xmax.com）、Finnhub（股价）、已配置的 GlobeNewswire 新闻源
访客浏览器外部请求：仅"股票信息"页的 TradingView 走势图组件
```

## 2. 目录结构

| 路径 | 作用 |
|---|---|
| `server.js` | 网站主程序（Node.js 18+，只用 Node 自带模块） |
| `public/index.html` | 网站主页面（全部栏目、11 种语言） |
| `public/admin.html` | 后台（中文界面）：公司治理文件、简报资料、新闻稿 |
| `public/logo.png`、`public/fonts/` | Logo 和网页字体（本站托管，SIL 开源字体协议） |
| `api/quote.js` | 股价（Finnhub），缓存 5 秒 |
| `api/filings.js` | SEC 文件列表和历期业绩链接，约 5 分钟检查一次 |
| `api/financials.js` | 财务数据（SEC Company Facts 与公告原文报表），约 5 分钟检查一次 |
| `api/news.js`、`api/_list.js`、`api/_news.js` | 新闻列表和历史缓存，合并 SEC 8-K 附件、公司主站、授权新闻源及后台新闻 |
| `api/article.js` | 新闻全文页 `/news/:id` |
| `api/docs.js` | 治理文件和简报资料（后台读写） |
| `api/newscms.js` | 后台新闻稿（后台读写） |
| `api/upload.js` | 后台文件上传（写入 `STORAGE_DIR/files`） |
| `api/_store.js` | 本地存储（后台内容和上传文件） |
| `api/sitemap.js`、`api/robots.js` | 站点地图和爬虫规则 |
| `tools/migrate.js` | 一次性数据迁移工具（从旧站点搬内容和文件） |
| `deploy/xmax-ir.service` | systemd 服务（开机自启、崩溃自动重启） |
| `deploy/nginx-ir.xmax.com.conf` | Nginx 配置示例 |
| `.env.example` | 配置模板 |

`api/` 下以 `_` 开头的文件只供程序内部调用，网页无法访问。`server.js`、`.env`、`api/`、`tools/` 等都不会被网页访问到，只有 `public/` 和 `/files/` 对外。

## 3. 服务器要求

- Linux（Ubuntu 22.04/24.04、Debian 12、CentOS/Rocky 9 均可），建议香港机房
- Node.js **18 或以上**（建议 22 LTS）
- Nginx（负责 HTTPS 证书）
- Python 3.9 或以上（SEC 13F 定时汇总，仅用标准库）
- 服务器能访问 `data.sec.gov`、`www.sec.gov`、`finnhub.io`以及 xmax.com 和已配置的新闻源（出站 HTTPS）
- 磁盘：程序约 1 MB，上传文件按需（每份 PDF 通常几 MB）

## 4. 部署步骤

以下以 Ubuntu 为例，程序放在 `/opt/xmax-ir`，数据放在 `/var/lib/xmax-ir`，运行用户为 `xmaxir`。

**4.1 安装 Node.js 和创建用户**
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs nginx
node -v                      # 需显示 v18 或以上
sudo useradd --system --home /opt/xmax-ir --shell /usr/sbin/nologin xmaxir
```

**4.2 放置程序和数据目录**
```bash
sudo mkdir -p /opt/xmax-ir /var/lib/xmax-ir
sudo cp -r ./* ./.env.example /opt/xmax-ir/          # 在解压后的代码目录中执行
sudo chown -R root:root /opt/xmax-ir
sudo chown -R xmaxir:xmaxir /var/lib/xmax-ir
sudo chmod 750 /var/lib/xmax-ir
```

**4.3 配置 `.env`**
```bash
sudo cp /opt/xmax-ir/.env.example /opt/xmax-ir/.env
sudo nano /opt/xmax-ir/.env          # 按下表填写
sudo chown root:xmaxir /opt/xmax-ir/.env && sudo chmod 640 /opt/xmax-ir/.env
```

| 变量 | 必填 | 说明 |
|---|---|---|
| `PORT` / `HOST` | 是 | 默认 `3000` / `127.0.0.1`（只允许本机 Nginx 访问） |
| `SITE_URL` | 是 | `https://ir.xmax.com`，用于新闻页 canonical 链接、站点地图 |
| `STORAGE_DIR` | 是 | `/var/lib/xmax-ir`，后台内容和上传文件，**需定期备份** |
| `ADMIN_PASSWORD` | 是 | 后台密码，建议 16 位以上随机字符 |
| `QUOTE_API_KEY` | 是 | Finnhub API Key（正式展示需商业授权，见第 8 节） |
| `SEC_UA` | 是 | `XMax Inc. Investor Relations IR@XMax.com`（SEC 要求标明公司和联系邮箱） |
| `UPLOAD_MAX_MB` | 否 | 上传文件大小上限，默认 200 |
| `GNW_RSS` | 否 | GlobeNewswire 全文推送地址（如开通） |

**4.4 设为系统服务（开机自启、崩溃自动重启）**
```bash
sudo cp /opt/xmax-ir/deploy/xmax-ir.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now xmax-ir
sudo systemctl status xmax-ir          # 应为 active (running)
curl -s http://127.0.0.1:3000/healthz  # 应返回 {"ok":true,"storage":true}
```
如 `node` 不在 `/usr/bin`，`ExecStart` 使用了 `/usr/bin/env node`，一般无需修改。

安装并启用 13F 定时服务的命令见 [UPDATE.md](UPDATE.md)。新装站点在安装主服务后也执行其中的定时服务部分。

**4.5 配置 Nginx**
```bash
sudo cp /opt/xmax-ir/deploy/nginx-ir.xmax.com.conf /etc/nginx/sites-available/ir.xmax.com.conf
# 修改其中的 ssl_certificate / ssl_certificate_key 为公司证书路径
sudo ln -s /etc/nginx/sites-available/ir.xmax.com.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```
要点：`client_max_body_size 210m`（后台上传）、`proxy_request_buffering off`（大文件直接流式写入）。**不要**在 Nginx 对 `/api/` 做缓存，程序自带缓存。

**4.6 从旧站点迁移数据（只需一次）**

旧站点上已有的后台内容（治理文件、简报资料、后台新闻稿、中文标题设置）和上传的文件，用迁移工具搬过来：
```bash
cd /opt/xmax-ir
sudo -u xmaxir node tools/migrate.js https://xmax-ir.vercel.app
```
工具会下载旧站点上传的文件到 `STORAGE_DIR/files`，把链接改成 `/files/...`，其他链接（SEC、xmax.com 等）不变。如果新服务器上已经有后台内容，工具会拒绝覆盖；确需覆盖时加 `--force`。迁移完成后重启一次服务：`sudo systemctl restart xmax-ir`。

**4.7 上线检查**

依次打开并确认：
- `https://ir.xmax.com/` 首页正常，股价卡片显示价格
- `https://ir.xmax.com/api/news`、`/api/quote`、`/api/filings`、`/api/financials` 返回数据
- 首页最新新闻、新闻列表和业绩页的新闻稿链接一致。正文可用时站内展示，原文链接可回到公告源
- /api/ownership 在第一次 SEC 13F 汇总成功后返回持股数据。首次下载数据包可能耗时数分钟
- "投资者资源"里的文件能下载，地址为 `ir.xmax.com/files/...`
- `https://ir.xmax.com/admin.html` 能登录，三个栏目都能打开
- `https://ir.xmax.com/sitemap.xml` 中的链接都是 `https://ir.xmax.com/...`

## 5. 日常维护

| 事项 | 方法 |
|---|---|
| 查看运行状态 / 日志 | `systemctl status xmax-ir`、`journalctl -u xmax-ir -f` |
| 修改配置 | 编辑 `/opt/xmax-ir/.env` 后 `sudo systemctl restart xmax-ir` |
| 更新代码 | 覆盖 `/opt/xmax-ir` 中的程序文件（**不要动 `.env` 和 `STORAGE_DIR`**），然后重启服务 |
| 备份 | 每日备份 `STORAGE_DIR`（`/var/lib/xmax-ir`），内容很小；程序代码以 Git 仓库为准 |
| 恢复 | 把备份的 `STORAGE_DIR` 放回原处并重启服务 |
| 健康检查（监控用） | `GET /healthz` 返回 `{"ok":true,"storage":true}` |

## 6. 内容更新

IR 后台补录操作见 [UPDATE.md](UPDATE.md) 的「IR 日常更新」。补录按报告期生效，自动同步继续运行。

| 内容 | 方式 |
|---|---|
| 股价 | 自动（常规交易时段每 5 秒刷新，盘前盘后显示收盘价） |
| SEC 文件列表、首页滚动公告 | 自动 |
| 财务图表、季度和年度表格、总收入/现金/总资产卡片 | 自动（新 10-Q/10-K 提交后） |
| 附在 8-K 的业绩与新闻稿附件 | 自动发现并提供原始公告链接 |
| 未提交 SEC 的新闻稿 | 公司主站转载或已配置的新闻源发布后自动同步。两者都没有时可以从后台发布 |
| 自动新闻的中文标题、分类、隐藏 | 后台 → 新闻稿 → 编辑 |
| 公司治理文件、简报资料 | 后台上传和发布 |
| 机构持股 | 定时任务每日查 SEC 13F 季度数据集。首页、机构明细和图表共用同一期 |
| API 服务收入、收入构成 | 自动从当期 10-Q 或 10-K 报表读取并核对。期间无可核对分项时显示空缺 |
| 首页报告卡、已发行股数、披露时间轴和季度与年度业绩 | 自动使用 SEC 文件和新闻源。初步新闻与正式业绩分别保留 |
| 投资者问答与普通页面文案 | 可从后台新增问答或替换原有问答，在「网站信息」修改首页介绍、指数信息及 IR 邮箱 |
| 多语言文字 | `public/index.html` 的 `var D={...}`（11 种语言）、`var ZH={...}`；新闻页为 `api/article.js` 的 `const T` |

后台发布后网站立即更新（程序会清除缓存），访客刷新页面即可看到。

## 7. 安全说明

- 后台为单一密码登录，密码只存在服务器 `.env` 中。人员变动时请修改密码并重启服务。
- 上传只允许 PDF、PPT/PPTX、DOC/DOCX、XLS/XLSX、PNG、JPG，单个文件不超过 `UPLOAD_MAX_MB`；文件名会被清理，不能写到存储目录以外。
- 上传的文件对外公开（任何人拿到链接都能下载），只上传可以公开的材料。
- 下载文件带有沙箱安全头，浏览器不会执行其中的脚本。
- 程序只监听 `127.0.0.1`，外部只能经 Nginx 访问。
- 建议在 Nginx 层对 `/admin.html` 和 `/api/upload` 加 IP 白名单或公司 VPN 访问限制（可选）。

## 8. 正式运营前需确认的事项

1. **行情数据授权**：Finnhub 免费 Key 不适合在商业网站公开展示行情，需购买商业授权，或换成公司已有授权的数据商（修改 `api/quote.js` 中请求行情的部分，返回格式保持不变）。
2. **合规审核**：问答、免责声明，以及中文和其他语言译文（多为机器辅助翻译）需法务或合规审核。
3. **中国大陆访问测试**：在大陆网络（不开 VPN）实测 `ir.xmax.com`。股票信息页的 TradingView 走势图在大陆可能无法加载，其余功能不受影响。
4. **后台密码**：上线后设置新的强密码。

## 9. 常见问题

| 现象 | 处理 |
|---|---|
| 股价不显示 | 打开 `/api/quote` 看 `reason`：`missing_key` 表示未配置 `QUOTE_API_KEY`；其他为行情接口或网络问题 |
| SEC 文件、财务数据为空 | 检查服务器能否访问 `data.sec.gov`；确认 `SEC_UA` 已填写 |
| 后台提示"文件存储目录无法写入" | 检查 `STORAGE_DIR` 是否存在且属于运行用户 `xmaxir` |
| 上传大文件失败，提示 413 | 调大 Nginx `client_max_body_size`，并与 `UPLOAD_MAX_MB` 保持一致 |
| 页面改了但看不到 | 浏览器强制刷新（Ctrl+F5）；Nginx 不要缓存 HTML |
| 服务起不来 | `journalctl -u xmax-ir -n 50` 查看错误；常见原因是端口被占用或 Node 版本过低 |

## 10. 已知限制与后续建议

- 后台为单一共享密码，可后续改为个人账号或接入公司 SSO。
- SEC 13F 的批量文件按季发布，单份机构报告可以较早出现。网站在批量文件更新后自动刷新。
- 新闻正文只有英文原文；如需中文正文，可接入翻译并人工审核。
- 仅在新闻稿平台发布的稿件需要一次性接入该平台的公司专属订阅源，也可以后台录入。
