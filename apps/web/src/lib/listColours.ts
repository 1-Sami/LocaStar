/*
 * A list's colour (website mockup: Community, List): the front card and the
 * two lighter cards stacked behind it, exactly the mockup's seven sets. Picked
 * from the list's id, so a list keeps its colour on every page.
 */
const SETS: [front: string, middle: string, back: string][] = [
  ['#723E1C', '#844B25', '#96582F'],
  ['#415A88', '#506998', '#6079A9'],
  ['#69316B', '#7A417C', '#8C528E'],
  ['#1E2947', '#28365A', '#33426E'],
  ['#623D21', '#734B2D', '#855A39'],
  ['#723E5A', '#84496A', '#96597A'],
  ['#3A5B50', '#476D5F', '#55806F'],
];

export function listColours(id: string): [string, string, string] {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return SETS[Math.abs(h) % SETS.length];
}
