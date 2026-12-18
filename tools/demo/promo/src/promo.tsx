import { TransitionSeries, linearTiming } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import type { CSSProperties, ReactNode } from "react";
import {
  AbsoluteFill, Audio, Composition, Easing, Img, OffthreadVideo, Sequence, continueRender, delayRender, interpolate, spring, staticFile,
  useCurrentFrame, useVideoConfig,
} from "remotion";
import clips from "../clips.json";

const FPS = 30;
const FADE = 12;
const INK = "#1f2426";
const NIGHT = "#2b2838";
const CREAM = "#f3efe6";
const YELLOW = "#ffe14a";
const ORANGE = "#ffb066";
const PINK = "#ff94c8";
const GREEN = "#80dc90";

const fonts = delayRender("fontes do app");
Promise.all(
  [["Fredoka", "fredoka-600.woff2", "600"], ["Fredoka", "fredoka-500.woff2", "500"], ["Patrick Hand", "patrick-hand-400.woff2", "400"]].map(
    async ([family, file, weight]) => document.fonts.add(await new FontFace(family!, `url(${staticFile(file!)})`, { weight }).load()),
  ),
).then(() => continueRender(fonts));

type Name = keyof typeof clips;
const frames = (name: Name) => Math.round(clips[name][1]! * FPS);
/** Ponto da tela gravada (1920 × 1080) que fica no meio, e o zoom nele. */
type View = { x: number; y: number; zoom: number };

/** A câmera: anda de uma vista à outra sem nunca mostrar fora da gravação. */
function Camera({ from, to, over, delay = 0, children }: { from: View; to: View; over: number; delay?: number; children: ReactNode }) {
  const frame = useCurrentFrame();
  const t = interpolate(frame, [delay, delay + over], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) });
  const zoom = from.zoom * (to.zoom / from.zoom) ** t;
  const keep = (value: number, size: number) => Math.min(size - size / 2 / zoom, Math.max(size / 2 / zoom, value));
  const x = keep(from.x + (to.x - from.x) * t, 1920);
  const y = keep(from.y + (to.y - from.y) * t, 1080);
  return (
    <AbsoluteFill style={{ overflow: "hidden", background: NIGHT }}>
      <AbsoluteFill style={{ transformOrigin: "0 0", transform: `translate(${960 - x * zoom}px, ${540 - y * zoom}px) scale(${zoom})` }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
}

function Clip({ name }: { name: Name }) {
  return <OffthreadVideo src={staticFile(`${name}.mp4`)} volume={0.5} style={{ width: 1920, height: 1080 }} />;
}

/** Tomadas em sequência, uma logo depois da outra, dentro da mesma câmera. */
function Cuts({ names }: { names: Name[] }) {
  let at = 0;
  return names.map((name, i) => {
    const from = at;
    at += frames(name);
    return (
      <Sequence key={name} from={from} durationInFrames={i === names.length - 1 ? undefined : frames(name)}>
        <Clip name={name} />
      </Sequence>
    );
  });
}

/** Um bilhete colado, como os botões do app: entra girando de leve e assenta. */
function Note({ color, tilt, delay = 6, style, children }: { color: string; tilt: number; delay?: number; style: CSSProperties; children: ReactNode }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame: frame - delay, fps, config: { damping: 15, stiffness: 130, mass: 0.8 } });
  return (
    <div
      style={{
        position: "absolute", opacity: Math.min(1, enter * 1.6), filter: "drop-shadow(0 14px 18px rgba(0,0,0,.38))",
        transform: `translateY(${(1 - enter) * 70}px) rotate(${tilt + (1 - enter) * 7}deg)`, ...style,
      }}
    >
      <div style={{ background: color, color: INK, clipPath: "polygon(0 0, 100% 0, 100% calc(100% - 34px), calc(100% - 34px) 100%, 0 100%)", padding: "30px 60px 34px 40px" }}>
        {children}
      </div>
      <div style={{ position: "absolute", right: 0, bottom: 0, width: 34, height: 34, background: "rgba(0,0,0,.28)", clipPath: "polygon(0 0, 100% 0, 0 100%)" }} />
    </div>
  );
}

function Caption({ title, sub, ...note }: { title: string; sub: string; color: string; tilt: number; delay?: number; style: CSSProperties }) {
  return (
    <Note {...note}>
      <div style={{ font: "600 68px/1.08 Fredoka", whiteSpace: "pre-line" }}>{title}</div>
      <div style={{ font: "400 42px/1.2 'Patrick Hand'", marginTop: 12, whiteSpace: "pre-line" }}>{sub}</div>
    </Note>
  );
}

/** O nome de cada IA, quando o robô dela chega. */
function Arrivals() {
  const at = [14, frames("claude") + 8, frames("claude") + frames("codex") + 10];
  return ["Claude", "Codex", "Gemini"].map((name, i) => (
    <Note key={name} color={[ORANGE, CREAM, "#8ab8ff"][i]!} tilt={[-2, 1.5, -1][i]!} delay={at[i]} style={{ right: 130, top: 200 + i * 165 }}>
      <div style={{ font: "600 60px/1 Fredoka", width: 250 }}>{name}</div>
    </Note>
  ));
}

function Brand({ sub, small }: { sub: string; small?: string }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const rise = (delay: number): CSSProperties => {
    const t = spring({ frame: frame - delay, fps, config: { damping: 200 }, durationInFrames: 24 });
    return { opacity: t, transform: `translateY(${(1 - t) * 34}px)` };
  };
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", color: CREAM, textAlign: "center" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 40, ...rise(2) }}>
        <Img src={staticFile("logo.svg")} style={{ width: 170, height: 170 }} />
        <div style={{ font: "600 168px/1 Fredoka" }}>WorkForces</div>
      </div>
      <div style={{ font: "500 60px/1.25 Fredoka", marginTop: 40, ...rise(10) }}>{sub}</div>
      {small && <div style={{ font: "400 46px/1.3 'Patrick Hand'", marginTop: 30, color: YELLOW, ...rise(18) }}>{small}</div>}
    </AbsoluteFill>
  );
}

const OFFICE: View = { x: 960, y: 540, zoom: 1 };
const DESK: View = { x: 400, y: 400, zoom: 2.5 };
const PANEL: View = { x: 1530, y: 760, zoom: 1.75 };
const END = 72;

const scenes: { length: number; view: ReactNode }[] = [
  {
    length: frames("office"),
    view: (
      <>
        <Camera from={{ x: 620, y: 420, zoom: 1.35 }} to={{ x: 700, y: 440, zoom: 1.15 }} over={frames("office") + FADE}><Clip name="office" /></Camera>
        <AbsoluteFill style={{ background: "rgba(31,30,42,.66)" }} />
        <Brand sub="An office for your team and its AI agents" />
      </>
    ),
  },
  {
    length: frames("claude") + frames("codex") + frames("gemini"),
    view: (
      <>
        <Camera from={{ x: 420, y: 420, zoom: 2.1 }} to={DESK} over={95}><Cuts names={["claude", "codex", "gemini"]} /></Camera>
        <Caption title="Call your agents" sub="Each one gets a robot by your desk" color={YELLOW} tilt={-2} style={{ left: 110, bottom: 90 }} />
        <Arrivals />
      </>
    ),
  },
  {
    length: frames("ask") + frames("answer"),
    view: (
      <>
        <Camera from={{ x: 1300, y: 640, zoom: 1.2 }} to={PANEL} over={38}><Cuts names={["ask", "answer"]} /></Camera>
        <Caption title={"Talk to them\nright there"} sub="The real terminal, live" color={ORANGE} tilt={-3} style={{ left: 70, top: 110 }} />
      </>
    ),
  },
  {
    length: frames("walk") + frames("watch"),
    view: (
      <>
        <Camera from={{ x: 560, y: 400, zoom: 1.7 }} to={PANEL} over={34} delay={20}><Cuts names={["walk", "watch"]} /></Camera>
        <Caption title={"Watch a\nteammate"} sub="Secrets stay masked" color={PINK} tilt={2} delay={44} style={{ left: 70, top: 110 }} />
      </>
    ),
  },
  {
    length: frames("chat"),
    view: (
      <>
        <Camera from={{ x: 560, y: 600, zoom: 1.35 }} to={{ x: 480, y: 640, zoom: 1.6 }} over={frames("chat") + FADE}><Clip name="chat" /></Camera>
        <Caption title="Work side by side" sub="Chat and react, wherever you are" color={GREEN} tilt={-2} style={{ right: 100, top: 110 }} />
      </>
    ),
  },
  {
    length: END,
    view: (
      <AbsoluteFill style={{ background: NIGHT }}>
        <Brand sub="Free and open source, for Windows and Linux" small="github.com/VitorHRFranco/WorkForces" />
      </AbsoluteFill>
    ),
  },
];

// Cada cena ganha o tempo da transição, para a tomada tocar inteira.
const TOTAL = scenes.reduce((sum, scene) => sum + scene.length, 0);

function Promo() {
  return (
    <AbsoluteFill style={{ background: NIGHT }}>
      <TransitionSeries>
        {scenes.flatMap(({ length, view }, i) => [
          <TransitionSeries.Sequence key={i} durationInFrames={length + (i < scenes.length - 1 ? FADE : 0)}>{view}</TransitionSeries.Sequence>,
          ...(i < scenes.length - 1 ? [<TransitionSeries.Transition key={`t${i}`} presentation={fade()} timing={linearTiming({ durationInFrames: FADE })} />] : []),
        ])}
      </TransitionSeries>
      <Audio
        src={staticFile("music.mp3")}
        volume={(frame) => 0.8 * interpolate(frame, [0, 12, TOTAL - 50, TOTAL - 2], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })}
      />
    </AbsoluteFill>
  );
}

export function Root() {
  return <Composition id="Promo" component={Promo} durationInFrames={TOTAL} fps={FPS} width={1920} height={1080} />;
}
