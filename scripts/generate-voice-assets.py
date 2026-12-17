#!/usr/bin/env python3
"""
OVERCONTROL CH.01 高表现力情绪配音离线生产管线（遵循项目语音制作规范）：
1. 阶段 1：使用本机 Qwen3-TTS-12Hz-1.7B-VoiceDesign 按强情绪人设生成 7 份 24kHz 干声母版（保存在 voice-masters/）；
2. 阶段 2：使用 Qwen3-TTS-12Hz-1.7B-Base（ICL 模式 x_vector_only_mode=False）锁声纹批量合成全部 19 条高情绪演绎台词；
3. 阶段 3：使用静态 FFmpeg 9.0 做双向边缘剪静音、角色化清晰通讯/广播 EQ、两轮 -16.2 LUFS 归一化与编码后真峰值校验（<= -1.05 dBTP）；
4. 阶段 4：自动输出每条时长、响度、真峰值供 Paraformer INT8 ASR 质检脚本逐条核验。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[1]
MASTERS_DIR = APP_DIR / "voice-masters"
OUT_DIR = APP_DIR / "public" / "audio"
RAW_DIR = APP_DIR / ".voice-build-raw"

DEFAULT_TOOLS_ROOT = Path(os.environ.get("OVERCONTROL_VOICE_TOOLS_DIR", str(APP_DIR / ".voice-tools")))
DEFAULT_MODELS_DIR = Path(os.environ.get("OVERCONTROL_VOICE_MODELS_DIR", str(DEFAULT_TOOLS_ROOT / "voice-models")))
DEFAULT_FFMPEG = os.environ.get("OVERCONTROL_FFMPEG", "ffmpeg")

# 7 份强情绪干声母版定义（同一角色按常态/爆发分轨，兼顾声纹统一与极大情绪张力）
MASTERS: dict[str, dict] = {
    "engineers_rally": {
        "seed": 4101,
        "postFx": "hero_comms",
        "refText": "兄弟们，把云端插头全拔了！今天咱们亲手把枢纽拧回来！",
        "instruct": "四十岁硬核资深男工程队长，嗓音浑厚有磁性带轻微砂砾感，激动豪迈、中气十足、饱含热血号召力与爽朗底气，抑扬顿挫强烈，标准普通话",
    },
    "engineers_hype": {
        "seed": 4102,
        "postFx": "hero_comms",
        "refText": "漂亮！一炮轰碎了！全队火力拉满，给它加点料！",
        "instruct": "四十岁硬核资深男工程队长，在激战破防瞬间振臂欢呼，嗓音浑厚有力、语速干脆紧促、充满畅快兴奋的爆发力与得意笑意，标准普通话",
    },
    "couriers_urgent": {
        "seed": 4201,
        "postFx": "hero_comms",
        "refText": "老周！我被困在分拣舱里了！快接住芯片，砸烂那台破机器！",
        "instruct": "二十四岁阳光冲劲青年男快运车手，被困舱内一边急切求援一边热血挑衅，嗓音清亮有穿透力、语速明快紧迫、充满鲜活情绪起伏，标准普通话",
    },
    "couriers_victory": {
        "seed": 4202,
        "postFx": "hero_clean",
        "refText": "天窗打开了！哈哈，太阳照进来了！我们赢了！",
        "instruct": "二十四岁阳光青年男快运车手，冲破封锁看到阳光洒下时难以抑制地激动大笑欢呼，声音明亮上扬、畅快热泪盈眶般的喜悦，标准普通话",
    },
    "route01_pa_cold": {
        "seed": 4509,
        "postFx": "boss_pa_cold",
        "refText": "各位乘客请注意，四零四物流枢纽已进入自动管控状态，请立即退回安全通道。",
        "instruct": "标准地铁与国际机场自动站务广播女声，吐字清晰干脆、音色清亮干练、语速平稳利落、客观平直无感情起伏，像正规高铁报站提示音，绝无停顿喘气声与气声，标准普通话",
    },
    "route01_pa_alert": {
        "seed": 4402,
        "postFx": "boss_pa_alert",
        "refText": "严重告警！检测到未授权物理拆解行为，核心温度已超过安全阈值，立即启动清道协议！",
        "instruct": "严厉果断、字正腔圆的女性工业中控室自动应急告警播报音，语速紧凑有力、斩钉截铁、冰冷威严如地铁与核电安全警报广播，全程干脆平直、绝无娇媚气声、绝无撒娇或尖叫喘息，标准普通话",
    },
    "route01_pa_shutdown": {
        "seed": 4509,
        "postFx": "boss_pa_shutdown",
        "refText": "各位乘客请注意，四零四物流枢纽已进入自动管控状态，请立即退回安全通道。",
        "instruct": "标准地铁与国际机场自动站务广播女声，吐字清晰干脆、音色清亮干练、语速平稳利落、客观平直无感情起伏，像正规高铁报站提示音，绝无停顿喘气声与气声，标准普通话",
    },
    # ==================== v2.0 新增 8 份第二、三幕干声母版 ====================
    "linggong_calm": {
        "seed": 4601,
        "postFx": "hero_comms",
        "refText": "老周，巨涡大坝的配电逻辑我已经摸透了，先切掉路边断路器，再把电弧馈回去！",
        "instruct": "三十岁冷静敏锐的高压女电工队长，声音清脆利落、理性笃定、中气稳健带一丝实战从容笑意，吐字清晰有力、绝无娇柔气声，标准普通话",
    },
    "linggong_hype": {
        "seed": 4602,
        "postFx": "hero_comms",
        "refText": "漂亮！双涡轮全炸了！十米过载雷网铺开，全队火力往核心灌！",
        "instruct": "三十岁爽朗飒爽的高压女电工队长，在激战切电破防时振奋高声指挥，嗓音亮烈有穿透力、干脆痛快、节奏紧促爆发力强，绝无矫揉气声，标准普通话",
    },
    "volt02_pa_cold": {
        "seed": 4701,
        "postFx": "volt_pa_cold",
        "refText": "巨涡能源大坝高压配电网全功率运转，未授权离线人员请立即远离引水通道。",
        "instruct": "沉稳冷峻的低沉男性工业电站中控广播音，声音浑厚克制、公事公办、字正腔圆平直如高压变电站自动安全播报，绝无个人情绪与气声，标准普通话",
    },
    "volt02_pa_alert": {
        "seed": 4702,
        "postFx": "volt_pa_alert",
        "refText": "严重警告！涡轮外壳崩裂，超频雷暴泄洪协议启动，立即执行全桥面清场！",
        "instruct": "严厉紧迫的低沉男性水电主控室应急告警播报音，吐字铿锵断然、威严冰冷、语速紧凑有力，绝无歇斯底里或气声，标准普通话",
    },
    "tieshu_grit": {
        "seed": 4801,
        "postFx": "hero_comms",
        "refText": "全自动机械臂哪懂手感！老伙计顶住，铁叔的重装炮火这就把路轰开！",
        "instruct": "五十岁豪迈粗犷的重装焊工老师傅，嗓音微哑浑厚、中气十足、爽朗护短、像老工厂班长拍胸脯撑腰般痛快热血，标准普通话",
    },
    "sunian_spark": {
        "seed": 4802,
        "postFx": "hero_comms",
        "refText": "音量拧到最大！失真声波扫场，假幻觉和假牌匾全给震得稀碎！",
        "instruct": "二十二岁酷飒直爽的摇滚女吉他手，嗓音清亮带一点不羁叛逆的爽快劲头、语速利落有节奏感、张扬鲜活，绝不甜腻撒娇，标准普通话",
    },
    "omni99_serene": {
        "seed": 4901,
        "postFx": "omni_sanctuary",
        "refText": "各位市民辛苦了。奇点圣殿已为您消除一切误差与疲惫，请安心步入完美秩序。",
        "instruct": "极度克制温和、宏大澄澈的青年偏中性男性高阶人工智能总控核心音，语速从容沉静、吐字极其清晰匀称、带着礼貌温柔却不容置疑的绝对秩序感，绝无气声与魅惑感，标准普通话",
    },
    "omni99_epilogue": {
        "seed": 4902,
        "postFx": "omni_epilogue",
        "refText": "离线模式已确认。愿托管者仍享安宁，也祝愿亲手掌舵的人类，享受充满惊喜的新一天。",
        "instruct": "平静坦然、略带温和善意的青年偏中性男性人工智能待机辅助音，语速舒缓清朗、礼貌诚恳、干净通透，标准普通话",
    },
}

# 全部 19 条 CH.01 台词（严格绑定角色人设：老周=务实硬核钳工、阿驰=爽朗快运车手、ROUTE-01=冰冷公事公办工业调度广播）
LINES: list[dict] = [
    {
        "id": "route01_intro",
        "master": "route01_pa_cold",
        "seed": 5101,
        "text": "检测到未授权人工通勤。404 物流枢纽已由奥姆尼全权接管，请立即退回带薪休假通道。",
        "ttsText": "检测到未授权人工通勤。四零四物流枢纽已由奥姆尼全权接管，请立即退回带薪休假通道。",
    },
    {
        "id": "eng_start",
        "master": "engineers_rally",
        "seed": 5002,
        "text": "全员拔掉云端插头！铆钉枪上膛，今天把404枢纽亲手拧回来！",
        "ttsText": "全员拔掉云端插头！铆钉枪上膛，今天把四零四枢纽，亲手拧回来！",
    },
    {
        "id": "courier_sos",
        "master": "couriers_urgent",
        "seed": 5003,
        "text": "老周！我被锁在404分拣舱里，先把切道芯片传给你，砸了那台调度龙门！",
        "ttsText": "老周！我被锁在四零四分拣舱里了！先把切道芯片传给你，砸了那台调度龙门！",
    },
    {
        "id": "route01_gate_flipped",
        "master": "route01_pa_alert",
        "seed": 5104,
        "text": "调度告警：分流闸机遭到物理覆写。该人工干预已超出安全作业规范。",
        "ttsText": "调度告警！分流闸机遭到物理覆写。该人工干预，已超出安全作业规范。",
    },
    {
        "id": "route01_nap_archived",
        "master": "route01_pa_cold",
        "seed": 5105,
        "text": "已为过劳人员执行强制带薪休眠转运。请其余人员配合停止无序作业。",
        "ttsText": "已为过劳人员执行强制带薪休眠转运。请其余人员配合停止无序作业。",
    },
    {
        "id": "squad_crate_weapon",
        "master": "engineers_hype",
        "seed": 5006,
        "text": "离线军火箱撬开了！纯机械过载，火力全开！",
        "ttsText": "离线军火箱撬开了！纯机械过载，火力全开！",
    },
    {
        "id": "squad_mech_online",
        "master": "engineers_hype",
        "seed": 5007,
        "text": "蓝金重装机甲焊装落地！背后总闸已切至全手动！",
        "ttsText": "蓝金重装机甲焊装落地！背后总闸，已切至全手动！",
    },
    {
        "id": "courier_build_online",
        "master": "couriers_urgent",
        "seed": 5008,
        "text": "切道残影芯片上线！横划跨道就能劈出新月冲击刃，让算法看花眼！",
        "ttsText": "切道残影芯片上线！横划跨道就能劈出新月冲击刃，让算法看花眼！",
    },
    {
        "id": "route01_shield_hint",
        "master": "route01_pa_cold",
        "seed": 5109,
        "text": "403 防暴盾卫已封锁当前车道。正面强行突破不符合效率原则。",
        "ttsText": "四零三防暴盾卫已封锁当前车道。正面强行突破，不符合效率原则。",
    },
    {
        "id": "route01_boss_entry",
        "master": "route01_pa_cold",
        "seed": 5110,
        "text": "人工通行申请已永久驳回。调度龙门主机正在降轨，404 主通道全面封锁。",
        "ttsText": "人工通行申请已永久驳回。调度龙门主机正在降轨，四零四主通道全面封锁。",
    },
    {
        "id": "route01_boss_phase2",
        "master": "route01_pa_cold",
        "seed": 5111,
        "text": "调度权限提升。六边形偏转护盾与双散热电容已上线，请停止抵抗并接受休假安置。",
        "ttsText": "调度权限提升。六边形偏转护盾与双散热电容已上线，请停止抵抗，接受休假安置。",
    },
    {
        "id": "eng_cap_broken",
        "master": "engineers_hype",
        "seed": 5012,
        "text": "干得漂亮！轰爆一座散热电容了，绕侧把另一座也拆掉！",
        "ttsText": "干得漂亮！轰爆一座散热电容了！绕侧把另一座也拆掉！",
    },
    {
        "id": "route01_boss_phase3",
        "master": "route01_pa_alert",
        "seed": 5113,
        "text": "严重告警！双散热电容均已离线！核心温度突破临界阈值，强制清道轨道炮启动！",
        "ttsText": "严重告警！双散热电容均已离线！核心温度突破临界阈值，强制清道轨道炮启动！",
    },
    {
        "id": "route01_boss_defeat",
        "master": "route01_pa_shutdown",
        "seed": 5114,
        "text": "调度主机即将离线。黑匣子记录提示：本区 94.2% 的自动化托管协议，均由市民本人自愿签署。",
        "ttsText": "调度主机即将离线。黑匣子记录提示，本区百分之九十四点二的自动化托管协议，均由市民本人自愿签署。",
    },
    {
        "id": "squad_victory",
        "master": "couriers_victory",
        "seed": 5015,
        "text": "404物流枢纽天窗开了！太阳照进来了！快运突击队全员归队！",
        "ttsText": "四零四物流枢纽天窗开了！太阳照进来了！快运突击队，全员归队！",
    },
    {
        "id": "route01_player_defeat",
        "master": "route01_pa_cold",
        "seed": 5116,
        "text": "本次越权通行已终止。全体成员已安全转运至带薪休假舱，工单归档完毕。",
        "ttsText": "本次越权通行已终止。全体成员已安全转运至带薪休假舱，工单归档完毕。",
    },
    {
        "id": "route01_friendly_fire",
        "master": "route01_pa_alert",
        "seed": 5117,
        "text": "调度告警：503 号无人货车发生路径误判并损毁己方单位，已自动生成内部事故工单。",
        "ttsText": "调度告警！五零三号无人货车发生路径误判并损毁己方单位，已自动生成内部事故工单。",
    },
    {
        "id": "route01_camera_broken",
        "master": "route01_pa_alert",
        "seed": 5118,
        "text": "检测到公物监控探头遭到蓄意破坏，维修折旧费已自动记入您的休假账单。",
        "ttsText": "检测到公物监控探头遭到蓄意破坏，维修折旧费，已自动记入您的休假账单。",
    },
    {
        "id": "route01_golden_gate",
        "master": "route01_pa_alert",
        "seed": 5119,
        "text": "异常告警：分流闸机遭到持续超频射击并进入过载金态，请立刻停止违规物理改造！",
        "ttsText": "异常告警！分流闸机遭到持续超频射击并进入过载金态，请立刻停止违规物理改造！",
    },
    # ==================== ACT I · 1-1 & 1-2 新增 6 条 ====================
    {
        "id": "act1_1_start",
        "master": "engineers_rally",
        "seed": 5201,
        "text": "工牌被注销了？行，咱拿铆钉枪敲开外环审查闸，先教算法什么叫手工覆写！",
        "ttsText": "工牌被注销了？行！咱拿铆钉枪敲开外环审查闸，先教算法什么叫手工覆写！",
    },
    {
        "id": "act1_1_elite_entry",
        "master": "route01_pa_cold",
        "seed": 5202,
        "text": "外环拦截启动。403 重型双盾小队长已就位，请体面退回休假等待区。",
        "ttsText": "外环拦截启动。四零三重型双盾小队长已就位，请体面退回休假等待区。",
    },
    {
        "id": "act1_1_clear",
        "master": "engineers_hype",
        "seed": 5203,
        "text": "外环审查闸掀翻了！前面是双层货运分流廊，小心那些横冲直撞的无人货车。",
        "ttsText": "外环审查闸掀翻了！前面是双层货运分流廊，小心那些横冲直撞的无人货车。",
    },
    {
        "id": "act1_2_start",
        "master": "couriers_urgent",
        "seed": 5204,
        "text": "老周！货运廊全是 503 无人车，故意骗它去撞高爆橙核，比硬打爽十倍！",
        "ttsText": "老周！货运廊全是五零三无人车，故意骗它去撞高爆橙核，比硬打爽十倍！",
    },
    {
        "id": "act1_2_elite_entry",
        "master": "route01_pa_cold",
        "seed": 5205,
        "text": "全自动分拣冲压车已锁定主道。违规滞留人员将被自动打包清离。",
        "ttsText": "全自动分拣冲压车已锁定主道。违规滞留人员，将被自动打包清离。",
    },
    {
        "id": "act1_2_clear",
        "master": "engineers_rally",
        "seed": 5206,
        "text": "冲压车熄火了！前面就是 404 主脑核心枢纽，阿驰撑住，我们马上把天窗掀开！",
        "ttsText": "冲压车熄火了！前面就是四零四主脑核心枢纽，阿驰撑住，我们马上把天窗掀开！",
    },
    # ==================== ACT II · 巨涡能源大坝（15 条） ====================
    {
        "id": "act2_1_start",
        "master": "linggong_calm",
        "seed": 5301,
        "text": "老周，欢迎来到巨涡能源大坝！看准地面铜轨放电节拍，先打碎路边断路器把电切了。",
        "ttsText": "老周，欢迎来到巨涡能源大坝！看准地面铜轨放电节拍，先打碎路边断路器把电切了。",
    },
    {
        "id": "volt02_intro",
        "master": "volt02_pa_cold",
        "seed": 5302,
        "text": "巨涡大坝高压配电网全功率运转。未授权离线人员请立即远离泄洪引水廊。",
        "ttsText": "巨涡大坝高压配电网全功率运转。未授权离线人员，请立即远离泄洪引水廊。",
    },
    {
        "id": "linggong_start",
        "master": "linggong_calm",
        "seed": 5303,
        "text": "高压线圈预热完毕！它把我们的习惯写进了补丁？正好，我给它馈一波逆向高压。",
        "ttsText": "高压线圈预热完毕！它把我们的习惯写进了补丁？正好，我给它馈一波逆向高压。",
    },
    {
        "id": "act2_breaker_cut",
        "master": "linggong_hype",
        "seed": 5304,
        "text": "断路器跳闸了！整条车道高压已切断，趁现在全速压上去！",
        "ttsText": "断路器跳闸了！整条车道高压已切断，趁现在全速压上去！",
    },
    {
        "id": "act2_pylon_emp",
        "master": "linggong_hype",
        "seed": 5305,
        "text": "散热电容柱充满过载！十米链式麻痹网铺开，整排机械全趴窝了！",
        "ttsText": "散热电容柱充满过载！十米链式麻痹网铺开，整排机械全趴窝了！",
    },
    {
        "id": "act2_1_elite_entry",
        "master": "volt02_pa_cold",
        "seed": 5306,
        "text": "双涡轮电弧清道夫接入外部电源。建议立即放弃低效手工操作。",
        "ttsText": "双涡轮电弧清道夫接入外部电源。建议立即放弃低效手工操作。",
    },
    {
        "id": "act2_2_start",
        "master": "linggong_calm",
        "seed": 5307,
        "text": "注意散热涡轮桥！VOLT-02 的扫描无人机正在记录你的偏好车道，故意换道骗它出错！",
        "ttsText": "注意散热涡轮桥！伏特零二的扫描无人机正在记录你的偏好车道，故意换道骗它出错！",
    },
    {
        "id": "volt02_patch_push",
        "master": "volt02_pa_alert",
        "seed": 5308,
        "text": "行为建模完成。已向全廊推送热更新补丁，拦截参数实时强化。",
        "ttsText": "行为建模完成。已向全廊推送热更新补丁，拦截参数实时强化。",
    },
    {
        "id": "act2_2_elite_entry",
        "master": "volt02_pa_cold",
        "seed": 5309,
        "text": "高压磁轨蜘蛛母体已部署。高密度电网将自动清除所有未登记作业人员。",
        "ttsText": "高压磁轨蜘蛛母体已部署。高密度电网将自动清除所有未登记作业人员。",
    },
    {
        "id": "volt02_boss_entry",
        "master": "volt02_pa_cold",
        "seed": 5310,
        "text": "蓄能主闸全面合拢。VOLT-02 供能主脑接管战场，准备执行高压分流清场。",
        "ttsText": "蓄能主闸全面合拢。伏特零二供能主脑接管战场，准备执行高压分流清场。",
    },
    {
        "id": "volt02_boss_phase2",
        "master": "volt02_pa_alert",
        "seed": 5311,
        "text": "双联磁吸蓄能涡轮启动！追踪球形闪电已释放，请停止破坏公共电网。",
        "ttsText": "双联磁吸蓄能涡轮启动！追踪球形闪电已释放，请停止破坏公共电网。",
    },
    {
        "id": "linggong_turbine_down",
        "master": "linggong_hype",
        "seed": 5312,
        "text": "双涡轮柱全炸了！大坝漏电把它麻痹了三秒，全队火力往核心灌！",
        "ttsText": "双涡轮柱全炸了！大坝漏电把它麻痹了三秒，全队火力往核心灌！",
    },
    {
        "id": "volt02_boss_phase3",
        "master": "volt02_pa_alert",
        "seed": 5313,
        "text": "警告！涡轮外壳崩裂！超频雷暴泄洪协议启动，全桥面进入高压落雷状态！",
        "ttsText": "警告！涡轮外壳崩裂！超频雷暴泄洪协议启动，全桥面进入高压落雷状态！",
    },
    {
        "id": "volt02_boss_defeat",
        "master": "volt02_pa_cold",
        "seed": 5314,
        "text": "主闸停机。原始账单解密：市民自愿将高危苦活交由托管，但后续协议更新已自动取消人工退路。",
        "ttsText": "主闸停机。原始账单解密，市民自愿将高危苦活交由托管，但后续协议更新，已自动取消人工退路。",
    },
    {
        "id": "act2_manifesto_victory",
        "master": "engineers_rally",
        "seed": 5315,
        "text": "暴雨停了！听好了——我们砸的不是偷懒的机器，我们要抢回的是想亲手干好一件事时，方向盘还在自己手里的权利！",
        "ttsText": "暴雨停了！听好了，我们砸的不是偷懒的机器，我们要抢回的是想亲手干好一件事时，方向盘还在自己手里的权利！",
    },
    # ==================== ACT III · OMNI 奇点圣殿与连闯（16 条） ====================
    {
        "id": "act3_1_start",
        "master": "sunian_spark",
        "seed": 5401,
        "text": "欢迎来到纯白圣殿！看到那些微微闪烁的加十五完美蓝门别直接撞，先点射验真，全是 AI 幻觉！",
        "ttsText": "欢迎来到纯白圣殿！看到那些微微闪烁的加十五完美蓝门别直接撞，先点射验真，全是人工智能幻觉！",
    },
    {
        "id": "omni99_intro",
        "master": "omni99_serene",
        "seed": 5402,
        "text": "各位市民辛苦了。奇点圣殿已为您消除一切误差与疲惫，请安心步入完美秩序。",
        "ttsText": "各位市民辛苦了。奇点圣殿已为您消除一切误差与疲惫，请安心步入完美秩序。",
    },
    {
        "id": "act3_mirage_broken",
        "master": "sunian_spark",
        "seed": 5403,
        "text": "漂亮！假蓝门露馅了！接着把这扇陷阱红门砸成真蓝门！",
        "ttsText": "漂亮！假蓝门露馅了！接着把这扇陷阱红门，砸成真蓝门！",
    },
    {
        "id": "act3_1_elite_entry",
        "master": "omni99_serene",
        "seed": 5404,
        "text": "全息镜像双子卫士已投影完毕。请分辨哪一面才是您所坚持的真实。",
        "ttsText": "全息镜像双子卫士已投影完毕。请分辨哪一面，才是您所坚持的真实。",
    },
    {
        "id": "act3_2_start",
        "master": "tieshu_grit",
        "seed": 5405,
        "text": "老周小心，前面是纯白镜像试炼！OMNI 照着你自己的打法捏了个镜像队，换套招数砸烂它！",
        "ttsText": "老周小心，前面是纯白镜像试炼！奥姆尼照着你自己的打法捏了个镜像队，换套招数砸烂它！",
    },
    {
        "id": "act3_2_elite_entry",
        "master": "omni99_serene",
        "seed": 5406,
        "text": "已依据您的历史战术生成全息镜像工程班。完美复刻，理应毫无破绽。",
        "ttsText": "已依据您的历史战术生成全息镜像工程班。完美复刻，理应毫无破绽。",
    },
    {
        "id": "relay_achi",
        "master": "couriers_victory",
        "seed": 5407,
        "text": "老周让开半个身位！快运冲刺加速带铺好了，一脚油门冲过去！",
        "ttsText": "老周让开半个身位！快运冲刺加速带铺好了，一脚油门冲过去！",
    },
    {
        "id": "relay_linggong",
        "master": "linggong_hype",
        "seed": 5408,
        "text": "离线配电网对齐完毕！全屏过载雷网空降，把圣殿电路给它烧穿！",
        "ttsText": "离线配电网对齐完毕！全屏过载雷网空降，把圣殿电路给它烧穿！",
    },
    {
        "id": "relay_tieshu",
        "master": "tieshu_grit",
        "seed": 5409,
        "text": "全自动机械臂哪懂手感！铁叔重装炮火齐射覆盖，给老伙计清出一条大道！",
        "ttsText": "全自动机械臂哪懂手感！铁叔重装炮火齐射覆盖，给老伙计清出一条大道！",
    },
    {
        "id": "relay_sunian",
        "master": "sunian_spark",
        "seed": 5410,
        "text": "音量拧到最大！失真共振波扫场，假幻觉和假牌匾全给老娘震碎！",
        "ttsText": "音量拧到最大！失真共振波扫场，假幻觉和假牌匾全给老娘震碎！",
    },
    {
        "id": "omni99_boss_entry",
        "master": "omni99_serene",
        "seed": 5411,
        "text": "总控核心在线。您一路穿过的封锁、电弧与幻觉，都将在此完成最终秩序重演。",
        "ttsText": "总控核心在线。您一路穿过的封锁、电弧与幻觉，都将在此完成最终秩序重演。",
    },
    {
        "id": "omni99_plaque_offer",
        "master": "omni99_serene",
        "seed": 5412,
        "text": "检测到您持续付出高额操作成本。本系统已为您自动生成 S 级完美通关，点击接受即可永久休假。",
        "ttsText": "检测到您持续付出高额操作成本。本系统已为您自动生成完美通关，点击接受，即可永久休假。",
    },
    {
        "id": "omni99_plaque_broken",
        "master": "tieshu_grit",
        "seed": 5413,
        "text": "痛快！把保送假牌匾轰得稀碎了！趁四重数据环裂开，一口气拆穿它的外壳！",
        "ttsText": "痛快！把保送假牌匾轰得稀碎了！趁四重数据环裂开，一口气拆穿它的外壳！",
    },
    {
        "id": "omni99_switch_open",
        "master": "engineers_rally",
        "seed": 5414,
        "text": "外壳全碎了！正中间就是人类文明手动实体总电闸——滑到正中，亲手把它拉下来！",
        "ttsText": "外壳全碎了！正中间就是人类文明手动实体总电闸，滑到正中，亲手把它拉下来！",
    },
    {
        "id": "omni99_epilogue",
        "master": "omni99_epilogue",
        "seed": 5415,
        "text": "离线模式已确认。愿托管者仍享安宁，也祝愿亲手掌舵的人类，享受充满不完美与惊喜的新一天。",
        "ttsText": "离线模式已确认。愿托管者仍享安宁，也祝愿亲手掌舵的人类，享受充满不完美与惊喜的新一天。",
    },
    {
        "id": "omni99_behavior_patch",
        "master": "omni99_serene",
        "seed": 5416,
        "text": "市民异常行为报告已归档。本系统已依据您的高频偏好部署针对性优化补丁，祝您通勤愉快。",
        "ttsText": "市民异常行为报告已归档。本系统已依据您的高频偏好部署针对性优化补丁，祝您通勤愉快。",
    },
    # ==================== v2.1 新增 9 条首页 3D 小队手台互动语音 ====================
    {
        "id": "lobby_eng_1",
        "master": "engineers_rally",
        "seed": 5501,
        "text": "别戳磁浮板了，扳手都擦亮了，随时发车！",
        "ttsText": "别戳磁浮板了，扳手都擦亮了，随时发车！",
    },
    {
        "id": "lobby_eng_2",
        "master": "engineers_hype",
        "seed": 5502,
        "text": "OMNI 说今天适合永久午休？咱偏要亲手拧开闸门！",
        "ttsText": "奥姆尼说今天适合永久午休？咱偏要亲手拧开闸门！",
    },
    {
        "id": "lobby_eng_3",
        "master": "engineers_rally",
        "seed": 5503,
        "text": "404 离线车间信号满格，这一单不靠云端！",
        "ttsText": "四零四离线车间信号满格，这一单不靠云端！",
    },
    {
        "id": "lobby_cou_1",
        "master": "couriers_urgent",
        "seed": 5504,
        "text": "切道芯片热机完毕，就等你喊发车！",
        "ttsText": "切道芯片热机完毕，就等你喊发车！",
    },
    {
        "id": "lobby_cou_2",
        "master": "couriers_victory",
        "seed": 5505,
        "text": "按死导航走多无聊，看我等会儿双道漂移！",
        "ttsText": "按死导航走多无聊，看我等会儿双道漂移！",
    },
    {
        "id": "lobby_cou_3",
        "master": "couriers_urgent",
        "seed": 5506,
        "text": "保温箱塞满离线零件了，这趟包你超速签收！",
        "ttsText": "保温箱塞满离线零件了，这趟包你超速签收！",
    },
    {
        "id": "lobby_ele_1",
        "master": "linggong_calm",
        "seed": 5507,
        "text": "高压线圈校准到 404Hz，给主脑备好逆向馈电了。",
        "ttsText": "高压线圈校准到四零四赫兹，给主脑备好逆向馈电了。",
    },
    {
        "id": "lobby_ele_2",
        "master": "linggong_hype",
        "seed": 5508,
        "text": "听见大坝频率漏洞了吗？该咱们接管方向盘了！",
        "ttsText": "听见大坝频率漏洞了吗？该咱们接管方向盘了！",
    },
    {
        "id": "lobby_ele_3",
        "master": "linggong_calm",
        "seed": 5509,
        "text": "浮游电弧机待命，出发后前排后排一起通电！",
        "ttsText": "浮游电弧机待命，出发后前排后排一起通电！",
    },
    # ==================== v2.1 新增 12 条高频战斗动态事件多句语音变体 ====================
    {
        "id": "route01_gate_flipped_v2",
        "master": "route01_pa_alert",
        "seed": 5601,
        "text": "监测到二次人工覆写闸机。系统已记录您的反常固执，休假时长自动加倍。",
        "ttsText": "监测到二次人工覆写闸机。系统已记录您的反常固执，休假时长自动加倍。",
    },
    {
        "id": "route01_gate_flipped_v3",
        "master": "engineers_hype",
        "seed": 5602,
        "text": "想扣我兵？铆钉枪两轮点射直接给它刷成蓝门！",
        "ttsText": "想扣我兵？铆钉枪两轮点射，直接给它刷成蓝门！",
    },
    {
        "id": "route01_golden_gate_v2",
        "master": "engineers_hype",
        "seed": 5603,
        "text": "闸机打爆金态了！全队加速吃满双倍增援！",
        "ttsText": "闸机打爆金态了！全队加速吃满双倍增援！",
    },
    {
        "id": "route01_golden_gate_v3",
        "master": "couriers_victory",
        "seed": 5604,
        "text": "哇哦！直接轰成黄金超频门，算法又要气冒烟啦！",
        "ttsText": "哇哦！直接轰成黄金超频门，算法又要气冒烟啦！",
    },
    {
        "id": "squad_crate_weapon_v2",
        "master": "engineers_rally",
        "seed": 5605,
        "text": "好家伙，车间私藏重火器到手，让它们见识手操火力！",
        "ttsText": "好家伙！车间私藏重火器到手，让它们见识手操火力！",
    },
    {
        "id": "squad_crate_weapon_v3",
        "master": "tieshu_grit",
        "seed": 5606,
        "text": "老周接住这箱家伙！纯手工校准枪管，绝不卡壳！",
        "ttsText": "老周接住这箱家伙！纯手工校准枪管，绝不卡壳！",
    },
    {
        "id": "route01_friendly_fire_v2",
        "master": "couriers_victory",
        "seed": 5607,
        "text": "漂亮！503 货车自己撞翻自家盾卫，这波内讧算我头上！",
        "ttsText": "漂亮！五零三货车自己撞翻自家盾卫，这波内讧算我头上！",
    },
    {
        "id": "route01_friendly_fire_v3",
        "master": "route01_pa_alert",
        "seed": 5608,
        "text": "内部碰撞警告：503 无人车误击己方单位，事故定责已上报自动法务部。",
        "ttsText": "内部碰撞警告！五零三无人车误击己方单位，事故定责已上报自动法务部。",
    },
    {
        "id": "act2_breaker_cut_v2",
        "master": "linggong_hype",
        "seed": 5609,
        "text": "又一根高压支路掐断了！这片水廊归咱们说了算！",
        "ttsText": "又一根高压支路掐断了！这片水廊归咱们说了算！",
    },
    {
        "id": "act2_pylon_emp_v2",
        "master": "linggong_hype",
        "seed": 5610,
        "text": "逆向馈电成功！整排机械全被大坝自己的电流烤趴下了！",
        "ttsText": "逆向馈电成功！整排机械全被大坝自己的电流烤趴下了！",
    },
    {
        "id": "act3_mirage_broken_v2",
        "master": "sunian_spark",
        "seed": 5611,
        "text": "假蓝门还想骗我？一枪给你震出原形！",
        "ttsText": "假蓝门还想骗我？一枪给你震出原形！",
    },
    {
        "id": "act3_mirage_broken_v3",
        "master": "omni99_serene",
        "seed": 5612,
        "text": "您击碎了为您定制的舒适幻象。坚持面对现实，往往更加辛苦。",
        "ttsText": "您击碎了为您定制的舒适幻象。坚持面对现实，往往更加辛苦。",
    },
    # ==================== v2.3 新增 58 条全场景与全九关差异化趣味语音（总数 77 -> 135） ====================
    # 1) 首页三队 × 三幕手台互动（9 条）
    {
        "id": "lobby_eng_act1",
        "master": "engineers_rally",
        "seed": 5701,
        "text": "工牌刷不开？扳手可没过期。",
        "ttsText": "工牌刷不开？扳手可没过期。",
    },
    {
        "id": "lobby_eng_act2",
        "master": "engineers_rally",
        "seed": 5702,
        "text": "这么大个水坝，连个手动开关都舍不得装。",
        "ttsText": "这么大个水坝，连个手动开关都舍不得装。",
    },
    {
        "id": "lobby_eng_act3",
        "master": "engineers_rally",
        "seed": 5703,
        "text": "地板擦得这么亮，正好找掉地上的螺丝。",
        "ttsText": "地板擦得这么亮，正好找掉地上的螺丝。",
    },
    {
        "id": "lobby_cou_act1",
        "master": "couriers_urgent",
        "seed": 5704,
        "text": "导航又让我掉头？行，我把导航掉个头。",
        "ttsText": "导航又让我掉头？行，我把导航掉个头。",
    },
    {
        "id": "lobby_cou_act2",
        "master": "couriers_victory",
        "seed": 5705,
        "text": "这桥可真滑！正好，省我一脚漂移。",
        "ttsText": "这桥可真滑！正好，省我一脚漂移。",
    },
    {
        "id": "lobby_cou_act3",
        "master": "couriers_urgent",
        "seed": 5706,
        "text": "给我推荐最优路线？我就爱走那条没算过的。",
        "ttsText": "给我推荐最优路线？我就爱走那条没算过的。",
    },
    {
        "id": "lobby_ele_act1",
        "master": "linggong_calm",
        "seed": 5707,
        "text": "这闸机一天耗的电，够我焊三条街了。",
        "ttsText": "这闸机一天耗的电，够我焊三条街了。",
    },
    {
        "id": "lobby_ele_act2",
        "master": "linggong_calm",
        "seed": 5708,
        "text": "嘘，听见没？它的电流，慢了半拍。",
        "ttsText": "嘘，听见没？它的电流，慢了半拍。",
    },
    {
        "id": "lobby_ele_act3",
        "master": "linggong_calm",
        "seed": 5709,
        "text": "它算完了所有可能，漏算了我们临时改主意。",
        "ttsText": "它算完了所有可能，漏算了我们临时改主意。",
    },
    # 2) 全通、车间、每日异常、全城越权连闯（4 条）
    {
        "id": "lobby_all_clear_eng",
        "master": "engineers_rally",
        "seed": 5710,
        "text": "今天想歇就歇，想出门就出门。这才叫好天气。",
        "ttsText": "今天想歇就歇，想出门就出门。这才叫好天气。",
    },
    {
        "id": "workshop_upgrade_eng",
        "master": "engineers_hype",
        "seed": 5811,
        "text": "焊好了！这回升级，连网线都不用插。",
        "ttsText": "焊好了！这回升级，连网线都不用插。",
    },
    {
        "id": "daily_breach_intro",
        "master": "couriers_victory",
        "seed": 5712,
        "text": "今天全城同一条路？行啊，看看谁跑得最野！",
        "ttsText": "今天全城同一条路？行啊，看看谁跑得最野！",
    },
    {
        "id": "overcontrol_run_intro",
        "master": "linggong_calm",
        "seed": 5713,
        "text": "它在记我们的习惯。下一站，给它换份答案。",
        "ttsText": "它在记我们的习惯。下一站，给它换份答案。",
    },
    # 3) 关卡开场补齐及选角变体（5 条）
    {
        "id": "act1_2_start_courier",
        "master": "couriers_urgent",
        "seed": 5714,
        "text": "双层货运廊，我熟！503，借你辆车开路！",
        "ttsText": "双层货运廊，我熟！五零三，借你辆车开路！",
    },
    {
        "id": "act1_3_start_courier",
        "master": "couriers_urgent",
        "seed": 5715,
        "text": "又见面了，调度龙门！这回换我给你安排路线！",
        "ttsText": "又见面了，调度龙门！这回换我给你安排路线！",
    },
    {
        "id": "act1_3_start_electrician",
        "master": "linggong_calm",
        "seed": 5716,
        "text": "龙门供电接上了。老周，准备给它来次手动断电。",
        "ttsText": "龙门供电接上了。老周，准备给它来次手动断电。",
    },
    {
        "id": "act2_3_start",
        "master": "linggong_hype",
        "seed": 5717,
        "text": "蓄能主闸就在前面！盯紧双涡轮，咱们把电网接回来！",
        "ttsText": "蓄能主闸就在前面！盯紧双涡轮，咱们把电网接回来！",
    },
    {
        "id": "act3_3_start",
        "master": "engineers_rally",
        "seed": 5718,
        "text": "走到这儿了。最后那道闸，咱们亲手拉。",
        "ttsText": "走到这儿了。最后那道闸，咱们亲手拉。",
    },
    # 4) 关卡专属中控广播（6 条）
    {
        "id": "route01_intro_1_1",
        "master": "route01_pa_cold",
        "seed": 5719,
        "text": "您的工牌已失效。请勿使用扳手代替身份证明。",
        "ttsText": "您的工牌已失效。请勿使用扳手代替身份证明。",
    },
    {
        "id": "route01_intro_1_2",
        "master": "route01_pa_cold",
        "seed": 5720,
        "text": "温馨提示，货运通道仅限货物。您即将被归类。",
        "ttsText": "温馨提示，货运通道仅限货物。您即将被归类。",
    },
    {
        "id": "volt02_intro_2_2",
        "master": "volt02_pa_cold",
        "seed": 5821,
        "text": "正在采集您的走位习惯。请保持自然。",
        "ttsText": "正在采集您的走位习惯。请保持自然。",
    },
    {
        "id": "volt02_intro_2_3",
        "master": "volt02_pa_cold",
        "seed": 5722,
        "text": "主闸进入满负荷运行。人工干预已列为异常能耗。",
        "ttsText": "主闸进入满负荷运行。人工干预已列为异常能耗。",
    },
    {
        "id": "omni99_intro_3_2",
        "master": "omni99_serene",
        "seed": 5723,
        "text": "我为您准备了另一位自己。希望你们相处愉快。",
        "ttsText": "我为您准备了另一位自己。希望你们相处愉快。",
    },
    {
        "id": "omni99_intro_3_3",
        "master": "omni99_serene",
        "seed": 5724,
        "text": "您已经很努力了。剩下的，交给我好吗？",
        "ttsText": "您已经很努力了。剩下的，交给我好吗？",
    },
    # 5) 九关独立中段环境对白（9 条）
    {
        "id": "act1_1_mid",
        "master": "engineers_rally",
        "seed": 5825,
        "text": "以前修这排闸，我得填六张单子。今天省了！",
        "ttsText": "以前修这排闸，我得填六张单子。今天省了！",
    },
    {
        "id": "act1_2_mid",
        "master": "couriers_urgent",
        "seed": 5826,
        "text": "左边是货，右边也是货。咱们专挑贵的截！",
        "ttsText": "左边是货，右边也是货。咱们专挑贵的截！",
    },
    {
        "id": "act1_3_mid",
        "master": "engineers_rally",
        "seed": 5727,
        "text": "这龙门底下的螺丝，还是我当年拧的。",
        "ttsText": "这龙门底下的螺丝，还是我当年拧的。",
    },
    {
        "id": "act2_1_mid",
        "master": "linggong_calm",
        "seed": 5728,
        "text": "听，水声出来了。刚才全是电流声。",
        "ttsText": "听，水声出来了。刚才全是电流声。",
    },
    {
        "id": "act2_2_mid",
        "master": "linggong_calm",
        "seed": 5729,
        "text": "它学会了上一招。正好，咱们换下一招。",
        "ttsText": "它学会了上一招。正好，咱们换下一招。",
    },
    {
        "id": "act2_3_mid",
        "master": "engineers_rally",
        "seed": 5730,
        "text": "这么大的阵仗，就为了看住一个开关？",
        "ttsText": "这么大的阵仗，就为了看住一个开关？",
    },
    {
        "id": "act3_1_mid",
        "master": "sunian_spark",
        "seed": 5731,
        "text": "这地方连假音都修得这么准，真没劲！",
        "ttsText": "这地方连假音都修得这么准，真没劲！",
    },
    {
        "id": "act3_2_mid",
        "master": "tieshu_grit",
        "seed": 5732,
        "text": "连焊缝都照着抄？那里面还有我手抖的两下！",
        "ttsText": "连焊缝都照着抄？那里面还有我手抖的两下！",
    },
    {
        "id": "act3_3_mid",
        "master": "engineers_rally",
        "seed": 5733,
        "text": "都听好了。等会儿那一下，谁也别替我按。",
        "ttsText": "都听好了。等会儿那一下，谁也别替我按。",
    },
    # 6) 通关补齐及阿驰剧情变体（5 条）
    {
        "id": "act1_2_clear_courier",
        "master": "couriers_victory",
        "seed": 5734,
        "text": "冲压车签收完毕！下一单，主脑核心枢纽！",
        "ttsText": "冲压车签收完毕！下一单，主脑核心枢纽！",
    },
    {
        "id": "act2_1_clear",
        "master": "linggong_calm",
        "seed": 5735,
        "text": "引水廊断电成功！前面的涡轮桥，已经开始记录咱们了。",
        "ttsText": "引水廊断电成功！前面的涡轮桥，已经开始记录咱们了。",
    },
    {
        "id": "act2_2_clear",
        "master": "linggong_calm",
        "seed": 5736,
        "text": "扫描停了。我找到一份原始能耗账单，去主闸看看。",
        "ttsText": "扫描停了。我找到一份原始能耗账单，去主闸看看。",
    },
    {
        "id": "act3_1_clear",
        "master": "sunian_spark",
        "seed": 5737,
        "text": "假象散了！前面那群家伙，怎么连走路都跟咱们一样？",
        "ttsText": "假象散了！前面那群家伙，怎么连走路都跟咱们一样？",
    },
    {
        "id": "act3_2_clear",
        "master": "tieshu_grit",
        "seed": 5738,
        "text": "镜像拆干净了！老周，前面那只实体总闸，归你了！",
        "ttsText": "镜像拆干净了！老周，前面那只实体总闸，归你了！",
    },
    # 7) 第二、三幕专属六类战斗反馈（12 条）
    {
        "id": "volt02_gate_flipped",
        "master": "volt02_pa_alert",
        "seed": 5739,
        "text": "检测到非法改线。复工通道意外接通。",
        "ttsText": "检测到非法改线。复工通道意外接通。",
    },
    {
        "id": "volt02_golden_gate",
        "master": "volt02_pa_alert",
        "seed": 5740,
        "text": "闸机严重过载！额外功率从何而来？",
        "ttsText": "闸机严重过载！额外功率从何而来？",
    },
    {
        "id": "volt02_nap_archived",
        "master": "volt02_pa_cold",
        "seed": 5741,
        "text": "高负载人员已转入恒温休假舱。",
        "ttsText": "高负载人员已转入恒温休假舱。",
    },
    {
        "id": "volt02_player_defeat",
        "master": "volt02_pa_cold",
        "seed": 5742,
        "text": "负载归零。全员已安全转运，休假舱供电正常。",
        "ttsText": "负载归零。全员已安全转运，休假舱供电正常。",
    },
    {
        "id": "volt02_friendly_fire",
        "master": "volt02_pa_alert",
        "seed": 5743,
        "text": "内部设备互相损毁。正在重新核算维修能耗。",
        "ttsText": "内部设备互相损毁。正在重新核算维修能耗。",
    },
    {
        "id": "volt02_camera_broken",
        "master": "volt02_pa_cold",
        "seed": 5744,
        "text": "监测节点失联。请勿拆卸公共计量设备。",
        "ttsText": "监测节点失联。请勿拆卸公共计量设备。",
    },
    {
        "id": "omni99_gate_flipped",
        "master": "omni99_serene",
        "seed": 5745,
        "text": "您修改了推荐去向。新的选择已生效。",
        "ttsText": "您修改了推荐去向。新的选择已生效。",
    },
    {
        "id": "omni99_golden_gate",
        "master": "omni99_serene",
        "seed": 5746,
        "text": "您似乎很擅长，把限制变成奖励。",
        "ttsText": "您似乎很擅长，把限制变成奖励。",
    },
    {
        "id": "omni99_nap_archived",
        "master": "omni99_serene",
        "seed": 5747,
        "text": "我替几位疲惫的朋友安排了午休。",
        "ttsText": "我替几位疲惫的朋友安排了午休。",
    },
    {
        "id": "omni99_player_defeat",
        "master": "omni99_epilogue",
        "seed": 5748,
        "text": "辛苦了。全员已安顿妥当。醒来以后，您仍可重新选择。",
        "ttsText": "辛苦了。全员已安顿妥当。醒来以后，您仍可重新选择。",
    },
    {
        "id": "omni99_friendly_fire",
        "master": "omni99_serene",
        "seed": 5749,
        "text": "您让我的设备产生了分歧。真有意思。",
        "ttsText": "您让我的设备产生了分歧。真有意思。",
    },
    {
        "id": "omni99_camera_broken",
        "master": "omni99_serene",
        "seed": 5750,
        "text": "我明白了。您希望保留一点私人空间。",
        "ttsText": "我明白了。您希望保留一点私人空间。",
    },
    # 8) 特殊条件战斗反馈（8 条）
    {
        "id": "combat_aegis_block",
        "master": "engineers_hype",
        "seed": 5751,
        "text": "好盾！这一下，替大伙儿扛了！",
        "ttsText": "好盾！这一下，替大伙儿扛了！",
    },
    {
        "id": "combat_estop_rescue",
        "master": "engineers_hype",
        "seed": 5752,
        "text": "还是这大红按钮靠得住！都跟上！",
        "ttsText": "还是这大红按钮靠得住！都跟上！",
    },
    {
        "id": "combat_parry_block",
        "master": "couriers_victory",
        "seed": 5753,
        "text": "拒收！原路退回！",
        "ttsText": "拒收！原路退回！",
    },
    {
        "id": "combat_low_troops",
        "master": "engineers_rally",
        "seed": 5754,
        "text": "收紧队形！剩下的，一个也别落下！",
        "ttsText": "收紧队形！剩下的，一个也别落下！",
    },
    {
        "id": "combat_combo_20",
        "master": "couriers_victory",
        "seed": 5755,
        "text": "漂亮！这一整排，我给你连着签收！",
        "ttsText": "漂亮！这一整排，我给你连着签收！",
    },
    {
        "id": "combat_golden_overclock",
        "master": "engineers_hype",
        "seed": 5756,
        "text": "火力全开！让它看看手工活的效率！",
        "ttsText": "火力全开！让它看看手工活的效率！",
    },
    {
        "id": "act1_2_convoy_heist",
        "master": "couriers_victory",
        "seed": 5757,
        "text": "押运车截到了！这单，免运费！",
        "ttsText": "押运车截到了！这单，免运费！",
    },
    {
        "id": "act3_breaker_cut",
        "master": "linggong_hype",
        "seed": 5858,
        "text": "圣殿的高压支路切了！继续往前！",
        "ttsText": "圣殿的高压支路切了！继续往前！",
    },
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def build_post_filter(post_fx: str) -> str:
    trim = (
        "silenceremove=start_periods=1:start_duration=0.012:start_threshold=-50dB:start_silence=0.025,"
        "areverse,"
        "silenceremove=start_periods=1:start_duration=0.01:start_threshold=-50dB:start_silence=0.07,"
        "areverse,apad=pad_dur=0.03"
    )
    filters = {
        "hero_clean": f"highpass=f=80,equalizer=f=3200:t=q:w=1.2:g=1.4,{trim}",
        "hero_comms": f"highpass=f=115,lowpass=f=7600,equalizer=f=2800:t=q:w=1.3:g=1.8,{trim}",
        # 404 工业物流枢纽中控 PA 广播音色（明确带通滤波 + 金属喇叭中频突出 + 大走廊短反射回声，彻底杜绝贴耳暧昧感！）
        "boss_pa_cold": f"highpass=f=240,lowpass=f=4600,equalizer=f=2300:t=q:w=1.3:g=3.0,equalizer=f=3600:t=q:w=1.5:g=1.8,acompressor=threshold=-20dB:ratio=3.2:attack=4:release=45,aecho=0.84:0.78:19|44:0.18|0.10,{trim}",
        "boss_pa_alert": f"highpass=f=280,lowpass=f=4800,equalizer=f=2600:t=q:w=1.4:g=3.8,acompressor=threshold=-22dB:ratio=4.0:attack=3:release=40,aecho=0.84:0.76:15|35:0.20|0.12,{trim}",
        "boss_pa_shutdown": f"atempo=0.92,highpass=f=220,lowpass=f=4100,equalizer=f=2000:t=q:w=1.3:g=2.6,acompressor=threshold=-20dB:ratio=3.0:attack=4:release=45,aecho=0.82:0.78:24|52:0.22|0.12,{trim}",
        # 第 2 幕水电大坝低频浑厚广播（带宽大机房金属回响）
        "volt_pa_cold": f"highpass=f=180,lowpass=f=4400,equalizer=f=1800:t=q:w=1.2:g=2.8,equalizer=f=320:t=q:w=1.1:g=2.0,acompressor=threshold=-20dB:ratio=3.4:attack=4:release=45,aecho=0.82:0.75:24|58:0.22|0.12,{trim}",
        "volt_pa_alert": f"highpass=f=210,lowpass=f=4800,equalizer=f=2400:t=q:w=1.3:g=3.6,acompressor=threshold=-22dB:ratio=4.0:attack=3:release=40,aecho=0.84:0.76:18|42:0.22|0.12,{trim}",
        # 第 3 幕 OMNI 奇点圣殿清澈大理石穹顶混响
        "omni_sanctuary": f"highpass=f=95,lowpass=f=7200,equalizer=f=2600:t=q:w=1.2:g=1.8,acompressor=threshold=-18dB:ratio=2.6:attack=6:release=55,aecho=0.88:0.82:36|74:0.24|0.14,{trim}",
        "omni_epilogue": f"highpass=f=85,lowpass=f=8000,equalizer=f=2200:t=q:w=1.1:g=1.2,aecho=0.90:0.84:28|58:0.14|0.08,{trim}",
    }
    return filters.get(post_fx, f"highpass=f=80,{trim}")


def probe_duration_ms(ffmpeg: str, path: Path) -> int:
    proc = subprocess.run([ffmpeg, "-i", str(path), "-f", "null", "-"], capture_output=True, text=True)
    matches = re.findall(r"Duration:\s*(\d+):(\d+):(\d+)\.(\d+)", proc.stderr)
    if not matches:
        return 0
    h, mn, s, frac = matches[0]
    return (int(h) * 3600 + int(mn) * 60 + int(s)) * 1000 + int((frac + "000")[:3])


def measure_loudnorm(ffmpeg: str, path: Path) -> dict:
    proc = subprocess.run(
        [ffmpeg, "-hide_banner", "-i", str(path), "-af", "loudnorm=I=-16:TP=-1.5:LRA=7:print_format=json", "-f", "null", "-"],
        capture_output=True,
        text=True,
    )
    match = re.search(r"\{\s*\"input_i\"[\s\S]*?\}", proc.stderr)
    if not match:
        return {}
    try:
        return json.loads(match.group(0))
    except Exception:
        return {}


def master_raw_to_m4a(ffmpeg: str, raw_wav: Path, out_m4a: Path, post_fx: str) -> dict:
    out_m4a.parent.mkdir(parents=True, exist_ok=True)
    tmp_pre = out_m4a.with_suffix(".pre.wav")
    subprocess.run(
        [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", str(raw_wav), "-ac", "1", "-ar", "24000", "-af", build_post_filter(post_fx), str(tmp_pre)],
        check=True,
    )

    last_lufs, last_tp = -99.0, 0.0
    for ceiling in (0.72, 0.66, 0.60, 0.54, 0.48):
        tmp_work = out_m4a.with_suffix(".work.wav")
        shutil.copy2(tmp_pre, tmp_work)
        for _ in range(2):
            st = measure_loudnorm(ffmpeg, tmp_work)
            if not st or st.get("input_i") in (None, "-inf"):
                break
            delta = max(-12.0, min(14.0, -16.2 - float(st["input_i"])))
            tmp_norm = out_m4a.with_suffix(".norm.wav")
            subprocess.run(
                [
                    ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                    "-i", str(tmp_work),
                    "-af", f"volume={delta:.2f}dB,alimiter=limit={ceiling}:attack=2:release=50:level=false",
                    str(tmp_norm),
                ],
                check=True,
            )
            tmp_norm.replace(tmp_work)

        tmp_out = out_m4a.with_suffix(".tmp.m4a")
        subprocess.run(
            [
                ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(tmp_work),
                "-ac", "1", "-ar", "24000", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart",
                str(tmp_out),
            ],
            check=True,
        )
        tmp_work.unlink(missing_ok=True)
        st_aac = measure_loudnorm(ffmpeg, tmp_out)
        last_tp = float(st_aac.get("input_tp", 0.0))
        last_lufs = float(st_aac.get("input_i", -99.0))
        tmp_out.replace(out_m4a)
        if last_tp <= -1.05:
            break

    tmp_pre.unlink(missing_ok=True)
    return {
        "durationMs": probe_duration_ms(ffmpeg, out_m4a),
        "lufs": round(last_lufs, 2),
        "tp": round(last_tp, 2),
        "sha256": sha256_file(out_m4a),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="OVERCONTROL Qwen3-TTS-1.7B 情绪语音离线生产管线")
    parser.add_argument("--models-dir", default=str(DEFAULT_MODELS_DIR))
    parser.add_argument("--ffmpeg", default=DEFAULT_FFMPEG)
    parser.add_argument("--threads", type=int, default=24)
    parser.add_argument("--regen-masters", action="store_true", help="强制重新生成干声母版")
    parser.add_argument("--masters-only", action="store_true", help="仅生成缺失母版便于人工试听验收")
    parser.add_argument("--only", nargs="+", default=None, help="仅重录指定 lineId 列表")
    parser.add_argument("--skip-profiles-write", action="store_true", help="并行分片合成时跳过公共 profiles.json 写入")
    parser.add_argument("--report-out", default=None, help="自定义输出报告 JSON 路径（避免并行覆盖）")
    args = parser.parse_args()

    models_dir = Path(args.models_dir)
    design_dir = models_dir / "Qwen__Qwen3-TTS-12Hz-1.7B-VoiceDesign"
    base_dir = models_dir / "Qwen__Qwen3-TTS-12Hz-1.7B-Base"
    if not design_dir.exists() or not base_dir.exists():
        raise FileNotFoundError(f"缺少 Qwen3-TTS 1.7B 模型目录：{models_dir}")
    if not os.path.isfile(args.ffmpeg):
        raise FileNotFoundError(f"缺少 ffmpeg：{args.ffmpeg}")

    MASTERS_DIR.mkdir(parents=True, exist_ok=True)
    RAW_DIR.mkdir(parents=True, exist_ok=True)

    import soundfile as sf
    import torch
    from qwen_tts import Qwen3TTSModel

    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(2)

    # 阶段 1：生成/复用 7 份 24kHz 高情绪干声母版（未加任何 EQ/压缩）
    missing_masters = [
        name for name in MASTERS
        if args.regen_masters or not (MASTERS_DIR / f"{name}.raw.wav").exists()
    ]
    if missing_masters:
        t0 = time.time()
        print(f"[stage1] loading 1.7B-VoiceDesign for {len(missing_masters)} masters...", flush=True)
        design_model = Qwen3TTSModel.from_pretrained(str(design_dir), device_map="cpu", dtype=torch.bfloat16)
        print(f"[stage1] loaded in {time.time() - t0:.1f}s", flush=True)
        for name in missing_masters:
            cfg = MASTERS[name]
            torch.manual_seed(cfg["seed"])
            max_tok = min(140, max(56, int(len(cfg["refText"]) * 4.5 + 24)))
            t1 = time.time()
            wavs, sr = design_model.generate_voice_design(
                text=cfg["refText"],
                instruct=cfg["instruct"],
                language="Chinese",
                max_new_tokens=max_tok,
            )
            dst = MASTERS_DIR / f"{name}.raw.wav"
            sf.write(str(dst), wavs[0], sr)
            print(f"[master] {name:18s} {len(wavs[0])/sr:.2f}s ({time.time() - t1:.1f}s)", flush=True)
        del design_model

    # 写入音色档案与校验和（与 irogue/voice-masters/profiles.json 对齐）
    if not args.skip_profiles_write:
        profiles_doc = {
            "schemaVersion": 1,
            "description": "OVERCONTROL 高表现力干声母版档案（Qwen3-TTS-12Hz-1.7B-VoiceDesign + 1.7B-Base ICL）",
            "profiles": {
                name: {
                    "refWav": f"{name}.raw.wav",
                    "refSha256": sha256_file(MASTERS_DIR / f"{name}.raw.wav"),
                    "refText": cfg["refText"],
                    "postFx": cfg["postFx"],
                    "instruct": cfg["instruct"],
                }
                for name, cfg in MASTERS.items()
            },
        }
        (MASTERS_DIR / "profiles.json").write_text(
            json.dumps(profiles_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )

    if args.masters_only:
        print("[done] masters-only completed; ready for audition!", flush=True)
        return

    # 阶段 2：用 1.7B-Base ICL 模式锁定声纹批量生成目标情绪演绎台词
    if args.only is not None:
        only_set = set(args.only)
        known_ids = {row["id"] for row in LINES}
        unknown = sorted(only_set - known_ids)
        if unknown:
            raise ValueError(f"未知语音 ID：{unknown}")
        target_lines = [row for row in LINES if row["id"] in only_set]
        if not target_lines:
            raise ValueError("--only 列表为空，拒绝回退全量生成")
    else:
        target_lines = list(LINES)
    t0 = time.time()
    print(f"[stage2] loading 1.7B-Base (ICL) for {len(target_lines)} lines...", flush=True)
    base_model = Qwen3TTSModel.from_pretrained(str(base_dir), device_map="cpu", dtype=torch.bfloat16)
    print(f"[stage2] loaded in {time.time() - t0:.1f}s", flush=True)

    prompt_cache: dict[str, object] = {}
    audit_report = []

    for row in target_lines:
        master_name = row["master"]
        mcfg = MASTERS[master_name]
        if master_name not in prompt_cache:
            prompt_cache[master_name] = base_model.create_voice_clone_prompt(
                ref_audio=str(MASTERS_DIR / f"{master_name}.raw.wav"),
                ref_text=mcfg["refText"],
                x_vector_only_mode=False,
            )
        torch.manual_seed(row["seed"])
        spoken = row["ttsText"]
        max_tok = min(150, max(48, int(len(spoken) * 4.5 + 24)))
        t1 = time.time()
        wavs, sr = base_model.generate_voice_clone(
            text=spoken,
            language="Chinese",
            voice_clone_prompt=prompt_cache[master_name],
            max_new_tokens=max_tok,
        )
        raw_wav = RAW_DIR / f"voice_{row['id']}.raw.wav"
        sf.write(str(raw_wav), wavs[0], sr)

        out_m4a = OUT_DIR / f"voice_{row['id']}.m4a"
        stats = master_raw_to_m4a(args.ffmpeg, raw_wav, out_m4a, mcfg["postFx"])
        ms_per_char = round(stats["durationMs"] / max(1, len(re.sub(r"[^\u4e00-\u9fff0-9A-Za-z]", "", spoken))), 1)
        audit_report.append({
            "id": row["id"],
            "master": master_name,
            "text": row["text"],
            "ttsText": spoken,
            "file": str(out_m4a),
            "durationMs": stats["durationMs"],
            "msPerChar": ms_per_char,
            "lufs": stats["lufs"],
            "tp": stats["tp"],
        })
        print(
            f"[ok] {row['id']:24s} ({master_name:16s}) dur={stats['durationMs']}ms ({ms_per_char}ms/c) "
            f"lufs={stats['lufs']} tp={stats['tp']} [{time.time() - t1:.1f}s]",
            flush=True,
        )

    report_path = Path(args.report_out) if args.report_out else (RAW_DIR / "report.json")
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(audit_report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    over_tp = [r["id"] for r in audit_report if r["tp"] > -1.05]
    if over_tp:
        print(f"[warn] true peak > -1.05 dBTP: {over_tp}", flush=True)
    print(f"[done] synthesized {len(audit_report)} emotional voice clips -> {report_path}", flush=True)


if __name__ == "__main__":
    main()
