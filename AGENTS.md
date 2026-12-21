@README.md

## 项目介绍
补丁文件放在 patches/ 里，但实际开发建议在 upstream/ 中创建独立的本地开发分支，然后直接修改源码，再通过 Git 生成补丁。

## GitHub Actions
仅以下场景需重新构建：
- 官方发布正式 release
- 修改补丁或者相关配置
- 手动强制构建并重新发布

具体可见：`version.json`：
`patchHash`：所有补丁文件的综合 SHA256
`buildHash`：影响构建结果的脚本和配置的综合 SHA256

## 构建流程
    拉取对应 Tag 源码
            │
        应用 patches
            │
        测试及编译
        /       \
    成功        失败
    │           │
更新版本记录     通知人工处理
    │           │
发布定制版本     保留原有版本