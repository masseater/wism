import { Array as Arr, Order, pipe } from "effect";

export const listed = (names: readonly string[]): string =>
  pipe(names, Arr.sortBy(Order.String), Arr.join(", "));
