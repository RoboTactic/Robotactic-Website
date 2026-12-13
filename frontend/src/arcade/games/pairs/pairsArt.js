import back from '../../assets/pairs/card-back.svg';
import antenna from '../../assets/pairs/part-antenna.svg';
import battery from '../../assets/pairs/part-battery.svg';
import camera from '../../assets/pairs/part-camera.svg';
import chip from '../../assets/pairs/part-chip.svg';
import claw from '../../assets/pairs/part-claw.svg';
import gear from '../../assets/pairs/part-gear.svg';
import led from '../../assets/pairs/part-led.svg';
import magnet from '../../assets/pairs/part-magnet.svg';
import motor from '../../assets/pairs/part-motor.svg';
import plate from '../../assets/pairs/part-plate.svg';
import propeller from '../../assets/pairs/part-propeller.svg';
import sensor from '../../assets/pairs/part-sensor.svg';
import servo from '../../assets/pairs/part-servo.svg';
import solar from '../../assets/pairs/part-solar.svg';
import speaker from '../../assets/pairs/part-speaker.svg';
import wheel from '../../assets/pairs/part-wheel.svg';
import joker from '../../assets/pairs/special-joker.svg';
import shuffle from '../../assets/pairs/special-shuffle.svg';

/*
  Robo Pairs card art. Status: style frames from the approved Visual Direction (production-target
  vector style), not final production art; the game screen says so. Replace the files and set
  CARD_ART_STATUS to 'final' when the final card set is approved.
  The Joker and Shuffle tiles are simple placeholders for the Classic playtest (D9 asks for
  distinctive RoboTactic-style artwork later); each is recognisable by its picture and its name.
*/
export const CARD_ART_STATUS = 'style-frame';
export const CARD_BACK = back;
export const PART_ART = Object.freeze({ antenna, battery, camera, chip, claw, gear, led, magnet, motor, plate, propeller, sensor, servo, solar, speaker, wheel });
export const SPECIAL_ART = Object.freeze({ joker, shuffle });
export const TILE_ART = Object.freeze({ ...PART_ART, ...SPECIAL_ART });

/* Fetch a level's faces ahead of play, so a tile never turns over to an empty face. */
export function preloadTiles(faces) {
  for (const face of faces) {
    const image = new Image();
    image.decoding = 'async';
    image.src = TILE_ART[face];
  }
}
