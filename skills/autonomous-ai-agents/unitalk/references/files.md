# Local file delivery and previews

## Prepare the deliverable

1. Use the appropriate document or artifact skill to create and validate the requested file. Resolve paths in the current collaborator's authorized workspace; do not hardcode another instance's home or copy a path from an example.
2. Deliver the final requested artifact, not an intermediate rendering or a placeholder. Confirm creation succeeded and the file is present and readable; use format-appropriate validation. Rely on a tool's verified write when sufficient rather than rereading solely to confirm it landed. For a delegated artifact, independently verify the returned file before delivering it.
3. Expose only files the user is authorized to receive. Do not attach credentials, private configuration, other users' files, directories, or working files merely because their paths appear in a technical explanation. If a directory is requested as a download, create an authorized archive first.

## Render a downloadable attachment

Use a standalone line in the final response:

```text
MEDIA:/absolute/path/to/the-actual-file.ext
```

The code fence here illustrates syntax; do not put the actual delivery line in a code fence or inline code. Put a short description on a separate line if needed. Use the actual absolute path, without surrounding quotes, Markdown links, list markers, or trailing punctuation. Keep each attachment on its own line.

Do not deliver a local file only as a bare path, `[Download](local-path)`, `[Download](MEDIA:...)`, a `file://` URL, or an invented web download URL. The Unitalk interface interprets MEDIA to render media inline or a file card with download/preview controls as supported by the file type. This applies to documents, spreadsheets, presentations, PDFs, text, archives, images, audio, and video.

For an updated artifact, deliver the updated file again using MEDIA. A preview or a sentence saying 'created successfully' does not replace the attachment. Keep genuine remote HTTP(S) links distinct from local attachments.

## Open the appropriate preview

- For user-facing final deliverables, automatically open the main artifact in the current interface's supported preview unless the user opts out. Do not open every intermediate file or every file in a large batch.
- Discover and inspect the available preview tool. In Unitalk Desktop/Webapp sessions exposing `desktop_preview`, call it with `action="open"` and `url` set to the actual file path; an optional `label` names the tab. These arguments are tool inputs, not the MEDIA delivery line.
- Open HTML pages/apps in the preview pane. For supported documents, text, and other formats, use the corresponding native file preview. Media may also render inline from MEDIA. Do not execute scripts, binaries, or archive contents just to produce a preview, or publish private files to a public hosting/conversion service.
- If a format has no supported preview, provide the original download. A safe local preview conversion may be used when appropriate and supported, but label it as a preview and retain the original requested format.
- Inspect the preview tool result and, where supported, read the pane state to confirm the target. An accepted open request is not proof that document pages rendered correctly. Report failures without claiming a visual inspection that was not performed.
- In headless, scheduled, or other sessions without a preview interface, use that channel's supported artifact delivery and state any relevant limitation. Do not invent a preview capability.

## Completion and recovery

Finish with the requested file attachments in the chat even when the pane is open. A verified file on disk does not prove the user successfully downloaded it. If a card does not appear, first correct the response to a standalone MEDIA line for the existing verified artifact. If the card appears but retrieval fails, check the exact file path, permissions, and supported serving scope; do not bypass access controls or alter unrelated profiles. Distinguish file-generation, attachment-rendering, download, and preview failures.
