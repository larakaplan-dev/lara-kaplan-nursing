import '@testing-library/jest-dom'

// Node-environment tests (// @vitest-environment node) have no DOM.
if (typeof Element !== 'undefined') {
  // Radix UI Select relies on pointer-capture and scrollIntoView APIs that
  // happy-dom doesn't implement — polyfill so Select interactions are testable.
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {}
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {}
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {}
  }
}
