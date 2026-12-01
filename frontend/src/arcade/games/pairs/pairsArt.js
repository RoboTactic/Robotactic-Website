import back from '../../assets/pairs/card-back.svg';
import antenna from '../../assets/pairs/part-antenna.svg';
import battery from '../../assets/pairs/part-battery.svg';
import camera from '../../assets/pairs/part-camera.svg';
import chip from '../../assets/pairs/part-chip.svg';
import claw from '../../assets/pairs/part-claw.svg';
import gear from '../../assets/pairs/part-gear.svg';
import led from '../../assets/pairs/part-led.svg';
import motor from '../../assets/pairs/part-motor.svg';
import plate from '../../assets/pairs/part-plate.svg';
import sensor from '../../assets/pairs/part-sensor.svg';
import servo from '../../assets/pairs/part-servo.svg';
import solar from '../../assets/pairs/part-solar.svg';
import wheel from '../../assets/pairs/part-wheel.svg';

/*
  Robo Pairs card art. Status: style frames from the approved Visual Direction (production-target
  vector style), not final production art; the game screen says so. Replace the files and set
  CARD_ART_STATUS to 'final' when the final card set is approved.
*/
export const CARD_ART_STATUS = 'style-frame';
export const CARD_BACK = back;
export const PART_ART = Object.freeze({ antenna, battery, camera, chip, claw, gear, led, motor, plate, sensor, servo, solar, wheel });

/* Fetch a level's faces ahead of play, so a card never turns over to an empty face. */
export function preloadParts(partIds) {
  for (const partId of partIds) {
    const image = new Image();
    image.decoding = 'async';
    image.src = PART_ART[partId];
  }
}
