# Custom Clash Verge Rev

本仓库维护 [Clash Verge Rev](https://github.com/clash-verge-rev/clash-verge-rev) 的定制补丁和版本记录。自动化脚本使用 Node.js 22 或更高版本和 Git，无需安装 npm 依赖。下面的命令在仓库根目录执行。

## 定制版更新

应用 [0001-disable-official-app-updates.patch](patches/0001-disable-official-app-updates.patch) 的版本关闭了应用自身的官方更新。即使旧配置中 `auto_check_update` 为 `true`，应用也不会在启动时或后台检查、下载官方安装包，已有缓存也无法通过应用内命令安装。补丁不会清除旧配置或缓存。

- 在首页「系统信息」或设置中点击「检查更新」，应用会读取[定制版最新正式发布的版本记录](https://github.com/Ghpt6/custom-clash-verge-rev/releases/latest/download/version.json)，按上游版本号和定制修订号依次比较。没有新版时提示「当前已是最新版本」，有新版时弹窗显示当前版本和新版本。检查失败会单独提示。
- 只有在新版提示中点击「前往发布页」才会打开浏览器。请核对 Release 标签和安装包的 SHA-256，手动安装新版。也可以直接访问[定制版最新发布页](https://github.com/Ghpt6/custom-clash-verge-rev/releases/latest)。
- 订阅、规则和 Mihomo 内核更新保持原有行为。GitHub Actions 仍会跟踪上游正式版并自动构建。
- 首个无补丁版本 `v2.6.0-custom-1` 仍使用官方更新源。使用该版本时请先关闭自动检查更新，再手动安装带有本补丁的定制版本。手动运行官方安装包或使用第三方包管理器更新仍可能覆盖定制版。

## 连接记录

应用 [0002-connection-history.patch](patches/0002-connection-history.patch) 后，「连接」页在「活跃」左侧增加「全部」。表格和列表都会标出每条连接的状态，支持按协议和关键词筛选。要清空历史，请切换到「已关闭」并点击「清除」。右上角的「关闭全部」会断开活跃连接。

在「设置 → Verge 基础设置 → 杂项设置」中可调整「已关闭连接保留上限」，也可以直接搜索「连接历史」。默认保留 500 条，可输入 1 到 100000 的整数。保存较小的上限会立即移除超出的旧记录，之后调高上限无法恢复这些记录。上限只作用于已关闭连接。

应用会记住上限，连接记录只保存在内存中。仅当「连接」页可见时才接收连接快照，切换页面或隐藏窗口期间开始并结束的连接、两次快照之间的短连接都可能漏记。退出应用或进入轻量模式后，已关闭记录会丢失。

### 按筛选结果统计流量

应用 [0003-connection-traffic-stats.patch](patches/0003-connection-traffic-stats.patch) 后，表格和列表的筛选栏下方都会显示 DIRECT 和非 DIRECT 各自的合计、上传（↑）和下载（↓）流量。链路最后一项恰为 `DIRECT` 的连接计入 DIRECT，包括「国内流量 / DIRECT」。其余连接都计入非 DIRECT。

统计覆盖当前状态、协议和关键词筛选匹配的所有记录，包括滚动区域外的连接。数据随连接快照更新，清除或淘汰的记录会立即从统计中扣除，没有匹配记录时显示 `0 B`。页头的全局上传量和下载量保持原有统计方式。

## 快速检查

```sh
node scripts/compute-hash.mjs
node scripts/check-build.mjs --local
node --test tests/*.test.mjs
```

脚本成功时向标准输出写入 JSON，失败时向标准错误输出原因并以非零状态退出。测试在临时仓库中运行，使用模拟的 GitHub API 和 GitHub CLI，不会发布真实版本。

## GitHub Actions 自动发布

[Windows x64 release](.github/workflows/build.yml) 只在仓库默认分支执行发布流程。同一分支的运行串行执行。每次先读取最新版本记录，无需构建时跳过 Windows 任务和发布任务。

| 触发方式 | 行为 |
| --- | --- |
| 定时 | 每 6 小时检查上游正式 Release，北京时间 02:17、08:17、14:17、20:17 |
| 推送 | 仅检查补丁和下方列出的构建输入。单独修改 README、测试或 `version.json` 不触发 |
| 手动 | 在 Actions → Windows x64 release → Run workflow 选择默认分支。默认勾选 `force` 请求新修订版，取消勾选时按正常规则检查 |

### 启用和首次构建

将本仓库推送到 GitHub 的默认分支并启用 Actions。工作流使用内置 `GITHUB_TOKEN`。仓库规则需要允许发布任务创建 Release、标签并直接推送 `version.json` 到默认分支。启用 Issues 后，失败通知任务可创建或评论同名 Issue。无需配置上游签名私钥。

首次推送包含工作流和构建脚本时即可触发。若上游仍为 `v2.6.0`，首次成功发布的标签为 `v2.6.0-custom-1`。上游仓库由工作流按计划中的提交独立检出，勿将本地 `upstream/` 提交到本仓库。

### 构建和产物

1. 在 Linux 上查询上游、计算哈希并测试自动化脚本。将构建计划传给后续任务。
2. 在只读权限的 Windows 运行器上校验提交并应用补丁。沿用上游的 Node.js、pnpm 和 Rust 版本，缓存 pnpm 和 Cargo 依赖，准备内核与服务文件，运行前端测试、Rust 测试和 Tauri 构建。
3. 在独立发布任务中复核原始计划。将 Windows x64 安装包、同名 `.sha256` 校验文件和 `version.json` 发布到 GitHub Releases。标签指向本次构建使用的定制仓库提交。发布成功后单独提交版本记录。Actions 中的安装包保留 7 天。

工作流通过 `VITE_CUSTOM_RELEASE_TAG` 将本次构建计划的 `next.releaseTag` 写入前端。手动构建或调试时，请在启动 Vite 前将这个环境变量设为对应的完整标签，例如 `v2.6.0-custom-3`。缺少定制修订号时，应用只显示上游版本并提示检查失败。

**当前安装包未签名。** [Tauri 构建配置](config/tauri.windows.json) 关闭了更新签名产物生成。应用内官方更新由上面的定制补丁单独禁用。

### 失败处理

检查 Actions 运行摘要和名为「Windows x64 自动发布失败」的 Issue。若 Issues 不可用，运行摘要中仍有失败阶段和日志链接。

- 补丁冲突、测试、编译或上传失败时保留原版本记录。修复后重新运行。若上传中断，检查 Releases 是否留有未完成的草稿。
- 构建期间默认分支有新提交时停止发布，使用最新提交重新运行。
- 若 Release 已发布但推送版本记录失败，先解决分支写入限制，再重跑失败任务。已有正式 Release 的附件齐全且版本记录一致时，工作流只补写记录。遇到同名标签冲突时停止，保留已有发布。

## 决定是否构建

```sh
node scripts/check-update.mjs
node scripts/check-build.mjs --save
```

第一条命令单独查询上游最新正式 Release 和标签对应的提交。第二条命令会自行查询，输出是否需要构建的 `shouldBuild`、触发原因 `reasons`、当前记录 `previous` 和目标记录 `next`。

- `--local` 使用 `version.json` 中的版本和提交，跳过联网查询。
- `--force` 即使输入没有变化也请求构建。
- `--save` 将计划保存到 `artifacts/build-plan.json`，供应用补丁和更新版本时复核。每次带此参数运行都会先清除旧计划。

联网查询可通过环境变量 `GITHUB_TOKEN` 或 `GH_TOKEN` 认证。遇到请求失败、非正式标签、版本回退或同一标签的提交变化时，脚本会报错退出。

| 情况 | 版本处理 |
| --- | --- |
| 两个哈希均为 `replace`，首次构建当前版本 | 沿用预留的 `revision`，例如 `v2.6.0-custom-1` |
| 上游正式版本升级 | `revision` 重置为 1 |
| 同一版本的补丁、构建输入变化或手动强制构建 | `revision` 加 1，多种原因同时出现只加一次 |
| 无变化 | `shouldBuild` 为 `false`，跳过后续步骤 |

`patchHash` 覆盖 `patches/` 下所有 `.patch` 文件。`buildHash` 覆盖 `scripts/`、`config/`、`.github/actions/`、`.github/workflows/build.yml` 或 `build.yaml`，以及根目录的 `.gitattributes`、`package.json` 和 `pnpm-lock.yaml`。两者均按相对路径排序，使用路径和文件内容的 SHA-256 计算综合 SHA-256。`version.json` 不参与计算。

## 生成补丁

将上游单独克隆至 `upstream/`，在对应标签上创建本地开发分支。以下以 `v2.6.0` 为例，已有上游工作区时跳过克隆。

```sh
git clone https://github.com/clash-verge-rev/clash-verge-rev.git upstream
git -C upstream switch -c codex/custom-v2.6.0 v2.6.0
# 修改源码，新文件需先在 upstream/ 中执行 git add
node scripts/generate-patch.mjs --name 0001-disable-official-app-updates.patch
```

默认导出相对 `version.json` 中 `upstreamCommit` 的全部差异，包括已提交、已暂存和未暂存的受跟踪文件。上述命令演示首次生成补丁，重新导出同名补丁需要显式传入 `--overwrite`。开发后续补丁时，先在本地开发分支应用并提交已有补丁，再用 `--base HEAD --name 0002-custom.patch` 仅导出下一组未提交的改动。

## 应用补丁和记录成功构建

当保存的计划要求构建时，在干净的 `upstream/` 工作区检出 `next.upstreamCommit`。先保存开发分支上的改动。脚本不会自动切换分支或清理工作区。

```sh
node scripts/apply-patches.mjs --plan --check
node scripts/apply-patches.mjs --plan
```

省略 `--plan` 时按 `version.json` 核对当前提交。补丁按相对路径的字典序在临时索引中依次应用，全部通过后才将合并后的改动写入工作区并暂存。`--check` 只检查。空补丁集可以直接通过。

在上游工作区完成测试和编译后，仅在两者都成功时执行以下命令。

```sh
node scripts/update-version.mjs --success
```

`--success` 由调用方确认构建结果。脚本会重新核对版本记录和两项哈希，拒绝过期或无需构建的计划，并在校验通过后原子替换 `version.json`。测试或编译失败时跳过此命令，保留原记录。

## 许可证

本仓库的原创自动化脚本和文档采用 [MITNC-1.0](./LICENSE) 许可证。Clash Verge Rev 源码及应用沿用[上游 GPL-3.0 许可证](https://github.com/clash-verge-rev/clash-verge-rev/blob/main/LICENSE)，其他组件沿用各自的许可证。
