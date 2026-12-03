import { useLayoutEffect, useState } from 'react';
import MachineArt from './FactoryMachine';
import { OrderIcon, markOf } from './FactoryParts';
import { NawafRobot } from './FactoryArt';
import { FACTORY_PARTS, FACTORY_STATIONS } from './rules';

/*
  Nawaf's factory floor (ported from robotactic-arcade-v2/robo-factory, render() and its CSS): the
  back wall with lamps and a duct, the lift that brings each robot up, the four numbered machines in
  a row, the inspection gate, the shipping dock and the conveyor along the bottom. Robots stand on
  the belt with their order tag above them. Everything is drawn from the game state: a robot's place
  is its station (robot.pos), a machine lights when a robot is under it, a fitted part drops from its
  machine, a shipped robot passes the gate (green) or is rejected (red). Positions are in % of the
  scene width along the reading direction, so the whole floor mirrors in Arabic (logical properties).
  Decorative: hidden from screen readers (the order ticket, the dock and the status region say it all).
*/

/* Belt positions in % of the scene width: lift (-1), the four machines (0–3), the gate (4), out. */
const POINTS = [[-1, 7], [0, 22], [1, 38], [2, 54], [3, 70], [4, 85], [4.8, 103]];
export function xOf(position) {
  if (position <= POINTS[0][0]) return POINTS[0][1];
  for (let i = 1; i < POINTS.length; i += 1) {
    if (position <= POINTS[i][0]) {
      const [a, x1] = POINTS[i - 1], [b, x2] = POINTS[i];
      return x1 + ((x2 - x1) * (position - a)) / (b - a);
    }
  }
  return 103;
}

function OrderTag({ robot }) {
  return (
    <div className="otag" aria-hidden="true">
      <i className="num">{robot.id + 1}</i>
      <div className="ot">
        {FACTORY_STATIONS.map((station) => (
          <span key={station} className={markOf(robot, station)}><OrderIcon station={station} value={robot.order[station]} /></span>
        ))}
      </div>
    </div>
  );
}

/* A robot on the belt. A robot that has just come onto the belt first appears at the lift, rising,
   then rolls to the first machine. */
function Bot({ robot, reduceMotion }) {
  const [entering, setEntering] = useState(() => !reduceMotion && robot.pos === 0);
  useLayoutEffect(() => {
    if (!entering) return undefined;
    let second = 0;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setEntering(false)); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the robot comes up the lift
  const x = entering ? xOf(-1) : xOf(robot.pos);
  return (
    <div className={`bot${entering ? ' enter' : ''}${x < 14 ? ' edge-s' : ''}${x > 86 ? ' edge-e' : ''}`} style={{ '--x': `${x}%` }}
      data-robot={robot.id + 1} data-pos={robot.pos}>
      <OrderTag robot={robot} />
      <div className="sv"><NawafRobot parts={robot.fitted} /></div>
    </div>
  );
}

/* A robot that has just shipped: through the gate and out (correct), or stamped and dropped (wrong). */
function ShippedBot({ robot, correct }) {
  return (
    <div className={`bot shipping ${correct ? 'shipping--ok' : 'shipping--bad'}`} data-robot={robot.id + 1}>
      <i className={`stamp ${correct ? 'g' : 'b'}`}>{correct ? '✓' : '✕'}</i>
      <div className="sv"><NawafRobot parts={robot.fitted} /></div>
    </div>
  );
}

export default function FactoryScene({ state, level, timed, running, durationMs, stepped, timeLeft, reduceMotion, t }) {
  const onBelt = state.robots.filter((robot) => robot.pos !== null && !robot.shipped);
  const event = state.event;
  const lastShip = event?.type === 'advance' ? event.shipped : [];
  const gate = lastShip.length ? (lastShip.some((s) => !s.correct) ? 'fail' : 'pass') : '';
  const arriving = onBelt.find((robot) => robot.pos === 0);
  return (
    <div className="scene" aria-hidden="true">
      <div className="wall"><i className="lamp" style={{ '--l': '14%' }} /><i className="lamp" style={{ '--l': '46%' }} /><i className="lamp" style={{ '--l': '78%' }} /><div className="duct" /></div>
      <div key={`hatch-${arriving?.id ?? 'none'}`} className={`hatch${arriving && !reduceMotion ? ' open' : ''}`}>
        <div className="hframe"><span>{t('المصعد', 'Lift')}</span><i className="hlight" /></div><div className="door" /><div className="lift" />
      </div>
      {FACTORY_STATIONS.map((station, index) => {
        const live = onBelt.some((robot) => robot.pos === index);
        const fit = event?.type === 'fit' && event.station === station;
        const waste = event?.type === 'empty' && event.station === station;
        return (
          <div key={station} className={`mach${live ? ' live' : ''}${fit ? ' pump' : ''}${waste ? ' waste' : ''}`} data-m={index} style={{ '--x': `${xOf(index)}%` }}
            title={t(FACTORY_PARTS[station].name)}>
            <div className="rail" />
            <div key={fit || waste ? `u-${state.seq}` : 'u'} className="unit2"><MachineArt station={station} index={index} tray={level.trays[station]} /></div>
            <div key={fit ? `d-${state.seq}` : 'd'} className="drop">{fit && <OrderIcon station={station} value={event.option} />}</div>
            <div className="beam" />
          </div>
        );
      })}
      <div className={`gate${gate ? ` ${gate}` : ''}`} key={gate ? `gate-${state.seq}` : 'gate'}>
        <div className="gframe"><span>{t('الفحص', 'Quality check')}</span></div><i className="scan" /><div className="trap" />
      </div>
      <div className="dock-out"><span>{t('الشحن', 'Shipping')}</span></div>
      <div className="belt">
        <div key={`tread-${state.step}`} className={`tread${state.step > 0 && !reduceMotion ? ' moving' : ''}`} />
        <div className="rollers">{Array.from({ length: 22 }, (_, i) => <i key={i} />)}</div>
        <div className="legs"><i /><i /><i /><i /><i /></div>
      </div>
      <div className="bots">
        {onBelt.map((robot) => <Bot key={robot.id} robot={robot} reduceMotion={reduceMotion} />)}
        {!reduceMotion && lastShip.map(({ robotId, correct }) => <ShippedBot key={`ship-${robotId}-${state.seq}`} robot={state.robots[robotId]} correct={correct} />)}
      </div>
      {timed && (
        <div className="dwell">
          <i key={`dw-${state.step}-${durationMs}`} data-running={running} data-stepped={stepped || undefined}
            style={stepped ? { transform: `scaleX(${timeLeft})` } : { animationDuration: `${durationMs}ms` }} />
        </div>
      )}
      <p className="tag">{t('الرسوم: إطارات أسلوبية · ليست نهائية', 'Art: style frames · not final')}</p>
    </div>
  );
}
