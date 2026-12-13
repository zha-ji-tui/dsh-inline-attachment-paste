# Inline attachment paste

Pastes files and images into the composer with an inline marker at the caret.

## Usage

- Focus the message composer and place the caret where the attachment should be referenced.
- Paste one or more files, images, or directories from the clipboard (`Ctrl+V`).
- Files/images: paste or drag files/images into the composer. The draft gains one label per file at the caret, in the form `附件1： <absolute path> ` (for example `附件1： C:/repo/a.png `), and the files appear in the attachment rail. A clipboard image without a host path falls back to its file name.
- Directories: the draft gains an inline `@path` chip at the caret, e.g. `@C:/repo/design/`, so prose such as "产物都在 `@C:/repo/design/` 目录内" keeps its referent in the text.
- Send the message as usual. The model receives the text with markers/paths plus the attached files in the same order.

## Notes

- Plain text pastes are unaffected; only clipboard items of kind `file` are intercepted.
- Non-file clipboard content and pastes outside the composer editor keep their built-in behavior.
- Markers are plain text, not rendered thumbnails. They exist so you can refer to a specific attachment in prose without counting rail positions manually.
- Directory chips need the Desktop host path bridge. On a served Web page no path is available, so a pasted directory inserts nothing (the built-in behavior would also refuse it).
- Image uploads follow the host's existing attachment admission and size limits.
