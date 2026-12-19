import type { ArchiveIllustrationId } from '../content/tacticalArchive';

/**
 * 为程序化 3D 敌兵、7 把主武器与 3 组核心机制提供高对比美漫工业风战术矢量插画，
 * 确保全部 32 条图鉴词条均具备专属视觉识别，杜绝张冠李戴或纯文字占位（P1-11）。
 */
export function ArchiveTacticalArt({ id, accent }: { id: ArchiveIllustrationId; accent: string }) {
  return (
    <svg
      className="v2-archive-svg"
      viewBox="0 0 120 120"
      role="img"
      aria-label={id}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <radialGradient id={`bg-${id}`} cx="50%" cy="46%" r="58%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.28" />
          <stop offset="100%" stopColor="#0f1824" stopOpacity="0.96" />
        </radialGradient>
      </defs>
      <rect width="120" height="120" rx="8" fill={`url(#bg-${id})`} />
      <path d="M0 94 H120 M16 14 H104" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="1" />
      {renderArt(id)}
    </svg>
  );
}

function renderArt(id: ArchiveIllustrationId) {
  switch (id) {
    case 'enemy_sniper_drone':
      return (
        <g stroke="#0c121b" strokeWidth="3.2" strokeLinejoin="round">
          {/* 红线激光锁道光束 */}
          <line x1="60" y1="68" x2="60" y2="116" stroke="#ff3254" strokeWidth="4" strokeDasharray="6 4" />
          <circle cx="60" cy="104" r="9" fill="none" stroke="#ff3254" strokeWidth="2.4" />
          {/* 双旋翼机翼 */}
          <rect x="14" y="34" width="32" height="8" rx="4" fill="#dce6f2" />
          <rect x="74" y="34" width="32" height="8" rx="4" fill="#dce6f2" />
          <line x1="12" y1="28" x2="46" y2="28" stroke="#64dfff" strokeWidth="2.6" />
          <line x1="74" y1="28" x2="108" y2="28" stroke="#64dfff" strokeWidth="2.6" />
          {/* 瓷白狙击机身与猩红狙击镜 */}
          <polygon points="60,20 82,42 74,66 46,66 38,42" fill="#edf4fc" />
          <circle cx="60" cy="48" r="11" fill="#172334" />
          <circle cx="60" cy="48" r="6" fill="#ff3254" stroke="none" />
          <circle cx="57" cy="45" r="2" fill="#fff5f7" stroke="none" />
        </g>
      );
    case 'enemy_crane_builder':
      return (
        <g stroke="#0c121b" strokeWidth="3.2" strokeLinejoin="round">
          {/* 吊臂横梁与双钢索 */}
          <rect x="18" y="18" width="84" height="16" rx="4" fill="#ffb838" />
          <path d="M26 18 L36 34 M46 18 L56 34 M66 18 L76 34 M86 18 L96 34" stroke="#182230" strokeWidth="3" />
          <line x1="38" y1="34" x2="38" y2="62" stroke="#dce6f2" strokeWidth="2.8" />
          <line x1="82" y1="34" x2="82" y2="62" stroke="#dce6f2" strokeWidth="2.8" />
          {/* 悬挂的重型货运集装箱 */}
          <rect x="26" y="60" width="68" height="40" rx="5" fill="#4f6c88" />
          <rect x="32" y="66" width="56" height="28" rx="2" fill="#6b89a6" strokeWidth="2" />
          <path d="M44 66 V94 M60 66 V94 M76 66 V94" stroke="#243547" strokeWidth="2.4" />
          <circle cx="60" cy="26" r="5" fill="#ff3b5c" />
        </g>
      );
    case 'enemy_healer_bot':
      return (
        <g stroke="#0c121b" strokeWidth="3.2" strokeLinejoin="round">
          {/* 翠绿治疗波光弧 */}
          <path d="M22 92 Q60 112 98 92" fill="none" stroke="#36f59e" strokeWidth="3.5" />
          <path d="M32 82 Q60 98 88 82" fill="none" stroke="#36f59e" strokeOpacity="0.65" strokeWidth="2.5" />
          {/* 医疗浮游机身 */}
          <ellipse cx="60" cy="48" rx="30" ry="24" fill="#eef6ff" />
          <rect x="55" y="34" width="10" height="28" rx="2" fill="#23d985" strokeWidth="2" />
          <rect x="46" y="43" width="28" height="10" rx="2" fill="#23d985" strokeWidth="2" />
          {/* 底部喷射修复头 */}
          <polygon points="48,70 72,70 66,82 54,82" fill="#2d4157" />
        </g>
      );
    case 'enemy_patch_drone':
      return (
        <g stroke="#0c121b" strokeWidth="3.2" strokeLinejoin="round">
          {/* 紫色扫描锥光 */}
          <polygon points="60,54 22,112 98,112" fill="#a66bff" fillOpacity="0.28" stroke="#c395ff" strokeWidth="2" />
          <line x1="34" y1="92" x2="86" y2="92" stroke="#d5b3ff" strokeWidth="2" strokeDasharray="4 4" />
          {/* 六边形扫描无人机主体 */}
          <polygon points="60,16 90,34 90,56 60,72 30,56 30,34" fill="#e5edf7" />
          <polygon points="60,26 78,36 78,52 60,62 42,52 42,36" fill="#261c42" />
          <circle cx="60" cy="44" r="8" fill="#b478ff" stroke="none" />
          <path d="M48 44 H72" stroke="#ffffff" strokeWidth="2" />
        </g>
      );
    case 'wpn_rivet_rifle':
      return (
        <g stroke="#0c121b" strokeWidth="3" strokeLinejoin="round">
          <rect x="18" y="48" width="66" height="20" rx="4" fill="#3a6b94" />
          <rect x="78" y="52" width="24" height="10" rx="2" fill="#ffbe38" />
          <rect x="34" y="66" width="16" height="24" rx="3" fill="#273c54" />
          <rect x="54" y="66" width="14" height="16" rx="2" fill="#ff9640" />
          {/* 六棱铆钉曳光 */}
          <polygon points="106,57 116,52 116,62" fill="#56e8ff" stroke="none" />
          <line x1="26" y1="56" x2="72" y2="56" stroke="#8ff2ff" strokeWidth="2.5" />
        </g>
      );
    case 'wpn_dual_pulse':
      return (
        <g stroke="#0c121b" strokeWidth="3" strokeLinejoin="round">
          {/* 双持微冲上下错位 */}
          <rect x="18" y="30" width="54" height="15" rx="4" fill="#2687b5" />
          <rect x="30" y="44" width="12" height="15" rx="2" fill="#182a3f" />
          <line x1="76" y1="37" x2="108" y2="37" stroke="#3ef4ff" strokeWidth="4.5" />
          <rect x="28" y="66" width="54" height="15" rx="4" fill="#2687b5" />
          <rect x="40" y="80" width="12" height="15" rx="2" fill="#182a3f" />
          <line x1="86" y1="73" x2="112" y2="73" stroke="#7ff9ff" strokeWidth="4.5" />
        </g>
      );
    case 'wpn_arc_coil':
      return (
        <g stroke="#0c121b" strokeWidth="3" strokeLinejoin="round">
          <rect x="16" y="48" width="58" height="22" rx="5" fill="#4658a8" />
          <rect x="72" y="44" width="10" height="30" rx="3" fill="#e5a93c" />
          <rect x="86" y="47" width="8" height="24" rx="2" fill="#e5a93c" />
          <polyline
            points="96,58 104,44 108,60 116,48"
            fill="none"
            stroke="#7df4ff"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <polyline
            points="96,62 106,74 114,66"
            fill="none"
            stroke="#b58cff"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </g>
      );
    case 'wpn_overload_gatling':
      return (
        <g stroke="#0c121b" strokeWidth="3" strokeLinejoin="round">
          <rect x="14" y="42" width="44" height="32" rx="6" fill="#d97b24" />
          <rect x="56" y="44" width="46" height="7" rx="2" fill="#ffcf54" />
          <rect x="56" y="54" width="48" height="7" rx="2" fill="#ffcf54" />
          <rect x="56" y="64" width="46" height="7" rx="2" fill="#ffcf54" />
          <rect x="76" y="42" width="8" height="31" rx="2" fill="#293545" />
          <polygon points="104,58 117,46 113,58 117,70" fill="#fff29a" stroke="none" />
        </g>
      );
    case 'wpn_micro_missiles':
      return (
        <g stroke="#0c121b" strokeWidth="3" strokeLinejoin="round">
          <rect x="16" y="34" width="44" height="48" rx="6" fill="#4c647d" />
          <circle cx="30" cy="48" r="6" fill="#ff6f3c" />
          <circle cx="46" cy="48" r="6" fill="#ff6f3c" />
          <circle cx="30" cy="66" r="6" fill="#ff6f3c" />
          <circle cx="46" cy="66" r="6" fill="#ff6f3c" />
          {/* 抛物线追踪微导弹 */}
          <path d="M62 46 Q84 22 106 38" fill="none" stroke="#ffbe4a" strokeWidth="3.5" strokeDasharray="5 3" />
          <polygon points="112,42 98,35 102,48" fill="#ff5436" />
          <path d="M62 68 Q86 64 102 82" fill="none" stroke="#ffbe4a" strokeWidth="3" strokeDasharray="5 3" />
          <polygon points="108,87 95,82 103,74" fill="#ff5436" />
        </g>
      );
    case 'wpn_sonic_cannon':
      return (
        <g stroke="#0c121b" strokeWidth="3" strokeLinejoin="round">
          <polygon points="16,46 58,40 74,26 74,90 58,76 16,70" fill="#7c38a8" />
          <rect x="24" y="52" width="28" height="12" rx="3" fill="#ee52ff" />
          {/* 双层品红声波波前 */}
          <path d="M84 34 Q102 58 84 82" fill="none" stroke="#ff6eff" strokeWidth="4.5" strokeLinecap="round" />
          <path d="M97 24 Q118 58 97 92" fill="none" stroke="#ffd1ff" strokeWidth="3.2" strokeLinecap="round" />
        </g>
      );
    case 'wpn_breach_shotgun':
      return (
        <g stroke="#0c121b" strokeWidth="3" strokeLinejoin="round">
          <rect x="14" y="46" width="68" height="24" rx="4" fill="#c95b2b" />
          <rect x="38" y="68" width="26" height="14" rx="3" fill="#2a394b" />
          <rect x="78" y="44" width="12" height="28" rx="3" fill="#ff9f4d" />
          {/* 扇形穿甲弹幕 */}
          <polygon points="94,58 115,36 112,50" fill="#ffd15c" stroke="none" />
          <polygon points="94,58 118,58 112,65" fill="#ff8a4c" stroke="none" />
          <polygon points="94,58 115,80 107,74" fill="#ffd15c" stroke="none" />
        </g>
      );
    case 'mech_gates_gold':
      return (
        <g stroke="#0c121b" strokeWidth="3" strokeLinejoin="round">
          {/* 左红门 -> 右金星超频门 */}
          <rect x="14" y="28" width="38" height="62" rx="5" fill="#ff3b5c" fillOpacity="0.82" />
          <text x="33" y="66" textAnchor="middle" fill="#fffaf0" stroke="none" fontSize="20" fontWeight="900">-4</text>
          <path d="M55 58 H67 M62 52 L69 58 L62 64" fill="none" stroke="#ffe05c" strokeWidth="3.5" strokeLinecap="round" />
          <rect x="70" y="24" width="38" height="68" rx="5" fill="#ffbe2e" />
          <text x="89" y="54" textAnchor="middle" fill="#111822" stroke="none" fontSize="15" fontWeight="900">★</text>
          <text x="89" y="76" textAnchor="middle" fill="#111822" stroke="none" fontSize="18" fontWeight="900">+8</text>
        </g>
      );
    case 'mech_dam_grid':
      return (
        <g stroke="#0c121b" strokeWidth="3" strokeLinejoin="round">
          {/* 蓝色断路器 + 过载电容柱 EMP 环 */}
          <rect x="16" y="34" width="28" height="52" rx="4" fill="#2d95d8" />
          <rect x="24" y="46" width="12" height="22" rx="2" fill="#ffe15c" />
          <circle cx="82" cy="60" r="28" fill="none" stroke="#36f0ff" strokeWidth="2.8" strokeDasharray="6 4" />
          <rect x="72" y="30" width="20" height="58" rx="5" fill="#405b78" />
          <rect x="76" y="38" width="12" height="42" rx="2" fill="#46f3ff" strokeWidth="2" />
          <polyline points="44,58 58,48 62,62 72,54" fill="none" stroke="#66f7ff" strokeWidth="3.2" />
        </g>
      );
    case 'mech_mirage_relay':
      return (
        <g stroke="#0c121b" strokeWidth="3" strokeLinejoin="round">
          {/* 闪烁海市蜃楼假门 + 战友接力护盾光环 */}
          <rect x="18" y="24" width="44" height="68" rx="5" fill="#e85cff" fillOpacity="0.34" stroke="#f07dff" strokeDasharray="6 3" />
          <text x="40" y="56" textAnchor="middle" fill="#ffe6ff" stroke="none" fontSize="16" fontWeight="900">+15?</text>
          <text x="40" y="74" textAnchor="middle" fill="#ff4c6a" stroke="none" fontSize="12" fontWeight="900">TRAP</text>
          {/* 离网护盾六边形 */}
          <polygon points="88,30 106,42 106,68 88,80 70,68 70,42" fill="#3cf0ff" fillOpacity="0.25" stroke="#4ff4ff" strokeWidth="3.2" />
          <path d="M80 56 L86 63 L98 48" fill="none" stroke="#ffffff" strokeWidth="3.5" strokeLinecap="round" />
        </g>
      );
    case 'mech_overcontrol_burst':
      return (
        <g stroke="#0c121b" strokeWidth="3" strokeLinejoin="round">
          {/* 双环金青越权冲击波 */}
          <circle cx="60" cy="64" r="38" fill="none" stroke="#42f0ff" strokeWidth="3" strokeDasharray="7 4" />
          <circle cx="60" cy="64" r="27" fill="#ffca2c" fillOpacity="0.2" stroke="#ffca2c" strokeWidth="3.2" />
          {/* 上滑双箭头 */}
          <polyline points="42,38 60,20 78,38" fill="none" stroke="#ffe46b" strokeWidth="5" strokeLinecap="round" />
          <polyline points="48,50 60,38 72,50" fill="none" stroke="#ff9624" strokeWidth="4" strokeLinecap="round" />
          {/* 中心穿甲闪电 */}
          <polygon points="62,48 48,72 59,72 55,94 74,66 62,66" fill="#ffd94a" />
          {/* 底部满格能量槽 */}
          <rect x="26" y="96" width="68" height="10" rx="5" fill="#172334" />
          <rect x="29" y="99" width="62" height="4" rx="2" fill="#42f0ff" stroke="none" />
        </g>
      );
  }
}
