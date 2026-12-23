# CET-6 突击站

CET-6 单词速记突击工具 —— 打字翻译，高效备考六级。

## 主要功能

- **账号与鉴权**：支持用户注册、登录，基于 `bcryptjs` 密码哈希与 `jsonwebtoken`（JWT）进行身份验证。
- **五种练习模式**：
  - 英译中：根据英文单词回忆中文释义
  - 中译英：根据中文提示拼写英文单词
  - 句子翻译：中英文双向翻译练习
  - 段落翻译：整段英译练习，支持查看本段词汇
  - 错词重练：集中重做答错题目
- **练习体验**：
  - 支持每轮 10 / 20 / 60 词设置，并可中断后继续当前轮次
  - 提供答题提示、跳过稍后再练与翻译自评复核
  - 支持快捷键操作（`Enter` 提交，`Alt + H` 提示）
- **学习统计**：追踪已学习、已掌握、总词汇、今日复习、待复习、正确率、易错词数、最高连续记录及错词记录。

## 技术栈

- **后端**：Node.js、Express
- **数据库**：默认使用 `sql.js`（SQLite）；配置 `DATABASE_URL` 环境变量后自动切换为 PostgreSQL（`pg`）
- **前端**：原生 HTML / CSS / JavaScript（位于 `public/`）
- **测试**：Node.js 内置测试运行器（`node --test`）

## 目录结构

```text
.
├── server.js          # Express 服务入口与 API 路由
├── db.js              # SQLite (sql.js) 数据库适配
├── db-pg.js           # PostgreSQL (pg) 数据库适配
├── grading.js         # 单词作答判分逻辑
├── translation.js     # 翻译题判分逻辑
├── seed-*.js          # 词库与练习数据导入脚本
├── public/            # 前端页面、样式与脚本
└── test/              # 单元测试（grading / learning）
```

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 初始化词库（如需要）

```bash
npm run seed
```

### 3. 启动服务

```bash
npm start
```

服务默认监听 `3000` 端口（可通过 `PORT` 环境变量修改）。如需使用 PostgreSQL，请在启动前设置 `DATABASE_URL` 环境变量。

### 4. 运行测试

```bash
npm test
```
