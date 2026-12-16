// One place for every number and name the style art uses.
export const OUT_DIR = 'client/public/styles';
export const URL_BASE = '/styles';

// Pixel sizes match the raster art they replace, so the app layout does not move.
export const SIZE = {
  avatar: [200, 200], // seated mini-figure in the chair, square like the old 512x512 seat crops
  playerBack: [229, 256], // 458x512 before
  cardBack: [142, 193], // 568x772 before (5:7-ish)
  cardFace: [100, 140], // per-style face decoration under the app-drawn rank/suit
  chip: [128, 128],
  chipsStack: [384, 139],
  felt: [1024, 576],
  scene: [1600, 1118],
  award: [128, 128],
};

// The 8 adult characters (README in design/anime-minifig: ages 34-48). Hair and outfit are drawn, not copied.
export const CHARACTERS = [
  { key: 'char_maya', file: 'avatar-maya', skin: '#8d5a3b', hair: '#1d1410', hairStyle: 'puff', eye: '#3b2314', jacket: '#2fb8a6', shirt: '#151821', earrings: 'hoop', age: 34 },
  { key: 'char_kenji', file: 'avatar-kenji', skin: '#e8c4a0', hair: '#1c1c22', hairStyle: 'temples', eye: '#2a2220', jacket: '#2b2f3a', shirt: '#e6e2d8', glasses: 'rect', stubble: true, age: 44 },
  { key: 'char_arthur', file: 'avatar-arthur', skin: '#d9a27c', hair: '#6b4a32', hairStyle: 'bald', eye: '#3a5a7a', jacket: '#6a3fa0', shirt: '#151821', beard: 'full', age: 45 },
  { key: 'char_priya', file: 'avatar-priya', skin: '#a86b45', hair: '#191212', hairStyle: 'braid', eye: '#3a2416', jacket: '#b0263c', shirt: '#151821', earrings: 'stud', age: 36 },
  { key: 'char_diego', file: 'avatar-diego', skin: '#c08a62', hair: '#22170f', hairStyle: 'quiff', eye: '#3c2614', jacket: '#1f6d4a', shirt: '#f0e8d8', beard: 'trim', age: 38 },
  { key: 'char_elena', file: 'avatar-elena', skin: '#f0cfb2', hair: '#5a2e1a', hairStyle: 'curls', eye: '#3f6b3a', jacket: '#d9822b', shirt: '#151821', glasses: 'round', earrings: 'stud', age: 35 },
  { key: 'char_marcus', file: 'avatar-marcus', skin: '#5e3a26', hair: '#8f8f96', hairStyle: 'saltpepper', eye: '#2a1a10', jacket: '#25324f', shirt: '#d8d2c4', beard: 'saltpepper', age: 48 },
  { key: 'char_hana', file: 'avatar-hana', skin: '#f2d3b8', hair: '#cfd3dc', hairStyle: 'bob', eye: '#2b2a34', jacket: '#7a3d8f', shirt: '#151821', laughLines: true, earrings: 'stud', age: 47 },
];

export const CHIP_COLORS = { chip_pink: '#ff4fa3', chip_blue: '#3aa0ff', chip_black: '#2a2a33' };
export const AWARDS = {
  award_first_trophy: { metal: 'gold', shape: 'trophy' },
  award_first_small: { metal: 'gold', shape: 'medal' },
  award_second_badge: { metal: 'silver', shape: 'badge' },
  award_second_small: { metal: 'silver', shape: 'medal' },
  award_third_badge: { metal: 'bronze', shape: 'badge' },
  award_third_small: { metal: 'bronze', shape: 'medal' },
};
export const METALS = { gold: '#f2c230', silver: '#c9ced8', bronze: '#c9823f' };
// Hard cap per file so phones stay fast (unit-tested).
export const MAX_SVG_BYTES = 24 * 1024;
