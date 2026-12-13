import { readFileSync } from 'node:fs'
import vm from 'node:vm'

/** Minimal DOM node used by the plugin's `instanceof Node` guard. */
export class FakeNode {
  constructor(tag = 'div', doc = null) {
    this.tagName = tag.toUpperCase()
    this.children = []
    this.listeners = new Map()
    this.parent = null
    this.ownerDocument = doc
  }

  appendChild(child) {
    child.parent = this
    this.children.push(child)
    return child
  }

  closest(selector) {
    let node = this
    while (node !== null) {
      if (selector === '[data-composer-card]' && node === this.card) return node
      node = node.parent
    }
    return null
  }

  querySelector(selector) {
    if (selector === '[data-composer-input]') return this.editor ?? null
    return null
  }

  contains(node) {
    let current = node
    while (current !== null) {
      if (current === this) return true
      current = current.parent
    }
    return false
  }

  addEventListener(type, handler, capture) {
    const key = `${type}:${capture === true ? 'capture' : 'bubble'}`
    const list = this.listeners.get(key) ?? []
    list.push(handler)
    this.listeners.set(key, list)
  }

  removeEventListener(type, handler, capture) {
    const key = `${type}:${capture === true ? 'capture' : 'bubble'}`
    const list = this.listeners.get(key) ?? []
    this.listeners.set(key, list.filter(entry => entry !== handler))
  }

  dispatch(type, event) {
    const list = this.listeners.get(`${type}:capture`) ?? []
    for (const handler of [...list]) handler(event)
  }
}

/** Dispatch one event the way a browser does: document capture, then target. */
export function dispatchEvent(composer, type, event) {
  const doc = composer.doc
  const documentCapture = doc.listeners.get(`${type}:capture`) ?? []
  for (const handler of [...documentCapture]) handler(event)
  const targetCapture = composer.editor.listeners.get(`${type}:capture`) ?? []
  const targetBubble = composer.editor.listeners.get(`${type}:bubble`) ?? []
  for (const handler of [...targetCapture, ...targetBubble]) handler(event)
}

/** Dispatch a paste the way a browser does: document capture, then target. */
export function dispatchPaste(composer, event) {
  dispatchEvent(composer, 'paste', event)
}

/** Dispatch a key event the way a browser does: document capture, then target. */
export function dispatchKeydown(composer, event) {
  dispatchEvent(composer, 'keydown', event)
}

/** Build a keydown event. */
export function makeKeyEvent({ key = 'Backspace', altKey = true, ctrlKey = false, metaKey = false, target } = {}) {
  return {
    key, altKey, ctrlKey, metaKey,
    defaultPrevented: false,
    preventDefaultCalled: false,
    stopImmediatePropagationCalled: false,
    composedPath: () => [target ?? null],
    target: target ?? null,
    preventDefault() { this.preventDefaultCalled = true; this.defaultPrevented = true },
    stopImmediatePropagation() { this.stopImmediatePropagationCalled = true },
  }
}

/** Dispatch a file drop with a browser-shaped DataTransfer. */
export function dispatchDrop(composer, event) {
  dispatchEvent(composer, 'drop', event)
}

/** Build a composer card + editor + anchor ref target for the overlay entry. */
export function makeComposer() {
  const doc = new FakeNode('document')
  doc.ownerDocument = doc
  doc.activeElement = null
  const card = new FakeNode('div', doc)
  const editor = new FakeNode('div', doc)
  card.editor = editor
  card.appendChild(editor)
  const anchor = card.appendChild(new FakeNode('span', doc))
  anchor.closest = selector => (selector === '[data-composer-card]' ? card : null)
  return { card, editor, anchor, doc }
}

/** Evaluate client.js in a sandbox and return its module descriptor. */
export function loadClientModule({ boot } = {}) {
  const code = readFileSync(new URL('../dist/client.js', import.meta.url), 'utf8')
  let descriptor = null
  const sandbox = {
    window: { __ModuleLoader__: { load: value => { descriptor = value } } },
    console,
    Node: FakeNode,
    setTimeout,
    __DSH_HOST_PATHS__: { pathFor: file => file.hostPath ?? "" },
    ...(boot === undefined ? {} : { __DSH_BOOT__: boot }),
  }
  vm.createContext(sandbox)
  vm.runInContext(code, sandbox, { filename: 'client.js' })
  if (descriptor === null) throw new Error('ModuleLoader.load was not called')
  return { descriptor, sandbox }
}

/** A tiny hook/runtime driver. Refs persist across renders like React. */
export function createRenderer() {
  const refSlots = []
  let focus = 0
  let effects = []

  const React = {
    createElement(type, props, ...children) {
      const element = { type, props: props ?? {}, children }
      if (element.props.ref !== undefined && element.props.ref !== null) {
        element.props.ref.current = element
      }
      return element
    },
    useRef(initial) {
      const index = focus++
      if (refSlots[index] === undefined) refSlots[index] = { current: initial }
      return refSlots[index]
    },
    useEffect(effect) {
      effects.push(effect)
    },
  }

  /** Forget hook slots, for one fresh component instance per test. */
  function reset() {
    refSlots.length = 0
    focus = 0
    effects = []
  }

  /**
   * Render once. The first render returns its effects unrun so the caller can
   * commit refs first; later renders run effects immediately.
   */
  function render(Component, props, { runEffects = false } = {}) {
    focus = 0
    effects = []
    const result = Component(props)
    const current = effects
    if (runEffects) for (const effect of current) effect()
    return { result, refs: refSlots, effects: current }
  }

  return { React, render, reset }
}

/** Build a fake ctx with an input state store the plugin can observe. */
export function makeContext({ sessionId = 'session-1', initialAttachments = 0 } = {}) {
  let Component = null
  let currentSlot = null
  const injectCalls = []
  const registrations = []
  let attachments = initialAttachments
  const store = {
    getSnapshot: () => ({ attachmentIds: Array.from({ length: attachments }, (_, i) => `a${i}`) }),
  }
  const ctx = {
    sessions: { scope: () => ({ tag: 'scope' }) },
    conversation: { input: { for: () => ({ state: store }) } },
    slots: {
      inject(key, callback) {
        injectCalls.push(key)
        currentSlot = key
        return callback()
      },
      register(options, component) {
        Component = component
        ctx.__component = component
        registrations.push({ slot: currentSlot, options, component })
        ctx.__registrations = registrations
        return () => {}
      },
    },
  }
  return {
    ctx, injectCalls,
    getComponent: () => Component,
    store,
    setAttachments: value => { attachments = value },
    sessionId,
  }
}

/** Build a file drop event. */
export function makeDropEvent({ files = [], target } = {}) {
  const items = files.map(file => ({
    kind: 'file',
    webkitGetAsEntry: () => ({ isDirectory: file.isDirectory === true }),
  }))
  return {
    defaultPrevented: false,
    dataTransfer: { files, items, types: ['Files'] },
    composedPath: () => [target ?? null],
    target: target ?? null,
    preventDefault() { this.defaultPrevented = true },
    stopImmediatePropagation() {},
  }
}

/** Build a paste event with clipboard items. */
export function makePasteEvent({ files = [], target, preventDefault = true } = {}) {
  const items = files.map(file => ({
    kind: 'file',
    getAsFile: () => file,
    webkitGetAsEntry: () => ({ isDirectory: file.isDirectory === true }),
  }))
  const event = {
    defaultPrevented: false,
    clipboardData: { items, files },
    composedPath: () => [target ?? null],
    target: target ?? null,
    preventDefaultCalled: false,
    stopImmediatePropagationCalled: false,
    preventDefault() {
      this.preventDefaultCalled = true
      if (preventDefault) this.defaultPrevented = true
    },
    stopImmediatePropagation() {
      this.stopImmediatePropagationCalled = true
    },
  }
  return event
}
