# CET-6 突击站

基于 Node.js 的六级词汇速记与翻译练习应用，支持英译中、中译英、双向句译、整段英译与错词回练。

## 核心特性

- **五种练习模式**：英译中、中译英、句子双向翻译、段落翻译、错词重练，错词会保留原始出错方向。
- **小轮复习与续练**：支持 10 / 20 / 60 词轮次，按到期复习 > 未学新词 > 高错频词优先级排题，答错或看过完整答案的题目会在本轮补练一次，并支持中断续练。
- **规则判分 + 语义复核**：
  - 单词拼写支持对调、漏字等近似提示，释义支持多义项匹配；
  - 句译与段译基于等价表达、否定/反义/数量/主客交换检测自动判分，遇到无法确定等价性的改写时交给学习者自评复核，避免误判。
- **工程可靠性**：
  - **双数据库适配**：默认使用 `sql.js`（SQLite，原子临时文件写入），配置 `DATABASE_URL` 后自动切换为 PostgreSQL（`pg`）；
  - **幂等防重记账**：作答与复核提交通过 `attempt_id` + 请求指纹落入 `word_attempts`，并发重试仅记账一次，旧数据库自动兼容；
  - **接口防护与时区一致性**：统一题量参数校验、登录/注册参数校验与滑动窗口限流、可配置 CORS、正则安全转义，以及可配置时区（默认 UTC+8）的“今日复习”统计口径。
- **回归测试**：内置 `node --test` 单元与集成测试，覆盖判分规则、SQLite 实际练习流程、到期排序、并发幂等与参数边界。

## 技术栈

- **后端**：Node.js、Express、`bcryptjs`、`jsonwebtoken`
- **数据库**：`sql.js`（SQLite） / `pg`（PostgreSQL）
- **前端**：原生 HTML / CSS / JavaScript（`public/`）
- **测试**：Node.js 内置测试运行器（`node --test`）

## 目录结构

```text
.
├── server.js          # Express 服务入口、鉴权、限流与 API 路由
├── db.js              # SQLite (sql.js) 数据库适配与表结构初始化
├── db-pg.js           # PostgreSQL (pg) 数据库适配
├── grading.js         # 单词作答判分逻辑
├── translation.js     # 句译/段译规则判分与复核路由
├── seed-*.js          # 词库与段落数据导入脚本（启动时自动 seed）
├── public/            # 前端页面、样式与脚本
├── test/              # 单元测试与端到端回归测试（grading / learning）
└── .env.example       # 环境变量配置示例
```

## 快速开始

### 1. 安装依赖（Node.js 18 或更高版本）

```bash
npm ci
```

### 2. 配置环境变量（可选）

参考 [.env.example](.env.example) 复制为项目根目录下的 `.env`，或在启动环境中设置。
`npm start`（或 `node server.js`）自动读取该文件；已设置的环境变量优先，即使值为空。没有 `.env` 时仍使用默认配置。请勿提交含密钥的 `.env` 文件。

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | HTTP 监听端口 |
| `DATABASE_URL` | 空（使用 SQLite） | PostgreSQL 连接串 |
| `JWT_SECRET` | 数据库自动生成 | JWT 签名密钥 |
| `CORS_ORIGIN` | 允许任意来源 | 逗号分隔的跨域白名单 |
| `STATS_TZ_OFFSET_MINUTES` | `480`（UTC+8） | “今日复习”统计时区偏移（分钟） |
| `AUTH_RATE_LIMIT_MAX` | `60` | 登录/注册 15 分钟单 IP 最大请求数（`0` 关闭） |

### 3. 启动服务与运行测试

```bash
npm start
npm test
```

如需单独初始化词库，可执行 `npm run seed`。

## 主要 API 概览

| 方法与路径 | 说明 |
| --- | --- |
| `POST /api/auth/register` | 用户注册（含参数校验与限流） |
| `POST /api/auth/login` | 用户登录，签发 7 天有效期 JWT |
| `GET /api/auth/me` | 获取当前登录用户信息 |
| `GET /api/words/challenge?mode=&count=` | 拉取单词练习或错词重练题组（`count` 上限 1000） |
| `POST /api/words/answer` | 提交单词/句译作答与复核结果（支持 `attempt_id` 幂等） |
| `GET /api/words/:id/hints` | 获取 4 级渐进提示 |
| `GET /api/sentences/challenge?count=` | 拉取带例句的句译题组（`count` 上限 1000） |
| `GET /api/passages/challenge?count=` | 拉取段落翻译题组（`count` 上限 1000） |
| `POST /api/passages/answer` | 提交段落翻译与复核结果（支持 `attempt_id` 幂等） |
| `GET /api/stats` | 获取学习进度、到期复习、正确率与错词统计 |

## 部署说明

线上多人部署建议配置 `DATABASE_URL`（使用 PostgreSQL）与固定的 `JWT_SECRET`，避免 SQLite 全量同步写盘成为瓶颈。生产环境也可按需设置 `CORS_ORIGIN` 与 `STATS_TZ_OFFSET_MINUTES`。

## License

[MIT](LICENSE)
