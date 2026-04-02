import { useEffect, useMemo, useRef } from "react";

interface HypotrochoidLoaderProps {
  size?: number;
  className?: string;
  label?: string;
  labelClassName?: string;
  particleCount?: number;
  durationMs?: number;
  decorative?: boolean;
}

const VIEWBOX_SIZE = 100;
const DEFAULT_DURATION_MS = 7200;
const DEFAULT_PULSE_DURATION_MS = 6200;
const DEFAULT_TRAIL_SPAN = 0.44;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeProgress(progress: number): number {
  return ((progress % 1) + 1) % 1;
}

function getPoint(progress: number, detailScale: number) {
  const t = normalizeProgress(progress) * Math.PI * 2;
  const R = 8.2;
  const r = 2.7 + detailScale * 0.45;
  const d = 4.8 + detailScale * 1.2;
  const x = (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t);
  const y = (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t);

  return {
    x: 50 + x * 3.05,
    y: 50 + y * 3.05,
  };
}

function buildPath(detailScale: number, steps: number): string {
  const first = getPoint(0, detailScale);
  let d = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;

  for (let index = 1; index <= steps; index += 1) {
    const point = getPoint(index / steps, detailScale);
    d += ` L ${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
  }

  return d;
}

export default function HypotrochoidLoader({
  size = 24,
  className = "",
  label,
  labelClassName = "",
  particleCount,
  durationMs = DEFAULT_DURATION_MS,
  decorative = true,
}: HypotrochoidLoaderProps) {
  const pathRef = useRef<SVGPathElement | null>(null);
  const particleRefs = useRef<SVGCircleElement[]>([]);
  const frameRef = useRef<number | null>(null);

  const resolvedParticleCount = useMemo(() => {
    if (particleCount) return particleCount;
    if (size <= 20) return 24;
    if (size <= 28) return 32;
    return 42;
  }, [particleCount, size]);

  const pathSteps = useMemo(() => {
    if (size <= 20) return 180;
    if (size <= 28) return 240;
    return 320;
  }, [size]);

  const strokeWidth = useMemo(() => clamp(size / 7, 2.4, 4.8), [size]);

  useEffect(() => {
    const particles = particleRefs.current;
    const path = pathRef.current;

    if (!path || particles.length === 0) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const startTime = performance.now();

    const renderFrame = (time: number) => {
      const elapsed = time - startTime;
      const progress = (elapsed % durationMs) / durationMs;
      const pulseProgress = (elapsed % DEFAULT_PULSE_DURATION_MS) / DEFAULT_PULSE_DURATION_MS;
      const detailScale = reducedMotion
        ? 0.76
        : 0.52 + ((Math.sin(pulseProgress * Math.PI * 2 + 0.55) + 1) / 2) * 0.48;

      path.setAttribute("d", buildPath(detailScale, pathSteps));

      particles.forEach((particle, index) => {
        const tailOffset = resolvedParticleCount <= 1 ? 0 : index / (resolvedParticleCount - 1);
        const sampleProgress = normalizeProgress(progress - tailOffset * DEFAULT_TRAIL_SPAN);
        const point = getPoint(sampleProgress, detailScale);
        const fade = Math.pow(1 - tailOffset, 0.56);
        const radius = reducedMotion ? 1.8 : 0.9 + fade * 2.7;
        const opacity = reducedMotion ? 0.8 - tailOffset * 0.5 : 0.04 + fade * 0.96;

        particle.setAttribute("cx", point.x.toFixed(2));
        particle.setAttribute("cy", point.y.toFixed(2));
        particle.setAttribute("r", radius.toFixed(2));
        particle.setAttribute("opacity", opacity.toFixed(3));
      });

      if (!reducedMotion) {
        frameRef.current = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame(startTime);
    if (!reducedMotion) {
      frameRef.current = window.requestAnimationFrame(renderFrame);
    }

    return () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }
    };
  }, [durationMs, pathSteps, resolvedParticleCount]);

  return (
    <div
      className={`flex flex-col items-center justify-center gap-3 ${className}`.trim()}
      role={decorative ? undefined : "status"}
      aria-hidden={decorative ? true : undefined}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${VIEWBOX_SIZE} ${VIEWBOX_SIZE}`}
        fill="none"
        className="overflow-visible"
        aria-hidden="true"
      >
        <path
          ref={pathRef}
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.12"
        />
        <g>
          {Array.from({ length: resolvedParticleCount }, (_, index) => (
            <circle
              key={index}
              ref={(node) => {
                if (node) {
                  particleRefs.current[index] = node;
                }
              }}
              fill="currentColor"
            />
          ))}
        </g>
      </svg>
      {label ? (
        <span className={`text-sm ${labelClassName}`.trim()}>{label}</span>
      ) : null}
      {!decorative && !label ? <span className="sr-only">加载中</span> : null}
    </div>
  );
}
