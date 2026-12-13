import test from 'node:test'
import assert from 'node:assert/strict'
import {
  makeComposer, loadClientModule, createRenderer, makeContext, makePasteEvent, makeDropEvent,
  FakeNode, dispatchPaste, dispatchDrop, dispatchKeydown, makeKeyEvent,
} from './harness.mjs'

const { descriptor } = loadClientModule()
const { descriptor: bootDescriptor } = loadClientModule({ boot: { release: { version: '0.3.0-rc.1' } } })
const { descriptor: oldDescriptor } = loadClientModule({ boot: { release: { version: '0.2.9' } } })
const { React, render, reset } = createRenderer()
const module = descriptor.factory(() => React)

/** Let the deferred label insertion run. */
const flush = () => new Promise(resolve => setTimeout(resolve, 5))

/** Render the plugin, commit the anchor ref, then run its effects. */
function mount(setup, propsOverrides = {}) {
  const Component = setup.ctx.__component
  assert.equal(typeof Component, 'function', 'plugin did not register a component')
  reset()
  const composer = makeComposer()
  const calls = { insertText: [], captureInsertion: 0 }
  const inputActions = {
    captureInsertion() {
      calls.captureInsertion += 1
      return { start: 3, end: 3, draftRev: 1 }
    },
    insertText(text, span) {
      calls.insertText.push({ text, span })
      return true
    },
  }
  const props = {
    inputActions,
    useInput: selector => selector({ attachmentIds: [] }),
    ...propsOverrides,
  }
  const first = render(Component, props)
  first.refs[0].current = composer.anchor
  const cleanups = first.effects.map(effect => effect()).filter(value => typeof value === 'function')
  return { composer, calls, inputActions, props, cleanups, Component, renderer: render }
}

test('registers into conversation.input.overlay with a unique id', () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  assert.deepEqual(setup.injectCalls, ['conversation.input.overlay'])
  assert.equal(typeof setup.ctx.__component, 'function')
})

test('inserts the path label without blocking the built-in upload', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup)
  const event = makePasteEvent({ files: [{ name: 'shot.png', type: 'image/png', hostPath: 'C:/shots/shot.png' }], target: composer.editor })
  dispatchPaste(composer, event)
  await flush()

  assert.equal(event.preventDefaultCalled, false)
  assert.equal(event.stopImmediatePropagationCalled, false)
  assert.equal(calls.insertText.length, 1)
  assert.equal(calls.insertText[0].text, '附件1： C:/shots/shot.png ')
  assert.deepEqual(calls.insertText[0].span, { start: 3, end: 3, draftRev: 1 })
})

test('two files in one paste get consecutive labels', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup)
  dispatchPaste(composer, makePasteEvent({ files: [
    { name: 'a.png', hostPath: 'C:/repo/a.png' },
    { name: 'b.pdf', hostPath: 'C:/repo/b.pdf' },
  ], target: composer.editor }))
  await flush()
  assert.equal(calls.insertText[0].text, '附件1： C:/repo/a.png 附件2： C:/repo/b.pdf ')
})

test('second paste continues the local counter', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup)
  dispatchPaste(composer, makePasteEvent({ files: [{ name: 'a.png', hostPath: 'C:/a.png' }], target: composer.editor }))
  await flush()
  dispatchPaste(composer, makePasteEvent({ files: [{ name: 'b.png', hostPath: 'C:/b.png' }], target: composer.editor }))
  await flush()
  assert.deepEqual(calls.insertText.map(entry => entry.text), ['附件1： C:/a.png ', '附件2： C:/b.png '])
})

test('starts after attachments already in the draft', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup, {
    useInput: selector => selector({ attachmentIds: ['x', 'y'] }),
  })
  dispatchPaste(composer, makePasteEvent({ files: [{ name: 'c.png', hostPath: 'C:/c.png' }], target: composer.editor }))
  await flush()
  assert.equal(calls.insertText[0].text, '附件3： C:/c.png ')
})

test('clearing the draft resets numbering to 1', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls, Component, renderer, props } = mount(setup)
  dispatchPaste(composer, makePasteEvent({ files: [{ name: 'a.png', hostPath: 'C:/a.png' }], target: composer.editor }))
  await flush()
  renderer(Component, { ...props, useInput: selector => selector({ attachmentIds: ['a0'] }) })
  dispatchPaste(composer, makePasteEvent({ files: [{ name: 'b.png', hostPath: 'C:/b.png' }], target: composer.editor }))
  await flush()
  renderer(Component, { ...props, useInput: selector => selector({ attachmentIds: [] }) })
  dispatchPaste(composer, makePasteEvent({ files: [{ name: 'c.png', hostPath: 'C:/c.png' }], target: composer.editor }))
  await flush()
  assert.deepEqual(calls.insertText.map(entry => entry.text), ['附件1： C:/a.png ', '附件2： C:/b.png ', '附件1： C:/c.png '])
})

test('text-only paste is ignored', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup)
  const event = makePasteEvent({ files: [], target: composer.editor })
  event.clipboardData.items = [{ kind: 'string', getAsFile: () => null }]
  dispatchPaste(composer, event)
  await flush()
  assert.equal(calls.insertText.length, 0)
})

test('paste outside this editor is ignored', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup)
  dispatchPaste(composer, makePasteEvent({ files: [{ name: 'a.png' }], target: new FakeNode('div') }))
  await flush()
  assert.equal(calls.insertText.length, 0)
})

test('directory items are left to built-in @path handling', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup)
  dispatchPaste(composer, makePasteEvent({
    files: [{ name: 'folder', isDirectory: true, hostPath: 'C:/repo/folder' }], target: composer.editor,
  }))
  await flush()
  assert.equal(calls.insertText.length, 0)
})

test('already consumed PasteEvent is not touched', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup)
  const event = makePasteEvent({ files: [{ name: 'a.png' }], target: composer.editor })
  event.defaultPrevented = true
  dispatchPaste(composer, event)
  await flush()
  assert.equal(calls.insertText.length, 0)
})

test('insertText refusal keeps the counter for the next paste', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls, inputActions } = mount(setup)
  inputActions.insertText = (text, span) => {
    calls.insertText.push({ text, span })
    return false
  }
  dispatchPaste(composer, makePasteEvent({ files: [{ name: 'a.png', hostPath: 'C:/a.png' }], target: composer.editor }))
  await flush()
  // Both the captured span and the live-caret retry were refused.
  assert.equal(calls.insertText.length, 2)
  assert.equal(calls.insertText[0].text, '附件1： C:/a.png ')
})

test('dropped file gets a path label without blocking the built-in intake', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup)
  const event = makeDropEvent({ files: [{ name: 'dropped.png', hostPath: 'C:/repo/dropped.png' }], target: composer.editor })
  dispatchDrop(composer, event)
  await flush()
  assert.equal(event.defaultPrevented, false)
  assert.equal(calls.insertText.length, 1)
  assert.equal(calls.insertText[0].text, '附件1： C:/repo/dropped.png ')
})

test('dropped directory is left to the built-in @path handling', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup)
  dispatchDrop(composer, makeDropEvent({
    files: [{ name: 'folder', isDirectory: true, hostPath: 'C:/repo/folder' }], target: composer.editor,
  }))
  await flush()
  assert.equal(calls.insertText.length, 0)
})

test('drop on a portaled overlay still labels when the editor holds focus', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup)
  composer.doc.activeElement = composer.editor
  dispatchDrop(composer, makeDropEvent({ files: [{ name: 'a.png', hostPath: 'C:/a.png' }], target: new FakeNode('div') }))
  await flush()
  assert.equal(calls.insertText.length, 1)
  assert.equal(calls.insertText[0].text, '附件1： C:/a.png ')
})

test('skips the deferred label when the draft changed after the paste', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls, inputActions } = mount(setup)
  dispatchPaste(composer, makePasteEvent({ files: [{ name: 'a.png', hostPath: 'C:/a.png' }], target: composer.editor }))
  // The user cleared the draft before the deferred edit ran.
  inputActions.captureInsertion = () => ({ start: 0, end: 0, draftRev: 2 })
  await flush()
  assert.equal(calls.insertText.length, 0)
})

test('Alt+Backspace deletes a word instead of undoing', () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup, {
    useInput: selector => selector({ attachmentIds: [], draft: 'AAA BBB' }),
    inputActions: {
      captureInsertion: () => ({ start: 7, end: 7, draftRev: 1 }),
      insertText: (text, span) => { calls.insertText.push({ text, span }); return true },
    },
  })
  const event = makeKeyEvent({ key: 'Backspace', target: composer.editor })
  dispatchKeydown(composer, event)
  assert.equal(event.preventDefaultCalled, true)
  assert.equal(event.stopImmediatePropagationCalled, true)
  assert.equal(calls.insertText[0].text, '')
  assert.equal(JSON.stringify(calls.insertText[0].span), JSON.stringify({ start: 4, end: 7, draftRev: 1 }))
})

test('Alt+Delete deletes the next word', () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup, {
    useInput: selector => selector({ attachmentIds: [], draft: 'AAA BBB' }),
    inputActions: {
      captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }),
      insertText: (text, span) => { calls.insertText.push({ text, span }); return true },
    },
  })
  dispatchKeydown(composer, makeKeyEvent({ key: 'Delete', target: composer.editor }))
  assert.equal(JSON.stringify(calls.insertText[0].span), JSON.stringify({ start: 0, end: 3, draftRev: 1 }))
})

test('Alt+Backspace at the start is a no-op', () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup, {
    useInput: selector => selector({ attachmentIds: [], draft: '' }),
    inputActions: {
      captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }),
      insertText: (text, span) => { calls.insertText.push({ text, span }); return true },
    },
  })
  dispatchKeydown(composer, makeKeyEvent({ key: 'Backspace', target: composer.editor }))
  assert.equal(calls.insertText.length, 0)
})

test('plain Backspace is left to the editor', () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup)
  const event = makeKeyEvent({ key: 'Backspace', altKey: false, target: composer.editor })
  dispatchKeydown(composer, event)
  assert.equal(event.preventDefaultCalled, false)
  assert.equal(calls.insertText.length, 0)
})

test('Alt+Backspace with a selection deletes the selection', () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls } = mount(setup, {
    useInput: selector => selector({ attachmentIds: [], draft: 'AAA BBB' }),
    inputActions: {
      captureInsertion: () => ({ start: 1, end: 3, draftRev: 1 }),
      insertText: (text, span) => { calls.insertText.push({ text, span }); return true },
    },
  })
  dispatchKeydown(composer, makeKeyEvent({ key: 'Backspace', target: composer.editor }))
  assert.equal(JSON.stringify(calls.insertText[0].span), JSON.stringify({ start: 1, end: 3, draftRev: 1 }))
})

test('compatible DSH version registers the feature entry', () => {
  const setup = makeContext()
  const bootModule = bootDescriptor.factory(() => React)
  bootModule.apply(setup.ctx)
  const entry = setup.ctx.__registrations[0]
  assert.equal(entry.options.id, 'inline-attachment-paste')
  assert.equal(entry.slot, 'conversation.input.overlay')
})

test('older DSH version shows an upgrade notice instead of the feature', () => {
  const setup = makeContext()
  const oldModule = oldDescriptor.factory(() => React)
  oldModule.apply(setup.ctx)
  const ids = setup.ctx.__registrations.map(entry => entry.options.id)
  assert.ok(ids.includes('inline-attachment-paste-notice'))
  assert.ok(!ids.includes('inline-attachment-paste'))
  const notice = setup.ctx.__registrations[0].component({})
  assert.ok(JSON.stringify(notice).includes('请升级插件'))
})

test('missing boot manifest still registers the feature (guarded)', () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  assert.equal(setup.ctx.__registrations[0].options.id, 'inline-attachment-paste')
})

test('effect cleanup removes the observer', async () => {
  const setup = makeContext()
  module.apply(setup.ctx)
  const { composer, calls, cleanups } = mount(setup)
  for (const cleanup of cleanups) cleanup()
  dispatchPaste(composer, makePasteEvent({ files: [{ name: 'a.png' }], target: composer.editor }))
  await flush()
  assert.equal(calls.insertText.length, 0)
})

test('pure helpers', () => {
  const helpers = module.__test
  assert.equal(helpers.markerText(3, [{ name: 'x', hostPath: 'C:/x' }, { name: 'y', hostPath: 'C:/y' }]), '附件3： C:/x 附件4： C:/y ')
  assert.equal(helpers.markerText(1, []), '')
  const collected = helpers.collectPasteFiles({ files: [{ name: 'a.png' }] })
  assert.equal(collected.length, 1)
  assert.equal(helpers.collectPasteFiles(null).length, 0)
  assert.equal(helpers.collectDroppedFiles({ files: [{ name: 'x' }], items: [] }).length, 1)
  assert.equal(helpers.wordStart('AAA BBB', 7), 4)
  assert.equal(helpers.wordStart('AAA ', 4), 0)
  assert.equal(helpers.wordEnd('AAA BBB', 0), 3)
  assert.equal(helpers.versionSupported('0.3.0-rc.1'), true)
  assert.equal(helpers.versionSupported('0.3.7'), true)
  assert.equal(helpers.versionSupported('0.4.0'), false)
  assert.equal(helpers.versionSupported('0.2.9'), false)
})
