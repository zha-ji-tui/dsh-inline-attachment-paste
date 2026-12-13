"use strict";
/**
 * Inline attachment paste — Client half.
 *
 * Loaded by the DSH web module loader, so this file is a classic script that
 * calls `window.__ModuleLoader__.load`. Compiled from TypeScript to
 * `dist/client.js`; edit this file, not the emitted output.
 *
 * Types come from the installed DSH package. `import(...)` type queries keep
 * this file a script: a real `import type` would emit `export {}` and change
 * how the loader treats the bundle.
 */
window.__ModuleLoader__.load({
    id: 'dsh-inline-attachment-paste',
    factory(require) {
        /** The DSH versions whose Client API this build targets. */
        const MIN_DSH = '0.3.0-rc.1';
        const MAX_DSH_EXCLUSIVE = '0.4.0';
        const SUPPORTED_RANGE = `>=${MIN_DSH} <${MAX_DSH_EXCLUSIVE}`;
        /** Report a recoverable plugin failure without ever propagating it. */
        function report(context, error) {
            try {
                console.error(`[inline-attachment-paste] ${context}`, error);
            }
            catch {
                // console itself is unavailable; nothing else to do.
            }
        }
        /** Parse `major.minor.patch[-pre][+build]`, or undefined for anything else. */
        function parseSemver(input) {
            const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(input.trim());
            if (match === null)
                return undefined;
            const [, major, minor, patch, pre] = match;
            if (major === undefined || minor === undefined || patch === undefined)
                return undefined;
            const identifiers = pre === undefined
                ? []
                : pre.split('.').map(part => (/^\d+$/u.test(part) ? Number(part) : part));
            return { major: Number(major), minor: Number(minor), patch: Number(patch), pre: identifiers };
        }
        /** Compare two parsed versions, semver precedence rules. */
        function compareSemver(left, right) {
            for (const key of ['major', 'minor', 'patch']) {
                if (left[key] !== right[key])
                    return left[key] < right[key] ? -1 : 1;
            }
            if (left.pre.length === 0 && right.pre.length === 0)
                return 0;
            // A release outranks any prerelease of the same core version.
            if (left.pre.length === 0)
                return 1;
            if (right.pre.length === 0)
                return -1;
            const length = Math.max(left.pre.length, right.pre.length);
            for (let index = 0; index < length; index += 1) {
                const a = left.pre[index];
                const b = right.pre[index];
                if (a === undefined)
                    return -1;
                if (b === undefined)
                    return 1;
                if (a === b)
                    continue;
                if (typeof a === 'number' && typeof b === 'number')
                    return a < b ? -1 : 1;
                if (typeof a === 'number')
                    return -1;
                if (typeof b === 'number')
                    return 1;
                return a < b ? -1 : 1;
            }
            return 0;
        }
        /** Whether `version` lies inside the supported DSH range. */
        function versionSupported(version) {
            const parsed = parseSemver(version);
            const min = parseSemver(MIN_DSH);
            const max = parseSemver(MAX_DSH_EXCLUSIVE);
            if (parsed === undefined || min === undefined || max === undefined)
                return false;
            return compareSemver(parsed, min) >= 0 && compareSemver(parsed, max) < 0;
        }
        /** Test hook: force a version for the upgrade-notice visual check. */
        const TEST_VERSION_KEY = 'inline-attachment-paste:test-version-v2';
        /** The running DSH release version, read from the Client boot manifest. */
        function readDshVersion() {
            try {
                const forced = globalThis.localStorage?.getItem(TEST_VERSION_KEY);
                if (typeof forced === 'string' && forced !== '')
                    return forced;
            }
            catch {
                // Storage unavailable: fall through to the boot manifest.
            }
            const boot = globalThis.__DSH_BOOT__;
            if (typeof boot !== 'object' || boot === null)
                return undefined;
            const release = boot.release;
            if (typeof release !== 'object' || release === null)
                return undefined;
            const version = release.version;
            return typeof version === 'string' && version !== '' ? version : undefined;
        }
        // ---------------------------------------------------------------------------
        // Pure helpers
        // ---------------------------------------------------------------------------
        /** Clipboard file items that become draft attachments (directories stay built-in @path chips). */
        function collectPasteFiles(clipboardData) {
            const files = [];
            if (clipboardData === null || clipboardData === undefined)
                return files;
            const items = clipboardData.items;
            if (items === undefined || items === null) {
                const list = clipboardData.files;
                if (list !== undefined && list !== null) {
                    for (const file of Array.from(list))
                        files.push(file);
                }
                return files;
            }
            for (const item of Array.from(items)) {
                if (item.kind !== 'file')
                    continue;
                const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
                if (entry !== null && entry !== undefined && entry.isDirectory)
                    continue;
                const file = item.getAsFile();
                if (file !== null)
                    files.push(file);
            }
            return files;
        }
        /** Files of one drop, excluding directory entries. */
        function collectDroppedFiles(transfer) {
            const files = transfer.files === null || transfer.files === undefined ? [] : Array.from(transfer.files);
            const directories = new Set();
            if (transfer.items !== null && transfer.items !== undefined) {
                let index = 0;
                for (const item of Array.from(transfer.items)) {
                    if (item.kind !== 'file')
                        continue;
                    const file = files[index];
                    index += 1;
                    if (file === undefined)
                        continue;
                    const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
                    if (entry !== null && entry !== undefined && entry.isDirectory)
                        directories.add(file);
                }
            }
            return directories.size === 0 ? files : files.filter(file => !directories.has(file));
        }
        /** Absolute host path of one pasted file, or undefined on a served page. */
        function hostPathOf(file) {
            const bridge = typeof __DSH_HOST_PATHS__ === 'undefined' ? undefined : __DSH_HOST_PATHS__;
            if (bridge === null || bridge === undefined || typeof bridge.pathFor !== 'function')
                return undefined;
            try {
                const path = bridge.pathFor(file);
                return typeof path === 'string' && path !== '' ? path : undefined;
            }
            catch {
                return undefined;
            }
        }
        /** One inline label: `附件N： <absolute path> `, falling back to the file name. */
        function attachmentLabel(index, file) {
            const name = hostPathOf(file) ?? (typeof file.name === 'string' ? file.name : '');
            return '附件' + index + '： ' + name + ' ';
        }
        /** Inline label text for attachments starting at `start`. */
        function markerText(start, files) {
            return files.map((file, index) => attachmentLabel(start + index, file)).join('');
        }
        /** Start of the word before `at`, skipping trailing whitespace. */
        function wordStart(text, at) {
            let index = at;
            while (index > 0 && /\s/u.test(text.charAt(index - 1)))
                index -= 1;
            while (index > 0 && !/\s/u.test(text.charAt(index - 1)))
                index -= 1;
            return index;
        }
        /** End of the word after `at`, skipping leading whitespace. */
        function wordEnd(text, at) {
            let index = at;
            while (index < text.length && /\s/u.test(text.charAt(index)))
                index += 1;
            while (index < text.length && !/\s/u.test(text.charAt(index)))
                index += 1;
            return index;
        }
        // ---------------------------------------------------------------------------
        // Client module
        // ---------------------------------------------------------------------------
        const reactCandidate = require('react');
        if (typeof reactCandidate !== 'object' || reactCandidate === null) {
            throw new Error('inline-attachment-paste: the react module is unavailable');
        }
        const React = reactCandidate;
        const { useEffect, useRef } = React;
        const h = React.createElement;
        /** Visible upgrade prompt; rendered instead of the feature when incompatible. */
        function UpgradeNotice(props) {
            const message = props.version === undefined
                ? `内联附件粘贴插件与当前 DSH 不兼容（支持 ${SUPPORTED_RANGE}），请升级插件。`
                : `内联附件粘贴插件与 DSH ${props.version} 不兼容（支持 ${SUPPORTED_RANGE}），请升级插件。`;
            return h('div', {
                role: 'status',
                title: message,
                style: {
                    position: 'fixed',
                    top: '12px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    zIndex: '2147483000',
                    maxWidth: '520px',
                    padding: '8px 14px',
                    borderRadius: '8px',
                    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.18)',
                    fontSize: '13px',
                    lineHeight: '20px',
                    color: 'var(--dsw-alias-text-warning, #b45309)',
                    border: '1px solid var(--dsw-alias-border-warning, #f0c36d)',
                    background: 'var(--dsw-alias-bg-warning, #fff7e6)',
                    pointerEvents: 'none',
                    whiteSpace: 'normal',
                },
            }, message);
        }
        /** Register the upgrade prompt without ever throwing out of apply(). */
        function showUpgradeNotice(ctx, version) {
            const message = `inline-attachment-paste: unsupported DSH ${version ?? '(unknown)'}; supported ${SUPPORTED_RANGE}. Upgrade the plugin.`;
            report('version gate', message);
            const register = (slot) => {
                try {
                    ctx.slots.inject(slot, () => ctx.slots.register({
                        name: slot,
                        id: 'inline-attachment-paste-notice',
                        order: 100,
                    }, () => UpgradeNotice({ version })));
                }
                catch (error) {
                    report(`upgrade notice on ${slot}`, error);
                }
            };
            register('shell.overlay');
            register('conversation.composer.dock');
        }
        function InlineAttachmentPaste(props) {
            const { inputActions } = props;
            const readInput = typeof props.useInput === 'function' ? props.useInput : undefined;
            const usable = readInput !== undefined
                && inputActions != null
                && typeof inputActions.captureInsertion === 'function'
                && typeof inputActions.insertText === 'function';
            const anchorRef = useRef(null);
            const count = readInput === undefined ? 0 : readInput(state => state.attachmentIds.length);
            const draftText = readInput === undefined ? '' : readInput(state => state.draft);
            // The published count is the base for the next label number. A local
            // `added` tracks inserts that have not reached the store yet, and any
            // count change (including a full clear to 0) resets it.
            const counterRef = useRef({ count, added: 0 });
            const stateRef = useRef(null);
            const draftRef = useRef('');
            draftRef.current = draftText;
            stateRef.current = { inputActions };
            if (counterRef.current.count !== count)
                counterRef.current = { count, added: 0 };
            /** Read the caret span defensively, so a changed API never throws. */
            const readSpan = () => {
                try {
                    const span = inputActions.captureInsertion();
                    return typeof span === 'object' && span !== null ? span : undefined;
                }
                catch (error) {
                    report('captureInsertion', error);
                    return undefined;
                }
            };
            const insert = (text, span) => {
                try {
                    return inputActions.insertText(text, span) === true;
                }
                catch (error) {
                    report('insertText', error);
                    return false;
                }
            };
            /**
             * Insert one label per accepted file at the caret. Editing inside the
             * paste/drop dispatch races the built-in handler's Lexical update and
             * leaves stale DOM text behind, so the edit is deferred to a macrotask.
             */
            const insertLabels = (files) => {
                if (files.length === 0)
                    return;
                try {
                    const counter = counterRef.current;
                    const start = counter.count + counter.added + 1;
                    counter.added += files.length;
                    const span = readSpan();
                    const rev = span === undefined ? undefined : span.draftRev;
                    const text = markerText(start, files);
                    setTimeout(() => {
                        try {
                            // The draft moved on (the user already edited or cleared it):
                            // inserting now would resurrect text the user just removed.
                            const live = readSpan();
                            if (live === undefined || live.draftRev !== rev) {
                                counter.added -= files.length;
                                return;
                            }
                            let applied = span !== undefined && insert(text, span);
                            if (!applied) {
                                const fallback = readSpan();
                                if (fallback !== undefined)
                                    applied = insert(text, fallback);
                            }
                            if (!applied)
                                counter.added -= files.length;
                        }
                        catch (error) {
                            report('deferred label insert', error);
                        }
                    }, 0);
                }
                catch (error) {
                    report('label insert', error);
                }
            };
            useEffect(() => {
                try {
                    if (!usable)
                        return undefined;
                    const anchor = anchorRef.current;
                    const card = anchor?.closest?.('[data-composer-card]') ?? null;
                    const editor = card?.querySelector?.('[data-composer-input]') ?? null;
                    if (editor === null)
                        return undefined;
                    const doc = anchor?.ownerDocument ?? editor.ownerDocument;
                    if (doc === null || doc === undefined)
                        return undefined;
                    const onPaste = (event) => {
                        try {
                            if (event.defaultPrevented)
                                return;
                            const files = collectPasteFiles(event.clipboardData);
                            if (files.length === 0)
                                return;
                            const target = typeof event.composedPath === 'function' ? event.composedPath()[0] : event.target;
                            if (target != null && typeof Node !== 'undefined' && target instanceof Node && !editor.contains(target))
                                return;
                            insertLabels(files);
                        }
                        catch (error) {
                            report('paste handler', error);
                        }
                    };
                    const onDrop = (event) => {
                        try {
                            if (event.defaultPrevented)
                                return;
                            const transfer = event.dataTransfer;
                            if (transfer === null || transfer === undefined)
                                return;
                            if (typeof transfer.types?.includes !== 'function' || !transfer.types.includes('Files'))
                                return;
                            // The drop overlay portals to document.body, so the event target
                            // is often outside the card. Address this composer when the drop
                            // hit the card OR the editor still holds focus.
                            const target = typeof event.composedPath === 'function' ? event.composedPath()[0] : event.target;
                            const insideCard = target != null && typeof Node !== 'undefined' && target instanceof Node
                                && (card !== null && card.contains(target) || editor.contains(doc.activeElement));
                            if (!insideCard)
                                return;
                            insertLabels(collectDroppedFiles(transfer));
                        }
                        catch (error) {
                            report('drop handler', error);
                        }
                    };
                    /**
                     * Windows maps Alt+Backspace to the browser's native Undo inside an
                     * editable, which resurrects text the user just deleted. Replace it
                     * with an explicit word delete so the composer never undoes here.
                     */
                    const onKeyDown = (event) => {
                        try {
                            if (!event.altKey || event.ctrlKey || event.metaKey)
                                return;
                            if (event.key !== 'Backspace' && event.key !== 'Delete')
                                return;
                            const target = typeof event.composedPath === 'function' ? event.composedPath()[0] : event.target;
                            if (target == null || typeof Node === 'undefined' || !(target instanceof Node))
                                return;
                            if (!editor.contains(target))
                                return;
                            const span = readSpan();
                            if (span === undefined)
                                return;
                            event.preventDefault();
                            if (typeof event.stopImmediatePropagation === 'function')
                                event.stopImmediatePropagation();
                            const text = draftRef.current;
                            const forward = event.key === 'Delete';
                            const from = span.start === span.end
                                ? (forward ? span.end : wordStart(text, span.start))
                                : span.start;
                            const to = span.start === span.end
                                ? (forward ? wordEnd(text, span.end) : span.end)
                                : span.end;
                            if (from >= to)
                                return;
                            insert('', { ...span, start: from, end: to });
                        }
                        catch (error) {
                            report('alt-delete handler', error);
                        }
                    };
                    doc.addEventListener('keydown', onKeyDown, true);
                    doc.addEventListener('paste', onPaste, true);
                    doc.addEventListener('drop', onDrop, true);
                    return () => {
                        doc.removeEventListener('keydown', onKeyDown, true);
                        doc.removeEventListener('paste', onPaste, true);
                        doc.removeEventListener('drop', onDrop, true);
                    };
                }
                catch (error) {
                    report('listener setup', error);
                    return undefined;
                }
            }, []);
            if (!usable)
                return UpgradeNotice({ version: readDshVersion() });
            return h('span', { ref: anchorRef, style: { display: 'none' } });
        }
        const module = {
            inject: ['slots'],
            apply(ctx) {
                try {
                    const version = readDshVersion();
                    if (version !== undefined && !versionSupported(version)) {
                        showUpgradeNotice(ctx, version);
                        return;
                    }
                    ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
                        name: 'conversation.input.overlay',
                        id: 'inline-attachment-paste',
                        order: 10,
                    }, InlineAttachmentPaste));
                }
                catch (error) {
                    report('apply', error);
                    try {
                        showUpgradeNotice(ctx, readDshVersion());
                    }
                    catch (fallbackError) {
                        report('apply fallback', fallbackError);
                    }
                }
            },
            __test: {
                collectPasteFiles,
                collectDroppedFiles,
                markerText,
                wordStart,
                wordEnd,
                parseSemver,
                compareSemver,
                versionSupported,
                readDshVersion,
            },
        };
        return module;
    },
});
