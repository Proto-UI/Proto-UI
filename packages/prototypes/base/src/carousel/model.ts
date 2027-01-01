/** The plain arithmetic of a Carousel. An authored action has no `Math`. */
import { isFiniteNumber } from '../progress/range';

/** A whole number, toward zero. */
function whole(value: number): number {
  return value - (value % 1);
}

function floor(value: number): number {
  const near = whole(value);
  return near > value ? near - 1 : near;
}

export function carouselSlidesPerView(value: number): number {
  return isFiniteNumber(value) && value > 1 ? value : 1;
}

/** How many Slides show. The share that the host measured counts more than what was asked for. */
export function carouselVisibleSlides(count: number, requested: number, ratio: number = 0): number {
  const fitting = ratio > 0 && ratio < 1 ? count * ratio : requested;
  const least = fitting > 1 ? fitting : 1;
  return least < count ? least : count;
}

export function carouselMaxIndex(count: number, visible: number): number {
  const last = -floor(visible - count + 1e-7);
  return last > 0 ? last : 0;
}

export function carouselIndex(value: number, max: number, loop: boolean): number {
  const index = isFiniteNumber(value) ? whole(value) : 0;
  if (loop && max > 0) return ((index % (max + 1)) + max + 1) % (max + 1);
  return index < 0 ? 0 : index > max ? max : index;
}

/** The last place may show a part of an item: compare it with its real neighbour. */
export function carouselSnapIndex(offset: number, travel: number): number {
  const lastFull = floor(travel);
  if (travel > lastFull && offset >= (lastFull + travel) / 2) return lastFull + 1;
  return floor(offset + 0.5);
}

/** How many Slides the viewport can go past. */
export function carouselTravel(count: number, visible: number): number {
  return count > visible ? count - visible : 0;
}

/** Where the viewport stands for an index, from 0 to 1. */
export function carouselPosition(index: number, count: number, visible: number): number {
  const travel = carouselTravel(count, visible);
  return travel <= 0 ? 0 : index < travel ? index / travel : 1;
}
