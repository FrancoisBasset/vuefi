// Read only the last stable tree. In particular a validity read in a
// template must never dispatch an invalid event while the tree is built.
const flags = {
  valueMissing: 'MISSING_VALUE',
  badInput: 'BAD_INPUT',
  typeMismatch: 'TYPE_MISMATCH',
  patternMismatch: 'PATTERN_MISMATCH',
  tooShort: 'TOO_SHORT',
  tooLong: 'TOO_LONG',
  rangeUnderflow: 'RANGE_UNDERFLOW',
  rangeOverflow: 'RANGE_OVERFLOW',
  stepMismatch: 'STEP_MISMATCH',
  customError: 'CUSTOM_ERROR'
}
export function validationTarget(ctx, object, at, formAllowed = false) {
  if (object.type !== 'element' || !(object.field || (formAllowed && object.tag === 'form')))
    ctx.source.fail(
      at,
      formAllowed
        ? 'Use a form or field reference for validation.'
        : 'Use a reference to an input, textarea or select field.'
    )
}
export function validityMember(ctx, object, p, at) {
  if (object.type === 'validity') {
    const errors = `validity_of(${object.code}).errors`
    if (p === 'valid') return { type: 'boolean', code: `(!${errors})` }
    if (Object.hasOwn(flags, p)) return { type: 'boolean', code: `((${errors}&${flags[p]})!=0)` }
    ctx.source.fail(at, 'Unknown validity flag. See docs/validation.md.')
  }
  if (!['validity', 'willValidate', 'validationMessage'].includes(p)) return
  const key = object.validationKey ?? object.code
  if (!object.validationKey) validationTarget(ctx, object, at)
  ctx.build.features.add('VALIDITY')
  if (p === 'validity') return { type: 'validity', code: key }
  if (p === 'willValidate') return { type: 'boolean', code: `validity_of(${key}).enabled` }
  return { type: 'string', code: `element_message(${key})` }
}
