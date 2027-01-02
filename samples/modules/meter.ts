export function caption(value: number): string {
  if (value < 60) return 'Below target'
  if (value > 85) return 'Above target'
  return 'In range'
}
