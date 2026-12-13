# dsh-inline-attachment-paste

DSH Client bundle: pasting or dropping files/images into the composer inserts an
inline label (`附件N： <absolute path> `) at the caret while the built-in handler
attaches the files.

## Types and compatibility

- Client API types come from the real package
  `@deepseek-ai/dsh-client-ui-conversation@0.3.0-rc.1` (devDependency, type-only).
  `src/client.ts` references them with `import(...)` type queries so the emitted
  file stays a classic script.
- Install-time gate: `engines.dsh` = `>=0.3.0-rc.1 <0.4.0` and a
  `peerDependencies` entry on the conversation package. An incompatible DSH
  refuses the install with a readable message.
- Runtime gate: the Client half reads `window.__DSH_BOOT__.release.version`.
  Outside the supported range it registers an "upgrade the plugin" notice in
  `shell.overlay` (fixed banner) and the composer dock instead of the feature, and never throws.
- Every handler and listener body is wrapped: a failing API call is logged with
  the `[inline-attachment-paste]` prefix and swallowed, so the plugin cannot
  take the composer or the page down.

### Visual check of the upgrade notice

Force an unsupported version, reload the page, and screenshot:

```js
// DevTools console
localStorage.setItem('inline-attachment-paste:test-version', '0.2.9')
location.reload()
```

The notice renders in `shell.overlay` (fixed, top center) and also in
`conversation.composer.dock`. Clear the hook afterwards:

```js
localStorage.removeItem('inline-attachment-paste:test-version')
location.reload()
```

A screen capture without the CUA window-capture limitation:

```sh
C:/Users/cloud/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe -c "
from PIL import ImageGrab; ImageGrab.grab().save(r'C:/Users/cloud/Desktop/workspace/notice.png')"
```

## Install

**Plugins → Add plugin** accepts a local directory, a GitHub repository URL, or
an npm package name.

| Source | What to enter |
|---|---|
| Local checkout | `C:\path	o\dsh-inline-attachment-paste` |
| GitHub | `https://github.com/<user>/dsh-inline-attachment-paste` |
| npm | `dsh-inline-attachment-paste` |

For a Git install, `dist/` must be committed (the runtime loads
`dist/client.js`); there is no build step during installation. For npm, run
`npm publish` after `node_modules/typescript/bin/tsc -p .`.

The package declares `engines.dsh` (`>=0.3.0-rc.1 <0.4.0`) and a
`peerDependencies` entry on the conversation package, so an incompatible DSH
refuses the install instead of loading a broken plugin.

## Source and build

- Source of truth: `src/client.ts` (TypeScript).
- Build output: `dist/client.js`, a classic script that calls
  `window.__ModuleLoader__.load`. Do not edit the output by hand.
- Build with the workspace TypeScript install:

```sh
C:/Users/cloud/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node.exe \
  .tooling/node_modules/typescript/bin/tsc -p inline-attachment-paste
```

- Tests: `node --test inline-attachment-paste/test/client.test.mjs` (they load
  `dist/client.js`, so build first).
