/*
  When the factory mascot speaks (approved). It stays quiet during normal play:
    start  a short opening line on every level and layout (nothing is moving yet);
    ship   a brief line after a robot ships, only on Trainee and Engineer on the desktop layout
           (one robot on the belt, and the bubble's spot above the Face arch stays empty until
           the next robot gets there). On Expert and on phones the mascot only reacts: its face
           changes and it hops (no hop with reduced motion);
    end    nothing in the scene: the mascot appears in the results window instead.
  The bubble is hidden from screen readers, which hear the same news in the status region.
*/
export const SPEECH_MS = { start: 4500, ship: 1500 };

export function speaksOn(moment, { levelId, layout }) {
  if (moment === 'start') return true;
  if (moment === 'ship') return layout === 'wave' && !['expert', 'master', 'legend'].includes(levelId);
  return false;
}

/* The mascot's reaction after a robot ships: a right robot gets a blink, a wrong one a brief blank screen. */
export const reactionFor = (shipped) => (shipped.every((s) => s.correct) ? 'blink' : 'off');
