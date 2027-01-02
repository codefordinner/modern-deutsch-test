/** Expand a shared noun after alternative articles without accepting a bare article. */
export function germanVariants(target: string): string[] {
  const sharedNoun = target.match(/^(der|die|das)\/(der|die|das)\s+(.+)$/iu);
  if (sharedNoun) return [`${sharedNoun[1]} ${sharedNoun[3]}`, `${sharedNoun[2]} ${sharedNoun[3]}`];
  return target.split('/').map((variant) => variant.trim()).filter(Boolean);
}
