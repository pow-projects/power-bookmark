import { vi } from 'vitest';
import { createI18nMock } from './helpers/i18n-mock';

(globalThis as any).i18n = createI18nMock();
(globalThis as any).defineBackground = (fn: any) => ({ main: fn });

// jsdom >= 31 validates the Pointer Events spec requirement that setPointerCapture()
// only accepts an *active* pointerId. Synthetic PointerEvents dispatched from tests never
// create an active pointer, so every capture call throws NotFoundError and aborts the drag
// handler mid-way (releasePointerCapture in onDragEnd threw before the reorder/move emit).
// Shim a capture registry that mirrors browser semantics without requiring real pointers.
// Overwrite unconditionally: jsdom may expose these already, and guard-style stubs would
// silently stop installing.
const capturedPointers = new WeakMap<Element, Set<number>>();

Object.defineProperties(Element.prototype, {
  setPointerCapture: {
    writable: true,
    configurable: true,
    value(this: Element, pointerId: number) {
      let ids = capturedPointers.get(this);
      if (!ids) capturedPointers.set(this, (ids = new Set()));
      ids.add(pointerId);
    },
  },
  releasePointerCapture: {
    writable: true,
    configurable: true,
    value(this: Element, pointerId: number) {
      capturedPointers.get(this)?.delete(pointerId);
    },
  },
  hasPointerCapture: {
    writable: true,
    configurable: true,
    value(this: Element, pointerId: number) {
      return capturedPointers.get(this)?.has(pointerId) ?? false;
    },
  },
});

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(), // deprecated
    removeListener: vi.fn(), // deprecated
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});
