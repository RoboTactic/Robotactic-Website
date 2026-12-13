import roboFactory from './style-frames/robo-factory.svg';
import roboPairs from './style-frames/robo-pairs.svg';
import faceLab from './style-frames/face-lab.svg';

/*
  Game artwork and its production status, in one place (details and provenance: assets/README.md).
    'final'       approved production asset
    'style-frame' approved visual direction, not the final production file: shown with a visible label
  The three card images are style frames from the approved Visual Direction. They are replaced
  here when the final game art is approved; nothing else needs to change.
*/
export const GAME_ART = Object.freeze({
  'robo-factory': Object.freeze({ src: roboFactory, width: 400, height: 170, status: 'style-frame' }),
  'robo-pairs': Object.freeze({ src: roboPairs, width: 400, height: 170, status: 'style-frame' }),
  'face-lab': Object.freeze({ src: faceLab, width: 400, height: 170, status: 'style-frame' }),
});

/* The World Map on the Hub (components/ArcadeWorld/WorldArt.jsx): buildings, landscape and path from the
   approved World Map proposal. Still style frames until final art is approved (recorded here and in
   assets/README.md); the Hub no longer shows a label for it. */
export const WORLD_ART_STATUS = 'style-frame';
