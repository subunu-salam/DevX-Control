// The shared hooks pages call. DevX Fleet has no background effects, so numbers are simply set.
export const fx = {
  init() {}, scan() {}, enter() {},
  count(node, to, { decimals = 0 } = {}) { const n = Number(to); node.textContent = Number.isFinite(n) ? (decimals ? n.toFixed(decimals) : String(Math.round(n))) : String(to); },
};
