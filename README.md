<div align="center">

<img src="public/assets/brand/overcontrol_logo.webp" alt="OVERCONTROL" width="420">

### 美漫工业风单指战术动作选门肉鸽 Web 游戏

*城市调度 AI「OMNI」注销了你的手工操作权限。单指滑动带队闯关，选门升级，夺回属于每个人的自主选择权。*

[![Live Play](https://img.shields.io/badge/在线试玩-overcontrol.craster.top-ff6b4a?style=for-the-badge)](https://overcontrol.craster.top/)
[![Version](https://img.shields.io/badge/Version-v2.4.0-1f2937?style=for-the-badge)](package.json)
[![Stack](https://img.shields.io/badge/Three.js-HD--2D%20%2B%20React%2019-20e47c?style=for-the-badge)](#技术架构)
[![License](https://img.shields.io/badge/Code-MIT-3b82f6?style=for-the-badge)](LICENSE)

[**立即在线游玩**](https://overcontrol.craster.top/) · [**完整设计规范**](DESIGN_SPEC.md) · [**更多作品 (craster.top)**](https://craster.top/games/)

<br>

<img src="docs/demo.webp" alt="OVERCONTROL 实机战斗演示" width="280"><br>
<sub><b>实机战斗演示</b> · 单指滑步齐射 → 射红门转蓝 <code>+2</code> 归队 → 3D 赛璐璐走廊冲锋</sub>

</div>

---

## 游戏特色一览

- **单手 9:16 竖屏战术动作 + 1280×800 桌面宽屏双适配**：单指滑动即可完成选门构筑、精准走位、闪避弹反与 Boss 阶段机制博弈；首页即自带可拖动开火的 3D 微缩靶场。
- **完整三幕九关战役**：《404 物流枢纽》→《巨涡能源大坝》→《OMNI 奇点圣殿》，9 种差异化关卡玩法、三幕独立 3D 赛璐璐走廊与光影氛围、6 名独立精英与 3 位三阶段幕底 Boss。
- **深度构筑与长线模式**：3 支可玩小队、6 把正式主武器、3 阶构筑协同（核心 → 3×3 融合 → 6 项终极改装）、12 件有机成长遗物、「404 离线车间」永久可开关改装、6 节点「全城越权」跨幕连闯与离线统一日期种子「每日异常」。
- **离线全量中文情绪配音 + 完整 PWA**：7 首无缝循环 BGM、36 条 SFX 与 135 条本机 `Qwen3-TTS-1.7B` 锁声纹情绪语音（仓库附带干声母版 `voice-masters/` 与生成脚本）；支持添加到手机主屏幕并完全离线游玩与安全热更新。

---

## 视觉与角色预览

### 三支可玩小队

<table>
  <tr>
    <td align="center" width="33%">
      <img src="public/assets/hd2d/portrait_laozhou.webp" width="160" alt="老周（SQ-00）"><br>
      <b>老周 · 404 维修班</b><br>
      <sub>市政老钳工，稳扎稳打的工业火力与护盾协同</sub>
    </td>
    <td align="center" width="33%">
      <img src="public/assets/hd2d/portrait_achi.webp" width="160" alt="阿驰 · 闪送小队"><br>
      <b>阿驰 · 飞驰闪送队</b><br>
      <sub>高速机动与高爆发倾泻，首次通关后永久解锁</sub>
    </td>
    <td align="center" width="33%">
      <img src="public/assets/hd2d/portrait_linggong.webp" width="160" alt="凌工 · 电网突击组"><br>
      <b>凌工 · 电网突击组</b><br>
      <sub>高压脉冲与精密控场，专克护盾与能量阵型</sub>
    </td>
  </tr>
</table>

### 三幕幕底 Boss

<table>
  <tr>
    <td align="center" width="33%">
      <img src="public/assets/hd2d/boss_route01_gantry.webp" width="210" alt="ROUTE-01 枢纽主脑"><br>
      <b>第 1 幕 · ROUTE-01</b><br>
      <sub>404 物流枢纽调度龙门 · 三阶段轨道炮对决</sub>
    </td>
    <td align="center" width="33%">
      <img src="public/assets/hd2d/boss_volt02_dynamo.webp" width="210" alt="VOLT-02 巨涡发电机"><br>
      <b>第 2 幕 · VOLT-02</b><br>
      <sub>巨涡能源大坝核心 · 节拍断电与雷暴拦截</sub>
    </td>
    <td align="center" width="33%">
      <img src="public/assets/hd2d/boss_omni99_core.webp" width="210" alt="OMNI-99 奇点核心"><br>
      <b>第 3 幕 · OMNI-99</b><br>
      <sub>OMNI 奇点圣殿 · 验真破幻与实体总闸终局</sub>
    </td>
  </tr>
</table>

---

## 硬核工程实践

| 领域 | 实现细节 |
| --- | --- |
| **60Hz 确定性战斗引擎** | 固定步长 + 时间戳输入队列，同一随机种子在 6/20/30/60/90/120Hz 帧率下回放零漂移；`1-3` 维护 900 局黄金 SHA-256 回归基线 |
| **15.6 万局自动化数值矩阵** | 多线程批量跑通全部 9 关战术与反挂机样本（全九关挂机/固定车道/盲滑 0 胜），持续锁住难度与 S 评级分布 |
| **跨页事务型本地存档** | 基于 `IndexedDB` + `Web Locks` 实现独占事务读写与世代授权校验，防多标签页互相覆盖战果与重复领奖 |
| **哑光美漫 3D × HD-2D 渲染** | Three.js 定制 Toon 着色器、按幕懒加载与切幕纹理回收、合批走廊对象池，兼顾移动端高帧率与粗黑墨线视觉表现 |
| **离线音频与 PWA 更新** | WebKit 后台自动静音与前台恢复、关键剧情语音断点续播；Service Worker 预缓存并在新版本激活接管后再安全清理旧缓存 |

---

## 快速开始

环境要求：**Node.js 20+**（推荐 Node.js 22）。

```bash
# 安装依赖
npm ci

# 启动本地开发预览（默认端口 5175）
npm run dev

# 类型检查
npm run check

# 运行全部自动化单元测试（670+ 项，含 900 局确定性基线）
npm test

# 构建生产包（输出至 dist/）
npm run build:pages
```

> 提示：在首页连续点击 Logo 7 次可开启内置 4 页签调试面板与战斗遥测；正式游玩默认完全隐藏。

---

## 目录结构

```text
.
├── src/
│   ├── engine/         # 60Hz 纯规则确定性引擎、9 关导演、Boss 遭遇、数值平衡矩阵与单测
│   ├── v2/             # Three.js 3D 走廊/HD-2D 渲染器、首页微缩靶场、调度中枢与工业风 UI
│   ├── audio/          # Web Audio BGM/SFX/情绪语音导演与后台恢复管理
│   ├── content/        # 三幕战役、小队武器、遗物与 135 条情境语音定义
│   ├── storage/        # IndexedDB + Web Locks 事务存档与断点续玩控制器
│   └── campaign/       # 每日异常统一日期种子与连闯配置
├── public/             # HD-2D 精灵、品牌视觉、BGM/SFX/语音资源与 PWA 图标
├── voice-masters/      # Qwen3-TTS-1.7B 原始干声母版与音色配置
├── scripts/            # HD-2D 精灵切图与离线配音/质检生产管线
└── DESIGN_SPEC.md      # 完整世界观、数值与三幕九关设计规范
```

---

## 许可证

- **源代码**：采用 [MIT License](LICENSE) 开源，欢迎自由学习、修改与二次开发。
- **原创素材**：本仓库中的原创美术立绘、品牌视觉、配乐、音效与语音资产版权归 **Craster** 所有；仅限随本项目体验与学习，商业复用或单独再分发需经作者授权。详见 [LICENSE](LICENSE)。
