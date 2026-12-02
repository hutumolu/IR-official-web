# XMax IR 官网升级交接

本次升级包含自动同步和 IR 后台补录，适用于已经在公司 Linux 服务器运行的 ir.xmax.com。下文沿用原部署路径 `/opt/xmax-ir`、服务 `xmax-ir.service`、运行用户 `xmaxir` 和数据目录 `/var/lib/xmax-ir`。开始前请和现场服务配置核对路径和用户。需要 Node.js 18 或以上和 Python 3.9 或以上。

## 从旧版升级

1. 拷贝并解压 ZIP，进入解压后的 `xmax-ir-server` 目录。在服务器上备份现有程序和后台数据。备份目录只供 IT 管理员访问。

   ```bash
   app=/opt/xmax-ir
   storage=/var/lib/xmax-ir
   backup="/var/backups/xmax-ir-$(date +%Y%m%d-%H%M%S)"
   sudo install -d -m 0700 "$backup"
   sudo cp -a "$app" "$backup/app"
   sudo cp -a "$storage" "$backup/data"
   ```

2. 更新程序并启用 13F 定时汇总。沿用现有 `.env`、Nginx 配置、证书、CMS 数据和上传文件。此前已经迁移过旧站资料的话，此次无需再跑迁移命令。若 IT 曾在压缩包之外修改线上程序，请在覆盖前合并现场改动。

   ```bash
   sudo cp -a api public tools deploy server.js package.json README.md UPDATE.md "$app/"
   sudo chmod -R a+rX "$app/api" "$app/public" "$app/tools" "$app/deploy"
   sudo chmod a+r "$app/server.js" "$app/package.json"
   sudo install -m 0644 deploy/xmax-ir-ownership.service /etc/systemd/system/
   sudo install -m 0644 deploy/xmax-ir-ownership.timer /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl restart xmax-ir
   sudo systemctl enable --now xmax-ir-ownership.timer
   sudo systemctl start --no-block xmax-ir-ownership.service
   ```

   上述文件权限调整只作用于程序文件，便于网站服务用户读取。请保留实际配置文件和数据目录原有权限。若使用自定义数据目录，先将 ownership 服务的 `ReadWritePaths` 改为实际目录。运行用户需要有权读取 `.env` 和写入数据目录。首次下载三批 SEC 归档可能耗时数分钟，需要留出 350 MB 以上临时磁盘空间。以后只下载新出现的批次。服务器需能访问 SEC、公司主站、现有行情源和已经配置的订阅源。

3. 从服务器和公网检查。请 IR 登录后台并验证可以看到「财报、持股与网站内容」。确认 11 月 3 日预告和 11 月 13 日正式新闻都可查看，并确认 `/api/filings` 的 `reports` 及 `/api/financials` 的 `latest` 为最近可用期。若接口的 `stale` 为 `true`，页面正在使用最近一次成功数据或随版本提供的已核对数据。

   ```bash
   curl -fsS http://127.0.0.1:3000/healthz
   curl -fsS https://ir.xmax.com/api/filings
   curl -fsS https://ir.xmax.com/api/financials
   curl -fsS https://ir.xmax.com/api/news
   curl -fsS https://ir.xmax.com/api/ownership
   sudo systemctl list-timers xmax-ir-ownership.timer
   sudo journalctl -u xmax-ir -u xmax-ir-ownership.service -n 80 --no-pager
   ```

   若 `/api/ownership` 的 `data` 为空，请等首次导入结束并查看该服务日志。持股来源是 [SEC 批量归档](https://www.sec.gov/data-research/sec-markets-data/form-13f-data-sets)。当期归档发布前，网站使用最近一期可用数据，显示实际持股报告日期。

## 新闻与财报的更新规则

- 公司主站新闻、随 SEC 8-K 提交的新闻附件以及已配置的公司专属 GlobeNewswire RSS 或 Atom 会自动同步到 IR 网站。若新闻只在 GlobeNewswire 发布，又没有在主站转载，可在 `.env` 的 `GNW_RSS` 一次性配置公司专属新闻源，也可从后台录入。
- 首页、财务页和报告链接共用动态财报数据。年报发布后滚动到新财年。报表未单列第四季度时，用全年数据减前三季度。API 服务收入和收入构成以当期原件为准，无法核对时显示空缺。
- 后台数据和上传文件、公开数据缓存及 13F 汇总放在 `STORAGE_DIR`。正常升级时保留该目录。若证券的 CUSIP 变更，IT 可在 `.env` 更新 `OWNERSHIP_CUSIP` 后启动一次 13F 服务。

## IR 日常更新

打开 [官网后台](https://ir.xmax.com/admin.html)。登录后，下面的内容可以自行发布。

| 内容 | 后台入口和操作 |
|---|---|
| 新闻和业绩新闻稿 | 在「新闻稿」新增，粘贴正文或填公开原文链接。正式业绩稿可选对应财报报告期，业绩表会显示新闻稿链接。 |
| 财报和股本 | 在「财报、持股与网站内容」选择「财报和股本」。选择报告期，可带入官网数据后只补缺项，或录入新的季报、年报。填写公开链接，也可以上传公开原件。 |
| SEC 文件及公告 | 在「SEC 文件」填写表格类型、日期、标题与公开原件。只缺财报链接时也可在这里补录。 |
| 机构持股 | 在「机构持股」按一期报告期粘贴 Excel。列顺序为机构名称、股数、期末市值（美元，可空）、CIK（可空），并填公开数据来源。 |
| 首页时间轴与活动 | 在「首页时间轴」补公司已公开的重要动态，或在「投资者活动」发布业绩会、路演及活动链接。 |
| 问答、首页介绍、指数和邮箱 | 在「投资者问答」发布问答，在「网站信息」更新首页介绍、指数信息和对外 IR 邮箱。需要替换原站问答时，可选「仅展示后台问答」。 |
| 公司治理与投资者资料 | 在「公司治理文件」或「简报资料」上传或替换文件，点击「保存并发布」。 |

在「财报、持股与网站内容」里每条记录单独发布。该期补录会应用在相应栏目，下一期自动数据到达时会接替首页。撤回某条补录后，同期若有自动数据，会恢复显示。这些后台记录随服务器目录备份保存。

## 后台登录

本版后台使用网站发布密码。请 Simon 在本次部署时通过公司认可的私密方式把可用密码交给 IR。IR 打开 [官网后台](https://ir.xmax.com/admin.html)，输入密码后即可发布内容，无需用户名。

通常从服务器 `.env` 的 `ADMIN_PASSWORD` 读取密码。如果服务进程已经设置了此变量，则优先使用服务环境中的值。现有密码无法交接时，请 Simon 在生效的配置来源设置一条新的随机长密码并重启 `xmax-ir`，再私下交给 IR。ZIP 不包含生产密码。

交接时请 IR 用自己的浏览器登录，打开「财报、持股与网站内容 → 财报和股本」，点「带入官网当前数据」确认可读。这个操作不发布内容。第一次正式发布可以使用已公开、确实需要更新的材料。

## 回退

若上线检查异常，停用新增的 13F 定时任务，把上述备份中的程序文件复制回部署目录，然后重启原服务。保留当前数据目录以免覆盖升级后录入的资料。若确认数据受损，再由 IT 单独按备份处理。
