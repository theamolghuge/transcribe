"use client";

import { useEffect, useRef, type RefObject } from "react";

const BAR_WIDTH = 3;
const BAR_GAP = 2;

type Props = {
  /** Live RMS levels written by the audio worklet, read here at frame rate. */
  levels: RefObject<number[]>;
  active: boolean;
};

/**
 * Scrolling level meter. The worklet emits ~375 levels/second, far more than is
 * useful visually, so this samples the newest value once per animation frame and
 * keeps its own fixed-length history — no React state, no re-renders.
 */
export function Waveform({ levels, active }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const historyRef = useRef<number[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    let frame = 0;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width, height } = canvas.getBoundingClientRect();
      if (canvas.width !== Math.round(width * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);

      const slots = Math.max(1, Math.floor(width / (BAR_WIDTH + BAR_GAP)));
      const history = historyRef.current;
      const source = levels.current;
      history.push(active && source.length ? source[source.length - 1] : 0);
      if (history.length > slots) history.splice(0, history.length - slots);

      const styles = getComputedStyle(canvas);
      const accent = styles.getPropertyValue("--accent").trim() || "#dd5c0b";
      const muted = styles.getPropertyValue("--border").trim() || "#e8e4e0";
      const centre = height / 2;

      for (let i = 0; i < slots; i++) {
        // Right-align so new bars enter from the right edge.
        const value = history[i - (slots - history.length)] ?? 0;
        const x = i * (BAR_WIDTH + BAR_GAP);
        const barHeight = Math.max(3, Math.min(1, value) * (height - 6));

        context.fillStyle = value > 0.01 ? accent : muted;
        // Older bars sit further left and fade out.
        context.globalAlpha = value > 0.01 ? 0.35 + 0.65 * (i / slots) : 0.5;
        context.beginPath();
        context.roundRect(x, centre - barHeight / 2, BAR_WIDTH, barHeight, BAR_WIDTH / 2);
        context.fill();
      }

      context.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [levels, active]);

  useEffect(() => {
    if (!active) historyRef.current = [];
  }, [active]);

  return <canvas ref={canvasRef} className="h-14 w-full" aria-hidden />;
}
