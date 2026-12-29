// Shared by the board and the 3D harbour, so a project has one colour and one distance everywhere.
export const HULLS = ['#ff6f52', '#ffc53d', '#1f9e8f', '#8f6bd1', '#e0456b', '#2f6fb5', '#f28c28', '#5fb54f', '#a5673f', '#24b5cf'];
export const NEAR = 60, FAR = 4000; // milliseconds at the two ends
export const LINES = [200, 500, 1000, 2000];
/** Answer time to a position from 0 (at the shore) to 100. */
export const position = (ms) => Math.max(0, Math.min(100, (Math.log(Math.max(NEAR, ms) / NEAR) / Math.log(FAR / NEAR)) * 100));
/** Which projects a view shows, each with its ship colour. */
export function inView(fleet, view) {
  const all = fleet.apps.map((a, i) => ({ ...a, hull: HULLS[i % HULLS.length] })); const live = all.filter((a) => a.hosted);
  return view === 'all' ? all : view === 'sample' || !live.length ? all.filter((a) => !a.hosted) : live;
}
