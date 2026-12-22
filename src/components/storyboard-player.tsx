import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { translate, useAppPreferences } from "@/lib/app-preferences";

type Element = {
  type: "rect" | "ellipse" | "line" | "polygon" | "text" | "symbol";
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
  ry: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  points?: number[][];
  text?: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  fontSize: number;
  atMs: number;
  durationMs: number;
  fontWeight?: number;
  textAnchor?: "start" | "middle" | "end";
  symbol?: string;
  label?: string;
  enter: "fade" | "rise" | "slide-left" | "slide-right" | "scale" | "draw";
  motion: "still" | "drift-left" | "drift-right" | "float" | "pulse" | "rotate";
};
type Scene = {
  id: string;
  title: string;
  startMs: number;
  endMs: number;
  narration: string;
  background: string;
  backgroundAccent?: string;
  texture?: "none" | "grid" | "grain" | "rays";
  camera: "static" | "push-in" | "pull-back" | "pan-left" | "pan-right";
  elements: Element[];
};
type Manifest = { version: 1 | 2; audioUrl: string; scenes: Scene[] };
const localFile = /^\/api\/files\/[a-zA-Z0-9._-]+$/;
const hex = /^#[0-9a-fA-F]{6}$/;
const kinds = new Set(["rect", "ellipse", "line", "polygon", "text", "symbol"]);
const enters = new Set(["fade", "rise", "slide-left", "slide-right", "scale", "draw"]);
const motions = new Set(["still", "drift-left", "drift-right", "float", "pulse", "rotate"]);
const cameras = new Set(["static", "push-in", "pull-back", "pan-left", "pan-right"]);
const textures = new Set(["none", "grid", "grain", "rays"]);
const symbols = new Set([
  "person",
  "building",
  "document",
  "screen",
  "phone",
  "wallet",
  "lock",
  "coin",
  "network",
  "chart",
  "map",
  "folder",
  "warning",
  "question",
  "shield",
  "server",
  "arrow",
  "clock",
  "globe",
  "magnifier",
]);

function parseManifest(value: unknown): Manifest | null {
  if (typeof value !== "string" || value.length > 1_000_000) return null;
  try {
    const raw = JSON.parse(value);
    if (
      ![1, 2].includes(raw?.version) ||
      !localFile.test(raw.audioUrl) ||
      !Array.isArray(raw.scenes) ||
      !raw.scenes.length ||
      raw.scenes.length > 1000
    )
      return null;
    let previous = -1;
    for (const scene of raw.scenes as Scene[]) {
      if (
        typeof scene.id !== "string" ||
        typeof scene.title !== "string" ||
        typeof scene.narration !== "string" ||
        !Number.isFinite(scene.startMs) ||
        !Number.isFinite(scene.endMs) ||
        scene.startMs < previous ||
        scene.endMs <= scene.startMs ||
        !hex.test(scene.background) ||
        (scene.backgroundAccent !== undefined && !hex.test(scene.backgroundAccent)) ||
        (scene.texture !== undefined && !textures.has(scene.texture)) ||
        !cameras.has(scene.camera) ||
        !Array.isArray(scene.elements) ||
        scene.elements.length < 2 ||
        scene.elements.length > 32
      )
        return null;
      for (const element of scene.elements) {
        if (
          !kinds.has(element.type) ||
          !enters.has(element.enter) ||
          !motions.has(element.motion) ||
          !(element.fill === "none" || hex.test(element.fill)) ||
          !(element.stroke === "none" || hex.test(element.stroke)) ||
          !Number.isFinite(element.atMs) ||
          !Number.isFinite(element.durationMs) ||
          !Number.isFinite(element.opacity) ||
          !Number.isFinite(element.strokeWidth) ||
          !Number.isFinite(element.fontSize) ||
          [
            element.x,
            element.y,
            element.width,
            element.height,
            element.rx,
            element.ry,
            element.x1,
            element.y1,
            element.x2,
            element.y2,
          ].some((n) => !Number.isFinite(n))
        )
          return null;
        if (
          element.type === "text" &&
          (typeof element.text !== "string" || element.text.length > 140)
        )
          return null;
        if (
          element.type === "symbol" &&
          (!symbols.has(element.symbol ?? "") ||
            (element.label !== undefined &&
              (typeof element.label !== "string" || element.label.length > 48)))
        )
          return null;
        if (
          element.type === "polygon" &&
          (!Array.isArray(element.points) ||
            element.points.length < 3 ||
            element.points.some(
              (point) => point.length !== 2 || point.some((n) => !Number.isFinite(n)),
            ))
        )
          return null;
      }
      previous = scene.startMs;
    }
    return raw as Manifest;
  } catch {
    return null;
  }
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));
function timeLabel(seconds: number) {
  const total = Math.floor(Math.max(0, seconds));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

const sx = (value: number) => value * 1.6;
const sy = (value: number) => value * 0.9;

function SymbolArtwork({ element }: { element: Element }) {
  const fill = element.fill === "none" ? "#E9E3D3" : element.fill;
  const stroke = element.stroke === "none" ? "#17202B" : element.stroke;
  const common = {
    fill,
    stroke,
    strokeWidth: Math.max(1.5, element.strokeWidth * 1.5),
    strokeLinejoin: "round" as const,
    strokeLinecap: "round" as const,
  };
  const line = {
    fill: "none",
    stroke,
    strokeWidth: Math.max(2.5, element.strokeWidth * 1.7),
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  let artwork: React.ReactNode;
  switch (element.symbol) {
    case "person":
      artwork = (
        <>
          <circle cx="50" cy="24" r="14" {...common} />
          <path d="M25 88c2-30 12-45 25-45s23 15 25 45z" {...common} />
          <path d="M35 57 15 72M65 57l20 15" {...line} />
          <circle cx="45" cy="22" r="2.5" fill={stroke} />
          <circle cx="55" cy="22" r="2.5" fill={stroke} />
          <path d="M44 31q6 5 12 0" {...line} />
        </>
      );
      break;
    case "building":
      artwork = (
        <>
          <path d="M18 88V18h64v70M10 88h80" {...common} />
          {[30, 50, 70].flatMap((x) =>
            [34, 53].map((y) => (
              <rect
                key={`${x}-${y}`}
                x={x - 6}
                y={y - 6}
                width="12"
                height="12"
                rx="2"
                fill={stroke}
                opacity=".8"
              />
            )),
          )}
          <rect x="43" y="68" width="14" height="20" fill={stroke} />
        </>
      );
      break;
    case "document":
      artwork = (
        <>
          <path d="M22 8h42l16 16v68H22z" {...common} />
          <path d="M64 8v18h16M34 43h34M34 56h34M34 69h24" {...line} />
        </>
      );
      break;
    case "screen":
      artwork = (
        <>
          <rect x="10" y="13" width="80" height="57" rx="6" {...common} />
          <path d="M38 88h24M50 70v18" {...line} />
          <path d="m27 54 13-13 10 8 19-21" {...line} />
        </>
      );
      break;
    case "phone":
      artwork = (
        <>
          <rect x="27" y="5" width="46" height="90" rx="10" {...common} />
          <path d="M42 16h16M45 84h10" {...line} />
        </>
      );
      break;
    case "wallet":
      artwork = (
        <>
          <rect x="8" y="24" width="84" height="59" rx="10" {...common} />
          <path d="M13 24 68 9l7 15M63 43h29v24H63a12 12 0 0 1 0-24z" {...line} />
          <circle cx="72" cy="55" r="3" fill={stroke} />
        </>
      );
      break;
    case "lock":
      artwork = (
        <>
          <rect x="17" y="42" width="66" height="49" rx="8" {...common} />
          <path d="M31 42V29a19 19 0 0 1 38 0v13" {...line} />
          <circle cx="50" cy="63" r="6" fill={stroke} />
          <path d="M50 69v10" {...line} />
        </>
      );
      break;
    case "coin":
      artwork = (
        <>
          <circle cx="50" cy="50" r="39" {...common} />
          <circle cx="50" cy="50" r="29" fill="none" stroke={stroke} strokeWidth="3" />
          <path d="M60 34c-5-7-24-6-24 5 0 15 29 5 29 20 0 12-20 13-29 5M50 24v52" {...line} />
        </>
      );
      break;
    case "network":
      artwork = (
        <>
          <path d="M22 24 50 47l28-25M22 24l8 54 20-31 28 31V22M30 78h48" {...line} />
          {[
            [22, 24],
            [78, 22],
            [50, 47],
            [30, 78],
            [78, 78],
          ].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="8" {...common} />
          ))}
        </>
      );
      break;
    case "chart":
      artwork = (
        <>
          <path d="M14 12v74h76" {...line} />
          <path d="m23 68 17-19 15 9 24-33" {...line} />
          <path d="m68 25h11v11" {...line} />
        </>
      );
      break;
    case "map":
      artwork = (
        <>
          <path d="m8 20 27-12 30 12 27-12v72L65 92 35 80 8 92z" {...common} />
          <path d="M35 8v72M65 20v72" {...line} />
          <path
            d="M50 30c-10 0-16 7-16 15 0 12 16 26 16 26s16-14 16-26c0-8-6-15-16-15z"
            fill={stroke}
          />
          <circle cx="50" cy="45" r="5" fill={fill} />
        </>
      );
      break;
    case "folder":
      artwork = <path d="M7 25h35l9 11h42v50H7z" {...common} />;
      break;
    case "warning":
      artwork = (
        <>
          <path d="M50 8 94 88H6z" {...common} />
          <path d="M50 34v28M50 74v2" {...line} />
        </>
      );
      break;
    case "question":
      artwork = (
        <>
          <circle cx="50" cy="50" r="43" {...common} />
          <path d="M34 36c2-20 34-22 35-1 1 17-19 15-19 29M50 78v1" {...line} />
        </>
      );
      break;
    case "shield":
      artwork = (
        <>
          <path
            d="M50 6c13 10 26 12 37 13v28c0 23-14 38-37 47C27 85 13 70 13 47V19c11-1 24-3 37-13z"
            {...common}
          />
          <path d="m29 50 14 14 28-31" {...line} />
        </>
      );
      break;
    case "server":
      artwork = (
        <>
          {[12, 39, 66].map((y) => (
            <g key={y}>
              <rect x="10" y={y} width="80" height="23" rx="5" {...common} />
              <circle cx="24" cy={y + 11.5} r="3" fill={stroke} />
              <path d={`M36 ${y + 11.5}h38`} {...line} />
            </g>
          ))}
        </>
      );
      break;
    case "arrow":
      artwork = <path d="M8 50h72M61 27l23 23-23 23" {...line} />;
      break;
    case "clock":
      artwork = (
        <>
          <circle cx="50" cy="50" r="42" {...common} />
          <path d="M50 24v29l19 12" {...line} />
        </>
      );
      break;
    case "globe":
      artwork = (
        <>
          <circle cx="50" cy="50" r="42" {...common} />
          <path
            d="M8 50h84M50 8c23 22 23 62 0 84M50 8c-23 22-23 62 0 84M15 30h70M15 70h70"
            {...line}
          />
        </>
      );
      break;
    case "magnifier":
      artwork = (
        <>
          <circle cx="42" cy="42" r="29" {...common} />
          <path d="m63 63 27 27" {...line} />
        </>
      );
      break;
    default:
      artwork = <rect x="12" y="12" width="76" height="76" rx="12" {...common} />;
  }
  return (
    <svg
      x={sx(element.x)}
      y={sy(element.y)}
      width={sx(element.width)}
      height={sy(element.height)}
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid meet"
      overflow="visible"
    >
      <g filter="url(#storyboard-shadow)">{artwork}</g>
      {element.label && (
        <text
          x="50"
          y="108"
          textAnchor="middle"
          fill={fill}
          stroke={stroke}
          strokeWidth=".6"
          paintOrder="stroke"
          fontSize="9"
          fontWeight="800"
          fontFamily="Inter, Segoe UI, Arial, sans-serif"
        >
          {element.label}
        </text>
      )}
    </svg>
  );
}

function AnimatedElement({
  element,
  elapsed,
  progress,
}: {
  element: Element;
  elapsed: number;
  progress: number;
}) {
  const enterProgress =
    element.durationMs === 0
      ? elapsed >= element.atMs
        ? 1
        : 0
      : clamp((elapsed - element.atMs) / element.durationMs);
  const smooth = enterProgress * enterProgress * (3 - 2 * enterProgress);
  const drift = progress * 3;
  let dx =
    element.enter === "slide-left"
      ? (1 - smooth) * 10
      : element.enter === "slide-right"
        ? (smooth - 1) * 10
        : 0;
  let dy = element.enter === "rise" ? (1 - smooth) * 8 : 0;
  if (element.motion === "drift-left") dx -= drift;
  if (element.motion === "drift-right") dx += drift;
  if (element.motion === "float") dy += Math.sin(progress * Math.PI * 3) * 1.5;
  const scale =
    (element.enter === "scale" ? 0.7 + smooth * 0.3 : 1) *
    (element.motion === "pulse" ? 1 + Math.sin(progress * Math.PI * 4) * 0.035 : 1);
  const rotation = element.motion === "rotate" ? progress * 15 : 0;
  const cx = sx(element.type === "ellipse" ? element.x : element.x + element.width / 2);
  const cy = sy(element.type === "ellipse" ? element.y : element.y + element.height / 2);
  const transform = `translate(${dx} ${dy}) translate(${cx} ${cy}) rotate(${rotation}) scale(${scale}) translate(${-cx} ${-cy})`;
  const common = { fill: element.fill, stroke: element.stroke, strokeWidth: element.strokeWidth };
  const draw = element.enter === "draw" && element.type === "line";
  return (
    <g opacity={element.opacity * smooth} transform={transform}>
      {element.type === "rect" && (
        <rect
          x={sx(element.x)}
          y={sy(element.y)}
          width={sx(element.width)}
          height={sy(element.height)}
          rx={Math.min(sx(element.rx), sy(element.ry || element.rx))}
          {...common}
        />
      )}
      {element.type === "ellipse" && (
        <ellipse
          cx={sx(element.x)}
          cy={sy(element.y)}
          rx={sx(element.rx)}
          ry={sy(element.ry)}
          {...common}
        />
      )}
      {element.type === "line" && (
        <line
          x1={sx(element.x1)}
          y1={sy(element.y1)}
          x2={sx(element.x2)}
          y2={sy(element.y2)}
          {...common}
          pathLength={draw ? 1 : undefined}
          strokeDasharray={draw ? 1 : undefined}
          strokeDashoffset={draw ? 1 - smooth : undefined}
        />
      )}
      {element.type === "polygon" && (
        <polygon
          points={element.points?.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ")}
          {...common}
        />
      )}
      {element.type === "text" && (
        <text
          x={sx(element.x)}
          y={sy(element.y)}
          fill={element.fill}
          stroke={element.stroke === "none" ? undefined : element.stroke}
          strokeWidth={element.stroke === "none" ? undefined : Math.min(1.5, element.strokeWidth)}
          paintOrder="stroke"
          textAnchor={element.textAnchor ?? "start"}
          fontSize={element.fontSize * 0.9}
          fontFamily="Inter, Segoe UI, Arial, sans-serif"
          fontWeight={element.fontWeight ?? 700}
        >
          {element.text}
        </text>
      )}
      {element.type === "symbol" && <SymbolArtwork element={element} />}
    </g>
  );
}

export function StoryboardPlayer({ value }: { value: unknown }) {
  const { language } = useAppPreferences();
  const t = (source: string) => translate(source, language);
  const manifest = useMemo(() => parseManifest(value), [value]);
  const audioRef = useRef<HTMLAudioElement>(null);
  const rafRef = useRef<number>(0);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    setTime(0);
    setPlaying(false);
    if (audioRef.current) audioRef.current.pause();
  }, [manifest]);
  useEffect(() => {
    if (!playing) return;
    const tick = () => {
      if (audioRef.current) setTime(audioRef.current.currentTime);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing]);

  if (!manifest)
    return (
      <p className="text-sm text-muted-foreground">{t("Prévia do storyboard indisponível.")}</p>
    );
  const maxTime = duration || manifest.scenes[manifest.scenes.length - 1].endMs / 1000;
  const currentMs = time * 1000;
  const index = Math.max(
    0,
    manifest.scenes.reduce((last, candidate, i) => (candidate.startMs <= currentMs ? i : last), -1),
  );
  const scene = manifest.scenes[index];
  const progress = clamp((currentMs - scene.startMs) / (scene.endMs - scene.startMs));
  const elapsed = Math.max(0, currentMs - scene.startMs);
  const camera =
    scene.camera === "push-in"
      ? `translate(80 45) scale(${1 + progress * 0.06}) translate(-80 -45)`
      : scene.camera === "pull-back"
        ? `translate(80 45) scale(${1.06 - progress * 0.06}) translate(-80 -45)`
        : scene.camera === "pan-left"
          ? `translate(${-progress * 5} 0) translate(80 45) scale(1.04) translate(-80 -45)`
          : scene.camera === "pan-right"
            ? `translate(${progress * 5 - 5} 0) translate(80 45) scale(1.04) translate(-80 -45)`
            : undefined;

  const toggle = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      try {
        await audio.play();
      } catch {
        setPlaying(false);
      }
    } else audio.pause();
  };

  return (
    <div className="w-full max-w-5xl overflow-hidden rounded-xl border border-border bg-[#121921] shadow-xl">
      <audio
        ref={audioRef}
        src={manifest.audioUrl}
        preload="metadata"
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onSeeked={(event) => setTime(event.currentTarget.currentTime)}
      />
      <div
        className="relative aspect-video overflow-hidden"
        style={{ background: scene.background }}
        aria-label={t("Prévia animada do storyboard")}
      >
        <svg
          key={scene.id}
          viewBox="0 0 160 90"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full"
          style={{ animation: "storyboard-appear .3s ease-out" }}
          role="img"
          aria-label={scene.title}
        >
          <defs>
            <linearGradient id="storyboard-bg" x1="0" y1="0" x2="1" y2="1">
              <stop stopColor={scene.background} />
              <stop offset="1" stopColor={scene.backgroundAccent ?? scene.background} />
            </linearGradient>
            <filter id="storyboard-shadow" x="-30%" y="-30%" width="160%" height="170%">
              <feDropShadow
                dx="0"
                dy="3"
                stdDeviation="3"
                floodColor="#000000"
                floodOpacity=".36"
              />
            </filter>
            <filter id="storyboard-grain">
              <feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="2" seed="8" />
              <feColorMatrix type="saturate" values="0" />
              <feComponentTransfer>
                <feFuncA type="table" tableValues="0 .11" />
              </feComponentTransfer>
            </filter>
            <pattern id="storyboard-grid" width="12" height="12" patternUnits="userSpaceOnUse">
              <path
                d="M12 0H0V12"
                fill="none"
                stroke="#ffffff"
                strokeOpacity=".08"
                strokeWidth=".5"
              />
            </pattern>
            <radialGradient id="storyboard-rays">
              <stop stopColor="#ffffff" stopOpacity=".13" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="160" height="90" fill="url(#storyboard-bg)" />
          {scene.texture === "grid" && (
            <rect width="160" height="90" fill="url(#storyboard-grid)" />
          )}
          {scene.texture === "grain" && (
            <rect width="160" height="90" filter="url(#storyboard-grain)" opacity=".65" />
          )}
          {scene.texture === "rays" && (
            <rect width="160" height="90" fill="url(#storyboard-rays)" />
          )}
          <g transform={camera}>
            {scene.elements.map((element, i) => (
              <AnimatedElement key={i} element={element} elapsed={elapsed} progress={progress} />
            ))}
          </g>
        </svg>
        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 to-transparent px-5 pb-4 pt-12 text-white">
          <p className="text-xs uppercase tracking-widest opacity-75">
            {t("Cena")} {index + 1} / {manifest.scenes.length} · {scene.title}
          </p>
          <p className="mt-1 max-w-3xl text-sm md:text-base">{scene.narration}</p>
        </div>
      </div>
      <div className="flex items-center gap-3 bg-card px-3 py-3 text-foreground">
        <button
          type="button"
          onClick={toggle}
          className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"
          aria-label={playing ? t("Pausar prévia") : t("Reproduzir prévia")}
        >
          {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        </button>
        <span className="min-w-11 text-xs tabular-nums">{timeLabel(time)}</span>
        <input
          type="range"
          min={0}
          max={maxTime}
          step={0.01}
          value={Math.min(time, maxTime)}
          aria-label={t("Posição da prévia")}
          className="min-w-0 flex-1 accent-primary"
          onChange={(event) => {
            const next = Number(event.target.value);
            if (audioRef.current) audioRef.current.currentTime = next;
            setTime(next);
          }}
        />
        <span className="min-w-11 text-right text-xs tabular-nums">{timeLabel(maxTime)}</span>
      </div>
      <style>{`@keyframes storyboard-appear { from { opacity: .1; filter: blur(4px); } to { opacity: 1; filter: blur(0); } }`}</style>
    </div>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- test-only parser surface
export const __storyboardPlayerTest = { parseManifest };
