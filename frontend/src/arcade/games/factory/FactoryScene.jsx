import { useLayoutEffect, useRef, useState } from 'react';
import robotImage from '../../assets/mascot/robot.webp';
import faceCalm from '../../assets/mascot/face-calm.webp';
import faceBlink from '../../assets/mascot/face-blink.webp';
import faceOff from '../../assets/mascot/face-off.webp';
import { FACTORY_KIT_STATUS, ScenePartIcon, SceneRobot } from './FactoryArt';
import { FACTORY_PARTS, FACTORY_STATIONS, partStatus } from './rules';
import { robotIdentity } from './sceneGeometry';

/*
  The Robo Factory scene (approved wireframes): one continuous path from the start hatch through
  four station arches to the shipping gate. It is a picture (hidden from screen readers, who get
  the same information from the order list, the part docks and the status region) and scales as a
  whole to the screen. Robots glide along the path with the Web Animations API, so nothing
  re-renders per frame; with reduced motion they jump between stations.
*/
const SIGN_PART = { chassis: ['chassis', 'wheels'], shell: ['shell', 'green'], antenna: ['antenna', 'ball'], face: ['face', 'happy'] };
const MASCOT_RATIO = 864 / 636;

function archPath(x, y, width, height) {
  const top = y - height, r = Math.min(34, width / 4), L = x - width / 2, R = x + width / 2;
  return `M ${L} ${y} L ${L} ${top + r} Q ${L} ${top} ${L + r} ${top} L ${R - r} ${top} Q ${R} ${top} ${R} ${top + r} L ${R} ${y}`;
}

/* Quiet circuit traces behind the scene (fixed pattern, decoration only). */
function Circuits({ width, height }) {
  let seed = width === 1200 ? 7 : 3;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const traces = Array.from({ length: width === 1200 ? 14 : 8 }, () => {
    const x = rnd() * width, y = rnd() * height * 0.42, l = 30 + rnd() * (width / 10);
    return `M ${Math.round(x)} ${Math.round(y)} h ${Math.round(l)} l 16 16 h ${Math.round(l / 2)}`;
  });
  return <g className="rf-circuits">{traces.map((d) => <path key={d} d={d} />)}</g>;
}

function Track({ layout, trails }) {
  const { d, track, chevronGap, samples, length } = layout;
  const sorted = [...trails].sort((a, b) => a.len - b.len);
  const k = track / 34;
  const chevrons = [];
  for (let L = chevronGap / 2; L < length - 10; L += chevronGap) {
    const p = samples.find((q) => q.len >= L);
    const owner = sorted.find((trail) => L <= trail.len);
    chevrons.push(
      <path key={L} className={owner ? `rf-chevron rf-chevron--lit rf-id-${owner.identity}` : 'rf-chevron'}
        d={`M ${-5 * k} ${-8 * k} L ${4 * k} 0 L ${-5 * k} ${8 * k}`} strokeWidth={3.4 * k}
        transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${p.angle.toFixed(1)})`} />,
    );
  }
  return (
    <g className="rf-track">
      <path className="rf-track__shadow" d={d} strokeWidth={track + 16} transform="translate(0 6)" />
      <path className="rf-track__rail" d={d} strokeWidth={track + 10} />
      <path className="rf-track__bed" d={d} strokeWidth={track} />
      {/* The lit trail behind each robot: how far it has come. */}
      {trails.map((trail) => (
        <g key={trail.id} className={`rf-trail rf-id-${trail.identity}`}>
          <path className="rf-trail__glow" d={d} strokeWidth={track + 14} strokeDasharray={`${trail.len.toFixed(1)} ${length + 40}`} />
          <path className="rf-trail__core" d={d} strokeWidth={track - 6} strokeDasharray={`${trail.len.toFixed(1)} ${length + 40}`} />
        </g>
      ))}
      {chevrons}
    </g>
  );
}

function Hatch({ layout }) {
  const { x, y, width, height } = layout.hatch;
  const slats = Array.from({ length: 5 }, (_, i) => y + 14 + i * (height - 28) / 4);
  const ax = x + width / 2, ay = y + height * (layout.kind === 'wave' ? 0.2 : 0.42), s = width * 0.18;
  const dir = layout.rtl ? -1 : 1;
  return (
    <g className="rf-hatch">
      <rect className="rf-hatch__door" x={x} y={y} width={width} height={height} rx={width * 0.28} />
      {slats.map((sy) => <line key={sy} className="rf-hatch__slat" x1={x + 8} y1={sy} x2={x + width - 8} y2={sy} />)}
      <path className="rf-hatch__arrow" d={`M ${ax - dir * s * 0.6} ${ay - s} l ${dir * s * 1.2} ${s} l ${-dir * s * 1.2} ${s}`} />
    </g>
  );
}

function Gate({ layout, result, points, seq }) {
  const { x, base, width, height, stroke } = layout.gate;
  const top = base - height, cx = x + width / 2, lampY = top + stroke + 20, lampR = Math.min(14, width / 5);
  const cells = Math.floor((width - stroke) / 12);
  return (
    <g className="rf-gate" data-result={result}>
      <rect className="rf-gate__light" x={x} y={top + 4} width={width} height={height - 4} rx={18} />
      <path className="rf-gate__frame" d={`M ${x} ${base} L ${x} ${top + 18} Q ${x} ${top} ${x + 18} ${top} L ${x + width - 18} ${top} Q ${x + width} ${top} ${x + width} ${top + 18} L ${x + width} ${base}`} strokeWidth={stroke} />
      {Array.from({ length: cells }, (_, i) => (
        <rect key={i} className={i % 2 ? 'rf-gate__check rf-gate__check--lit' : 'rf-gate__check'} x={x + stroke / 2 + 2 + i * 12} y={top + stroke / 2 + 2} width={6} height={6} />
      ))}
      <g key={seq} className="rf-gate__lamp">
        <circle cx={cx} cy={lampY} r={lampR} />
        {result === 'wrong'
          ? <path d={`M ${cx - lampR * 0.4} ${lampY - lampR * 0.4} l ${lampR * 0.8} ${lampR * 0.8} M ${cx + lampR * 0.4} ${lampY - lampR * 0.4} l ${-lampR * 0.8} ${lampR * 0.8}`} />
          : <path d={`M ${cx - lampR * 0.43} ${lampY} l ${lampR * 0.29} ${lampR * 0.29} l ${lampR * 0.57} ${-lampR * 0.64}`} />}
      </g>
      {points > 0 && <text key={`pop-${seq}`} className="rf-gate__pop" x={layout.pop.x} y={layout.pop.y} textAnchor="middle">+{points}</text>}
    </g>
  );
}

function Arch({ layout, index, robot, levelId, timed, running, timeLeft, stepped, stepKey, t }) {
  const station = FACTORY_STATIONS[index];
  const [x, y] = layout.nodes[index];
  const { width, height, stroke, label, ring, ringStroke } = layout.arch;
  const sign = layout.signBox(index);
  const live = Boolean(robot);
  const identity = live ? robotIdentity(levelId, robot.id) : null;
  const top = y - height, L = x - width / 2, R = x + width / 2;
  const iconW = sign.height * 0.78, iconH = sign.height * 0.64;
  const rtl = layout.rtl;
  const iconX = rtl ? sign.x + sign.width - sign.height * 0.28 - iconW : sign.x + sign.height * 0.28;
  const labelX = rtl ? sign.x + sign.width - sign.height * 1.2 : sign.x + sign.height * 1.2;
  const ringX = rtl ? sign.x - sign.height * 0.62 : sign.x + sign.width + sign.height * 0.62;
  const circumference = 2 * Math.PI * ring;
  return (
    <g className={`rf-arch${live ? ` rf-id-${identity}` : ''}`} data-live={live} data-station={station}>
      {live && <path className="rf-arch__glow" d={archPath(x, y, width, height)} strokeWidth={stroke + 14} />}
      <path className="rf-arch__frame" d={archPath(x, y, width, height)} strokeWidth={stroke} />
      <path className="rf-arch__shine" d={`M ${L + stroke / 2 + 3} ${y} L ${L + stroke / 2 + 3} ${top + 36}`} />
      <rect className="rf-arch__foot" x={L - stroke / 2 - 4} y={y - 8} width={stroke + 8} height={stroke * 0.9} rx={4} />
      <rect className="rf-arch__foot" x={R - stroke / 2 - 4} y={y - 8} width={stroke + 8} height={stroke * 0.9} rx={4} />
      <rect className="rf-arch__sign" x={sign.x} y={sign.y} width={sign.width} height={sign.height} rx={sign.height / 2} />
      <ScenePartIcon className="rf-arch__icon" station={SIGN_PART[station][0]} option={SIGN_PART[station][1]} x={iconX} y={top - iconH / 2} width={iconW} height={iconH} />
      <text className="rf-arch__label" x={labelX} y={top + label * 0.36} fontSize={label} textAnchor={rtl ? 'end' : 'start'}>{t(FACTORY_PARTS[station].name)}</text>
      {live && timed && (
        <g className="rf-ring">
          <circle className="rf-ring__track" cx={ringX} cy={top} r={ring} strokeWidth={ringStroke} />
          <circle key={stepKey} className="rf-ring__time" cx={ringX} cy={top} r={ring} strokeWidth={ringStroke}
            strokeDasharray={`${circumference.toFixed(1)} ${circumference.toFixed(1)}`} transform={`rotate(-90 ${ringX} ${top})`}
            data-stepped={stepped || undefined} data-running={running}
            style={stepped ? { strokeDashoffset: circumference * (1 - timeLeft) } : { '--rf-c': `${circumference.toFixed(1)}px` }} />
        </g>
      )}
    </g>
  );
}

/* A robot's order tag: its number, then the four parts with where the robot is with each. */
function OrderTag({ layout, robot, identity }) {
  const { cell, top } = layout.tag;
  const pad = cell * 0.18, badge = cell * 0.62;
  const width = badge * 2 + pad * 3 + 4 * cell + 3 * pad * 0.6, height = cell + pad * 2;
  const x = -width / 2, rtl = layout.rtl;
  const badgeX = rtl ? x + width - pad - badge : x + pad + badge;
  return (
    <g className={`rf-tag rf-id-${identity}`}>
      <line className="rf-tag__tether" x1={0} y1={top - cell * 0.55} x2={0} y2={top} />
      <rect className="rf-tag__card" x={x} y={top} width={width} height={height} rx={height * 0.3} />
      <circle className="rf-tag__badge" cx={badgeX} cy={top + height / 2} r={badge} />
      <text className="rf-tag__number" x={badgeX} y={top + height / 2 + badge * 0.42} fontSize={badge * 1.15} textAnchor="middle">{robot.id + 1}</text>
      {FACTORY_STATIONS.map((station, i) => {
        const status = partStatus(robot, station);
        const offset = pad * 2 + badge * 2 + i * (cell + pad * 0.6);
        const cx0 = rtl ? x + width - offset - cell : x + offset, cy0 = top + pad;
        const markX = rtl ? cx0 + 2 : cx0 + cell - 2, markY = cy0 + 2, mr = cell * 0.2;
        return (
          <g key={station} className="rf-tag__part" data-status={status}>
            <rect className="rf-tag__cell" x={cx0} y={cy0} width={cell} height={cell} rx={cell * 0.22} />
            <ScenePartIcon className="rf-tag__icon" station={station} option={robot.order[station]} x={cx0 + cell * 0.1} y={cy0 + cell * 0.14} width={cell * 0.8} height={cell * 0.72} />
            {status === 'ok' && (
              <g className="rf-tag__mark rf-tag__mark--ok"><circle cx={markX} cy={markY} r={mr} /><path d={`M ${markX - mr * 0.5} ${markY} l ${mr * 0.35} ${mr * 0.35} l ${mr * 0.6} ${-mr * 0.65}`} /></g>
            )}
            {(status === 'swap' || status === 'wrong' || status === 'missed') && (
              <g className="rf-tag__mark rf-tag__mark--bad"><circle cx={markX} cy={markY} r={mr} /><path d={`M ${markX - mr * 0.42} ${markY - mr * 0.42} l ${mr * 0.84} ${mr * 0.84} M ${markX + mr * 0.42} ${markY - mr * 0.42} l ${-mr * 0.84} ${mr * 0.84}`} /></g>
            )}
          </g>
        );
      })}
    </g>
  );
}

/* A robot on the belt (with its tag), gliding along the path to its station when it moves. */
function MovingRobot({ layout, robot, levelId, moveMs, reduceMotion, enter }) {
  const ref = useRef(null);
  const previous = useRef(enter ? null : robot.pos);
  const [x, y] = layout.nodes[robot.pos];
  const identity = robotIdentity(levelId, robot.id);
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = robot.pos;
    if (reduceMotion || !ref.current?.animate || from === robot.pos) return undefined;
    const fromLen = from === null ? 0 : layout.nodeLengths[from];
    const frames = layout.route(fromLen, layout.nodeLengths[robot.pos], 16).map((p) => ({ transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)` }));
    const animation = ref.current.animate(frames, { duration: moveMs, easing: 'cubic-bezier(.42, 0, .25, 1)' });
    return () => animation.cancel();
  }, [robot.pos]); // eslint-disable-line react-hooks/exhaustive-deps -- animate once per move
  return (
    <g ref={ref} className={`rf-bot rf-id-${identity}`} data-pos={robot.pos} data-robot={robot.id + 1} transform={`translate(${x} ${y})`}>
      <SceneRobot parts={robot.fitted} cx={0} baseY={layout.robot.base} height={layout.robot.height} />
      <OrderTag layout={layout} robot={robot} identity={identity} />
    </g>
  );
}

/* A robot that has just shipped rolls on through the gate and out of the factory. */
function LeavingRobot({ layout, robot, moveMs }) {
  const ref = useRef(null);
  const from = layout.nodeLengths[FACTORY_STATIONS.length - 1];
  const [x, y] = layout.nodes[FACTORY_STATIONS.length - 1];
  useLayoutEffect(() => {
    if (!ref.current?.animate) return undefined;
    const points = layout.route(from, layout.length, 10);
    const frames = points.map((p, i) => ({ transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`, opacity: i < points.length - 3 ? 1 : 1 - (i - points.length + 4) / 3 }));
    const animation = ref.current.animate(frames, { duration: moveMs * 1.6, easing: 'ease-in', fill: 'forwards' });
    return () => animation.cancel();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- runs once
  return (
    <g ref={ref} className="rf-bot rf-bot--leaving" transform={`translate(${x} ${y})`}>
      <SceneRobot parts={robot.fitted} cx={0} baseY={layout.robot.base} height={layout.robot.height} />
    </g>
  );
}

function NextUp({ layout, robots, t }) {
  const { next, rtl } = layout;
  if (next.kind === 'cards') {
    return (
      <g className="rf-next">
        {robots.map((robot, i) => {
          const y = next.y - i * next.gap;
          const badgeX = rtl ? next.x + 3 : next.x + next.width - 3;
          return (
            <g key={robot.id} className="rf-next__card">
              <rect className="rf-next__frame" x={next.x} y={y} width={next.width} height={next.height} rx={9} />
              <SceneRobot parts={robot.order} cx={next.x + next.width / 2} baseY={y + next.height - 3} height={next.height - 10} />
              <circle className="rf-next__badge" cx={badgeX} cy={y + 3} r={8.5} />
              <text className="rf-next__number" x={badgeX} y={y + 7} textAnchor="middle">{robot.id + 1}</text>
            </g>
          );
        })}
      </g>
    );
  }
  const width = next.cell * 4.6 + 38, height = next.cell + 10;
  return (
    <g className="rf-next">
      <text className="rf-next__label" x={next.label[0]} y={next.label[1]} textAnchor={rtl ? 'end' : 'start'}>{t('التالي', 'Next')}</text>
      {robots.map((robot, i) => {
        const y = next.y + i * next.gap;
        const x = rtl ? next.x - width : next.x;
        const badgeX = rtl ? x + width - 17 : x + 17;
        return (
          <g key={robot.id} className="rf-next__tag">
            <rect className="rf-next__frame" x={x} y={y} width={width} height={height} rx={height / 2} />
            <circle className="rf-next__badge" cx={badgeX} cy={y + height / 2} r={11} />
            <text className="rf-next__number" x={badgeX} y={y + height / 2 + 4.5} textAnchor="middle">{robot.id + 1}</text>
            {FACTORY_STATIONS.map((station, j) => {
              const offset = 34 + j * next.cell * 1.12;
              return <ScenePartIcon key={station} className="rf-next__icon" station={station} option={robot.order[station]} x={rtl ? x + width - offset - next.cell : x + offset} y={y + 5} width={next.cell} height={next.cell * 0.9} />;
            })}
          </g>
        );
      })}
    </g>
  );
}

/* The approved mascot (its own layers, never redrawn or mirrored), sitting on the shipping gate. */
function SceneMascot({ layout, face, reaction, reduceMotion, speech }) {
  const hopRef = useRef(null);
  const textRef = useRef(null);
  const [textWidth, setTextWidth] = useState(0);
  const { x, y, width } = layout.mascot;
  const height = width * MASCOT_RATIO;
  useLayoutEffect(() => {
    if (!reaction || reduceMotion || !hopRef.current?.animate) return undefined;
    const lift = reaction.kind === 'blink' ? -width * 0.22 : -width * 0.1;
    const animation = hopRef.current.animate([{ transform: 'translateY(0)' }, { transform: `translateY(${lift}px)` }, { transform: 'translateY(0)' }], { duration: 420, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    return () => animation.cancel();
  }, [reaction?.key]); // eslint-disable-line react-hooks/exhaustive-deps -- once per reaction
  useLayoutEffect(() => { setTextWidth(speech && textRef.current ? textRef.current.getComputedTextLength() : 0); }, [speech?.text]);
  const b = layout.bubble;
  let bubble = null;
  if (speech) {
    const w = textWidth + b.height * 0.9, h = b.height, rtl = layout.rtl;
    // Wave: the bubble opens beside the mascot, towards the reading start. U: it floats inside the empty last arch.
    const bx = b.edge !== undefined ? (rtl ? b.edge : b.edge - w) : (rtl ? b.start - w : b.start);
    const tailX = b.edge !== undefined ? (rtl ? bx : bx + w) : (rtl ? bx + w : bx);
    const tailDir = (b.edge !== undefined ? !rtl : rtl) ? 1 : -1;
    bubble = (
      <g className="rf-bubble" aria-hidden="true">
        <rect className="rf-bubble__box" x={bx} y={b.y} width={w} height={h} rx={h / 2} />
        <path className="rf-bubble__box" d={`M ${tailX - tailDir * 4} ${b.y + h / 2 - 7} l ${tailDir * 14} 7 l ${-tailDir * 14} 7 z`} />
        <text ref={textRef} className="rf-bubble__text" x={bx + w / 2} y={b.y + h / 2 + b.text * 0.36} fontSize={b.text} textAnchor="middle">{speech.text}</text>
      </g>
    );
  } else {
    bubble = <text ref={textRef} className="rf-bubble__text" x={-999} y={-999} fontSize={b.text} visibility="hidden" />;
  }
  return (
    <>
      <g className="rf-mascot" data-face={face} transform={`translate(${x} ${y})`}>
        <g ref={hopRef}>
          <ellipse className="rf-mascot__shadow" cx={width / 2} cy={height} rx={width * 0.38} ry={width * 0.06} />
          <image href={robotImage} width={width} height={height} />
          <image href={faceCalm} x={width * 0.24843} y={height * 0.23148} width={width * 0.55189} height={height * 0.32292} opacity={face === 'calm' ? 1 : 0} />
          <image href={faceBlink} x={width * 0.24843} y={height * 0.23148} width={width * 0.55189} height={height * 0.32292} opacity={face === 'blink' ? 1 : 0} />
          <image href={faceOff} x={width * 0.24843} y={height * 0.23148} width={width * 0.55189} height={height * 0.32292} opacity={face === 'off' ? 1 : 0} />
        </g>
      </g>
      {bubble}
    </>
  );
}

export default function FactoryScene({ layout, state, levelId, timed, running, timeLeft, stepped, durationMs, moveMs, reduceMotion, lastShip, gateResult, face, reaction, speech, t }) {
  const onBelt = state.robots.filter((robot) => robot.pos !== null && !robot.shipped);
  const upcoming = state.robots.filter((robot) => robot.pos === null && !robot.shipped).slice(0, 2);
  const byNode = (i) => onBelt.find((robot) => robot.pos === i) ?? null;
  const trails = onBelt.map((robot) => ({ id: robot.id, len: layout.nodeLengths[robot.pos], identity: robotIdentity(levelId, robot.id) }));
  const points = lastShip.reduce((sum, s) => sum + (s.correct ? s.points : 0), 0);
  const { width, height, view } = layout;
  return (
    <svg className="rf-scene__svg" viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false" data-layout={layout.kind}>
      <defs>
        <filter id="rf-glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation={layout.kind === 'wave' ? 8 : 5} /></filter>
      </defs>
      <Circuits width={width} height={height} />
      <Hatch layout={layout} />
      <Track layout={layout} trails={trails} />
      {FACTORY_STATIONS.map((station, i) => (
        <Arch key={station} layout={layout} index={i} robot={byNode(i)} levelId={levelId} timed={timed} running={running}
          timeLeft={timeLeft} stepped={stepped} stepKey={`${state.step}-${durationMs}`} t={t} />
      ))}
      <Gate layout={layout} result={gateResult} points={points} seq={state.seq} />
      {layout.beams && onBelt.map((robot) => {
        const [x, y] = layout.nodes[robot.pos];
        const box = layout.tagBox(robot.pos);
        return <line key={`beam-${robot.id}`} className={`rf-beam rf-id-${robotIdentity(levelId, robot.id)}`} x1={x} y1={box.y + box.height + 2} x2={x} y2={height} data-from={y} />;
      })}
      <NextUp layout={layout} robots={upcoming} t={t} />
      {onBelt.map((robot) => (
        <MovingRobot key={robot.id} layout={layout} robot={robot} levelId={levelId} moveMs={moveMs} reduceMotion={reduceMotion} enter={state.step > 0 && robot.pos === 0} />
      ))}
      {!reduceMotion && lastShip.map(({ robotId }) => <LeavingRobot key={`ship-${robotId}-${state.seq}`} layout={layout} robot={state.robots[robotId]} moveMs={moveMs} />)}
      <SceneMascot layout={layout} face={face} reaction={reaction} reduceMotion={reduceMotion} speech={speech} />
      {FACTORY_KIT_STATUS !== 'final' && (
        <g className="rf-art-tag">
          <rect x={layout.art.x} y={layout.art.y} width={layout.art.width} height={24} rx={12} />
          <text x={layout.rtl ? layout.art.x + layout.art.width - 12 : layout.art.x + 12} y={layout.art.y + 16.5} textAnchor={layout.rtl ? 'end' : 'start'}>{t('الرسوم: إطارات أسلوبية · ليست نهائية', 'Art: style frames · not final')}</text>
        </g>
      )}
    </svg>
  );
}
