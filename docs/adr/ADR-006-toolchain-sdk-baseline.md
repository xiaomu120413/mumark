# ADR-006：工具链与 SDK 版本基线

- 状态：接受。2026-11-27 将目标 SDK 和工程模型升级到 26.0.0。
- 背景：2026-10-21 确定 HarmonyOS 6.1.1（API 24）为最低版本，以使用原生右键菜单。
- 决策：
  1. `targetSdkVersion` 与 `modelVersion` 设为 `26.0.0`，`compatibleSdkVersion` 为 `6.1.1(24)`，`runtimeOS` 为 HarmonyOS。构建使用 DevEco Studio 自带的 SDK，发布构建使用配套的 26.0.0 Release 工具链。API 26 拖动能力继续按设备版本门控。
  2. 工程 wrapper 采用**转发模式**：不复制 DevEco 官方 `hvigorw.js` 到工程内（该脚本以自身位置推导 hvigor 主包路径，`resolve(__dirname, "..")`，复制后链接会指向错误位置——实测故障），而是由 `hvigorw`/`hvigorw.bat` 定位 `DEVECO_STUDIO_PATH` 并转发到官方 `tools/hvigor/bin/hvigorw.js`。
  3. 根 `build/` 目录由 hvigor 作为项目输出目录管理（启动时可能清理）；自定义日志放 `build-logs/`。
- 后果：换机或切换构建环境时，设置 `DEVECO_STUDIO_PATH` 指向对应的 DevEco Studio 安装目录。
- 关联：A-01、A-07；TASK-M0-01。
