import CircuitLayer, { REST } from '../../motion/CircuitLayer';

/*
  Sponsors — the partner network being connected, section by section:
  each section's index (01, 02 …) is reached by a trace from the page margin, and its partners get
  the shared entry ease as the signal lands; the trail ends with a pulse at the partnership panel.
  Traces stay in the margin (inline-start side, so they mirror in Arabic) and never cross content.
  Narrow screens: no traces, the entry ease only. Reduced motion: static (CircuitLayer).
*/
const DESKTOP_MIN = 900; // Sponsors.css breakpoint

function compose(ctx) {
  const { W, qa, q, rect } = ctx;
  const rtl = getComputedStyle(ctx.root).direction === 'rtl';
  const desktop = ctx.vw >= DESKTOP_MIN;
  const dir = rtl ? 1 : -1; // toward the inline-start edge
  const stations = [];

  // A trace from the margin to just before `el` (level with `levelEl`), ending on a node beside it.
  const spark = (key, trigger, el, extra = {}, levelEl = el) => {
    const r = rect(el);
    const level = rect(levelEl);
    if (!desktop || !r || !level) return { key, trigger, ...extra };
    const startX = rtl ? r.right + 16 : r.left - 16;
    const edgeX = rtl ? W - 6 : 6;
    if (Math.abs(edgeX - startX) < 64) return { key, trigger, ...extra };
    const y = level.cy;
    const run = [[edgeX, y + 18], [startX + dir * 18, y + 18], [startX, y]];
    return {
      key, trigger, ...extra,
      paths: [{ pts: run, op: REST.continuity }],
      nodes: [{ at: [edgeX, y + 18], r: 2.5, kind: 'dot' }, { at: [startX, y], r: 3.5, mark: 'auto' }, ...(extra.nodes || [])],
      signals: [run],
    };
  };

  qa('.sponsors-section').forEach((section, n) => {
    const head = section.querySelector('.sponsors-head');
    const items = [...section.querySelectorAll('[data-reveal]')];
    stations.push(spark(`section-${n}`, head, section.querySelector('.sponsors-head__index'), {
      reveal: items.map((el, i) => ({ el, mark: 0.85, delay: i * 70 })),
    }));
  });

  const join = q('.sponsors-join__panel');
  if (join) {
    const eyebrow = q('.sponsors-join .sponsors-eyebrow');
    // The panel covers the circuit layer, so the trail ends just outside its edge, level with the eyebrow.
    const station = spark('join', join, join, { rootMargin: '0px 0px -12% 0px', reveal: qa('.sponsors-join__paths > li').map((el, i) => ({ el, mark: 0.9, delay: i * 80 })) }, eyebrow);
    if (station.nodes) station.nodes[1] = { ...station.nodes[1], r: 5, kind: 'ring', pulse: true };
    stations.push(station);
  }
  return { stations };
}

export default function SponsorsCircuit({ rootRef, signature }) {
  return <CircuitLayer rootRef={rootRef} compose={compose} deps={[signature]} settleOnChange />;
}
