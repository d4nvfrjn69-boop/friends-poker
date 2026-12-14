/** Labels under the raise slider. Normally three: the minimum, the chosen amount and the maximum. When the only raise left is
 *  all-in (the stack is above the call but below a full minimum raise, so minRaiseTo === maxRaiseTo), all three would be the same
 *  wide number side by side: then only the amount is shown, once, and the slider has nothing to choose. */
export type SliderLabels = { single: boolean; min: number | null; amt: number; max: number | null };
export function sliderLabels(min: number, amt: number, max: number): SliderLabels {
  if (min >= max) return { single: true, min: null, amt: max, max: null };
  return { single: false, min, amt, max };
}
