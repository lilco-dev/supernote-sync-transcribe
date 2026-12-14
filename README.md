# Supernote Sync & Transcribe

Sync your Supernote Cloud notebooks into Obsidian, read them with crisp vector
rendering, and turn handwriting into editable Markdown with AI transcription.

An unofficial community plugin. Not affiliated with or endorsed by Ratta
(Supernote).

## What it does

- **Sync** — mirror your Supernote Cloud notebooks (and other files) into your
  vault, on a schedule or on demand. Multiple Cloud folders, region selection
  for region-locked accounts, and a sync-activity sidebar.
- **Read** — open `.note` notebooks in a fast reader with crisp, anti-aliased
  vector ink, fit-width and fit-page zoom, wheel and keyboard page navigation,
  and page embeds (`![[note#page=N]]`).
- **Transcribe** — turn handwritten pages into Markdown with AI OCR. Bring your
  own endpoint: Mistral OCR, or any OpenAI-compatible chat API. Run it
  automatically after each sync or on demand per note.
- **Edit-safe transcripts** — transcripts are written inside invisible markers.
  Anything you write outside them is yours and is never touched. When you add
  pages on the device, re-syncing regenerates only the changed pages and merges
  them in, so your notes stay put.
- **Export** — export notebooks to Markdown (transcript plus page embeds),
  whole-notebook or per-page, with attachments routed to their own folder.
- **Send back** — optionally send files back to your Supernote through a paired
  folder.

## How it differs from supernote-cloud-sync

Supernote Sync & Transcribe started from
[raaneem's supernote-cloud-sync](https://github.com/raaneem/supernote-cloud-sync)
and has since become its own plugin. The biggest differences:

- **AI transcription is first-class.** Mistral OCR and OpenAI-compatible
  endpoints, with per-note or automatic (post-sync) transcription.
- **Edit-safe transcript merging.** Transcripts live inside invisible
  `<!-- supernote:transcript -->` markers with per-page content fingerprints.
  Re-syncing regenerates only changed pages and merges them into your existing
  note without disturbing your own writing. In Live Preview the markers render
  as thin separator lines.
- **Opinionated vault layout.** Notes mirror to `Supernote/sync`, exports go to
  `Supernote/export`, and attachments to `Supernote/attachments`, each
  configurable.
- **A Markdown export built for notes.** The default export is the transcript
  interleaved with `![[note#page=N]]` page embeds, so a note is readable and
  links back to the source page.
- **Crisp vector rendering.** Page ink is drawn as real vector paths on a canvas
  (anti-aliased), instead of the device's 1-bit raster.
- **Reworked settings and sync sidebar**, and a **sync manifest that propagates
  across devices** (so export and sync work on every machine, not just the one
  that first mirrored).
- The **Automations framework was removed** — transcription is a simple setting
  rather than a rule builder.

## Setup

1. Install the plugin and open its settings.
2. Sign in to Supernote Cloud and pick the Cloud folder(s) to mirror.
3. Choose a **sync location** in your vault (the default is `Supernote/sync`).
4. For transcription, open **Transcription**, choose a provider, and enter your
   endpoint and API key:
   - **Mistral OCR** — point at a Mistral-compatible `/ocr` endpoint (for
     example a Bifrost gateway) with model `mistral-ocr-latest`.
   - **OpenAI** — point at any OpenAI-compatible chat endpoint with a
     vision-capable model.
5. Sync. Notes appear in your vault; open one and use the toolbar to export or
   transcribe, or turn on auto-transcription in settings.

## Credits

Supernote Sync & Transcribe stands on the work of two projects:

- **[supernote-cloud-sync](https://github.com/raaneem/supernote-cloud-sync)** by
  raaneem (GPL-3.0) — the foundation this plugin is built on: the Cloud sync
  engine, notebook reader, and export pipeline.
- **[supernote-obsidian-plugin](https://github.com/philips/supernote-obsidian-plugin)**
  by Brandon Philips (MIT) — the inspiration for drawing notebook ink as vector
  strokes on a canvas for crisp, anti-aliased rendering.
- **[supernote-typescript](https://github.com/philips/supernote-typescript)** —
  the `.note` parsing library that decodes notebooks.

## Contributing

See [Contributing](CONTRIBUTING.md), [Security](SECURITY.md), and the
[Code of Conduct](CODE_OF_CONDUCT.md).

## License

[GPL-3.0-or-later](LICENSE), inherited from supernote-cloud-sync. The canvas
vector-rendering technique is credited to the MIT-licensed
supernote-obsidian-plugin; no MIT-licensed code is bundled.
