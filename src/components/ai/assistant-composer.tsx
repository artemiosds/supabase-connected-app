import { useEffect, useId, useRef, useState } from "react";

const LINE_HEIGHT = 22;
const MAX_ROWS = 5;
const MORPH_MS = 240;
const PRESS_SCALE = "scale-[0.96]";

const ARROW_UP = [12, 4.5, 18.5, 11, 14.25, 11, 14.25, 19.5, 9.75, 19.5, 9.75, 11, 5.5, 11];
const SQUARE = [12, 6, 18, 6, 18, 12, 18, 18, 6, 18, 6, 12, 6, 6];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

const pathAt = (from: number[], to: number[], t: number) => {
  let d = "";
  for (let i = 0; i < from.length; i += 2) {
    d += `${i ? "L" : "M"}${mix(from[i]!, to[i]!, t).toFixed(2)} ${mix(
      from[i + 1]!,
      to[i + 1]!,
      t,
    ).toFixed(2)}`;
  }
  return `${d}Z`;
};

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function SendGlyph({ busy }: { busy: boolean }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);
  const progress = useRef(busy ? 1 : 0);

  useEffect(() => {
    const target = busy ? 1 : 0;
    const from = progress.current;
    if (from === target) return;
    const reduce =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dir = target === 1 ? 1 : -1;
    const started = performance.now();
    let raf = 0;

    const paint = (v: number) => {
      pathRef.current?.setAttribute("d", pathAt(ARROW_UP, SQUARE, v));
      const goo = reduce ? 0 : Math.sin(v * Math.PI);
      if (svgRef.current) {
        const sx = 1 - 0.12 * goo;
        svgRef.current.style.transform = goo
          ? `rotate(${dir * 8 * goo}deg) scale(${sx}, ${1 / sx})`
          : "";
      }
    };

    if (reduce) {
      progress.current = target;
      paint(target);
      return;
    }

    const tick = (now: number) => {
      const k = Math.min(1, (now - started) / MORPH_MS);
      const v = from + (target - from) * easeInOut(k);
      progress.current = v;
      paint(v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [busy]);

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 24 24"
      className="size-4"
      aria-hidden="true"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    >
      <path ref={pathRef} d={pathAt(ARROW_UP, SQUARE, progress.current)} />
    </svg>
  );
}

export type AssistantComposerProps = {
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string) => void;
  busy?: boolean;
  disabled?: boolean;
  blocked?: boolean;
  blockedTitle?: string;
  placeholder?: string;
  maxLength?: number;
  ariaLabel?: string;
};

export function AssistantComposer({
  value,
  onChange,
  onSend,
  busy = false,
  disabled = false,
  blocked = false,
  blockedTitle,
  placeholder = "Descreva o que precisa…",
  maxLength = 3000,
  ariaLabel = "Mensagem para o assistente",
}: AssistantComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const inputId = useId();
  const [pressed, setPressed] = useState(false);
  const trimmed = value.trim();
  const armed = trimmed.length > 0 && !disabled && !busy && !blocked;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "0px";
    const max = LINE_HEIGHT * MAX_ROWS;
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [value]);

  const submit = () => {
    if (!armed) return;
    onSend(trimmed);
  };

  return (
    <div
      className="group w-full rounded-2xl border border-border/70 bg-card/90 p-2.5 shadow-2xs transition-all duration-200 focus-within:border-primary/40 focus-within:bg-card focus-within:shadow-xs"
      aria-busy={busy || undefined}
    >
      <label className="sr-only" htmlFor={inputId}>
        {ariaLabel}
      </label>
      <textarea
        ref={textareaRef}
        id={inputId}
        className="block w-full resize-none border-0 bg-transparent px-1.5 py-1 text-sm leading-[22px] text-foreground outline-none placeholder:text-muted-foreground/70 disabled:cursor-not-allowed disabled:opacity-60"
        rows={1}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        disabled={disabled || busy}
        aria-label={ariaLabel}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          submit();
        }}
      />
      <div className="mt-1 flex items-center justify-between gap-2 px-1.5">
        <span className="hidden text-[11px] text-muted-foreground sm:block">
          Enter envia · Shift+Enter quebra a linha
        </span>
        <span className="sm:hidden" />
        <button
          type="button"
          className={`inline-grid size-9 shrink-0 place-items-center rounded-xl transition-all duration-200 ${
            armed
              ? "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90"
              : "bg-muted text-muted-foreground"
          } ${pressed ? PRESS_SCALE : ""} ${armed ? "cursor-pointer" : "cursor-not-allowed"}`}
          disabled={!armed}
          aria-label={busy ? "Enviando mensagem" : "Enviar mensagem"}
          title={blocked ? blockedTitle : undefined}
          onPointerDown={() => {
            if (armed) setPressed(true);
          }}
          onPointerUp={() => setPressed(false)}
          onPointerCancel={() => setPressed(false)}
          onPointerLeave={() => setPressed(false)}
          onClick={submit}
        >
          <SendGlyph busy={busy} />
        </button>
      </div>
    </div>
  );
}
