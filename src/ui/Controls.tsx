import type { PointerEvent as ReactPointerEvent } from 'react';

/**
 * 全站零浏览器原生表单控件（遵守 DESIGN_SPEC 红线）：
 * 工业拨片开关与机械刻度滑轨。
 */
export function IndustrialToggle(props: {
  label: string;
  desc?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="oc-control-row">
      <div className="oc-control-copy">
        <div className="oc-control-label">{props.label}</div>
        {props.desc ? <div className="oc-control-desc">{props.desc}</div> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={props.checked}
        aria-label={props.label}
        className={`oc-toggle ${props.checked ? 'is-on' : ''}`}
        onClick={() => props.onChange(!props.checked)}
      >
        <span className="oc-toggle-thumb" />
      </button>
    </div>
  );
}

export function IndustrialSlider(props: {
  label: string;
  value: number;
  onChange: (next: number) => void;
}) {
  const updateFromPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    props.onChange(Math.round(ratio * 20) / 20);
  };

  const pct = Math.round(props.value * 100);

  return (
    <div className="oc-slider-row">
      <div className="oc-slider-head">
        <span className="oc-control-label">{props.label}</span>
        <span className="oc-slider-val">{pct}%</span>
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={props.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="oc-slider-track"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromPointer(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) updateFromPointer(e);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') props.onChange(Math.max(0, props.value - 0.05));
          if (e.key === 'ArrowRight') props.onChange(Math.min(1, props.value + 0.05));
        }}
      >
        <div className="oc-slider-fill" style={{ width: `${pct}%` }} />
        <div className="oc-slider-knob" style={{ left: `${pct}%` }} />
      </div>
    </div>
  );
}
