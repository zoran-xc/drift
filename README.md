# 浮木 · Drift

一个开源的网页联机海上生存建造游戏。登上木筏、拾取漂流物、扩建甲板，也可以用房间码邀请朋友加入。当前处于早期开发阶段，优先打磨生存与建造、角色操控和海上环境。

[![CI](https://github.com/zoran-xc/drift/actions/workflows/ci.yml/badge.svg)](https://github.com/zoran-xc/drift/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

## 本地启动

需要 **Node.js 22（推荐，最低 20）** 和 **pnpm 9.15.0**。客户端使用 WebGL 2。

```bash
git clone https://github.com/zoran-xc/drift.git
cd drift
pnpm install --frozen-lockfile
pnpm --filter @drift/shared build
pnpm dev
```

打开 [localhost:5173](http://localhost:5173/)。本机开发模式可使用「本地海员」直接试玩，不需要启动 PostgreSQL。在「游戏设置 → 开发者调试」里，可在同一游戏场景调海况、天气与落水效果，也能切换到角色动作和体态调试。

## 项目结构

| 目录 | 用途 |
| --- | --- |
| `apps/client` | Three.js 渲染、React 界面、IndexedDB 世界存档 |
| `apps/server` | Fastify 认证与 Colyseus 房间；正式账号使用邮箱和密码注册、登录，账号存于 PostgreSQL（不发验证邮件） |
| `packages/shared` | 物品、建造、坐标、碰撞及联机协议的共享契约 |
| `deploy` | 容器与部署脚本；工作流不会自动部署 |

房主的世界数据保存在浏览器，服务器在联机期间运行权威房间模拟。单人打开暂停菜单会冻结世界时钟；有人加入后世界自动继续，联机时暂停菜单只影响本机操作。准备自托管时参考 [环境变量示例](.env.example)，为生产实例配置独立的数据库密码、JWT 密钥及 CORS 来源。不要复制开发用凭据到生产环境。

## 参与开发

先看 [贡献指南](CONTRIBUTING.md) 和 [工程约定](AGENTS.md)。欢迎通过 [Issues](https://github.com/zoran-xc/drift/issues) 提交可复现问题或讨论功能；安全问题请按 [安全策略](SECURITY.md) 私下报告。

```bash
pnpm build
pnpm typecheck
node --test packages/shared/test/*.test.mjs apps/server/test/local-dev-auth.test.mjs
pnpm --filter @drift/server exec tsx --test test/flotsam-system.test.ts
```

更多背景：[架构设计](docs/architecture-v1.md) · [V1 设计稿](docs/design-v1.md)。

## 许可证

Drift 原创代码按 [MIT License](LICENSE) 发布。外部源码和美术参考的出处以及适用条款见 [第三方声明](THIRD_PARTY_NOTICES.md)。

### 生产更新

部署机需提供 Docker Compose v2（支持 `up --wait`）、`flock` 和 Bash。
部署先保留旧页面和哈希资源，再构建候选镜像；通过健康检查后，仅替换网页
入口和不可缓存的 `/build-version.json`。旧页面仍可继续请求其资源；
避免使用固定路径覆盖已发布的静态文件。当前不会自动清理旧资源，可在确认
不再有旧客户端使用该版本后维护磁盘。

需要重启服务时，服务端等待房主浏览器确认存档后退出，超时也会退出。
未收到确认不代表进度已落盘。服务端重启后内存房间不保留；
房主从最近一次已保存的进度重开，其他玩家重新加入。
