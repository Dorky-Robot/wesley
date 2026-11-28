// His cars. Felix, 2026-11-28: "its still feed generic, make it custom to
// wesley". What Wesley wants is on record: in the game before this one he
// typed his wishes into a box, and they were "I want a cybertruck", "I want
// a tesla red", "I want a mini van blue", "I want to drive", "I want
// everything to be one coin", "I want six coins" and "I want everything to
// be one thousand coins". So the garage by the camp fire sells exactly those
// cars, at exactly those prices, and he can drive them through the Deep.
//
// A car is fast and it rams, but it runs on a battery: it empties as he
// drives and fills again while he fights on foot, so the sword and the bow
// stay the game and the car is the treat.

export interface CarDef {
  id: string;
  name: string;
  price: number;
  /** how many times walking speed */
  speed: number;
  /** what running into a monster costs it */
  ram: number;
  /** seconds of driving on a full battery */
  range: number;
  /** a blow against it costs this much less */
  tough: number;
  /** how far it reaches for coins */
  pull: number;
  shape: "van" | "sedan" | "truck" | "racer";
  body: number;
  trim: number;
  /** said in the garage, in words for him */
  blurb: string;
}

export const CARS: CarDef[] = [
  { id: "minivan", name: "Blue Minivan", price: 1, speed: 1.3, ram: 1, range: 45, tough: 0, pull: 4.5, shape: "van", body: 0x2f6fe0, trim: 0xdfe8ff, blurb: "Roomy. Scoops up coins from far away." },
  { id: "tesla", name: "Red Tesla", price: 6, speed: 1.75, ram: 1, range: 45, tough: 0, pull: 1.5, shape: "sedan", body: 0xd8232e, trim: 0x1b1d26, blurb: "The fast one." },
  { id: "cybertruck", name: "Cybertruck", price: 100, speed: 1.45, ram: 2, range: 40, tough: 1, pull: 1.5, shape: "truck", body: 0xaeb6c2, trim: 0x14161c, blurb: "Steel. Small hits bounce off, and it rams twice as hard." },
  { id: "gold", name: "Golden Racer", price: 1000, speed: 2, ram: 2, range: 70, tough: 0, pull: 4.5, shape: "racer", body: 0xf2b62b, trim: 0x3a2a08, blurb: "The fastest thing in the Deep. Worth saving for." },
];

export const carOf = (id: string | undefined | null): CarDef | null => CARS.find((c) => c.id === id) ?? null;

export const CAR = {
  /** seconds on foot to fill an empty battery; by the camp fire it is much quicker */
  refill: 22,
  refillAtCamp: 4,
  /** it will not start under this much */
  start: 0.15,
  /** what one monster beaten on foot puts back */
  perKill: 0.06,
  /** how close its nose must come to ram */
  reach: 1.5,
  /** seconds before the same monster can be rammed again */
  again: 0.7,
} as const;

/** Where the garage stands, measured from the camp fire: the cars in a row along the west wall, noses to the fire. */
export const GARAGE = { x: -9.5, z: [-11, -8.5, -6, -3.5], door: { x: -5.4, z: -7.25 }, reach: 5.2 } as const;
