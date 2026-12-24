# Architecture

How Storage works and why it is built this way. To install it, see the [README](../README.md).

## Overview

```
            browser
                │ HTTPS
        Cloudflare (100 MB per request)
                │
┌───────────────▼────────────────────────────┐
│ app (one container, one Node process)      │
│  site + API  │  job queue   │  disk scan   │
│  ffmpeg, bsdtar, pypdfium2, sharp          │
│  NDLOCR-Lite (reads Japanese, on the CPU)  │
└──┬──────────────┬──────────────────┬───────┘
   │              │                  │ HTTP, internal network
/library       /data           ┌─────▼──────────────────┐
your files     storage.db      │ ollama (optional)      │
in plain       thumbs/         │ translategemma:4b      │
folders                        │ GPU through /dev/dri   │
                               └────────────────────────┘
```

| Part | Choice | Why | Accepted cost |
|---|---|---|---|
| App | SvelteKit + TypeScript, monolith | One language on the server and in the reader, one container | Heavy jobs share the CPU with the site |
| Database | SQLite, through Node's own module | Few users, and the backup is one file | One write at a time |
| Queue | A `job` table in SQLite | No Redis | A single worker, plus one for video |
| Files | Real folders on disk | The collection outlives the app | No automatic deduplication |
| Book reader | [foliate-js](https://github.com/johnfactotum/foliate-js) | Reads EPUB, MOBI, AZW3 and FB2 | Its API is not stable, so `package-lock.json` pins the version |
| Page reader | Own. Artbooks, CBZ and PDF all become page images | One reader and one translator for all three | PDF text cannot be selected here; the original opens in the browser's viewer |
| Japanese OCR | [NDLOCR-Lite](https://github.com/ndl-lab/ndlocr-lite) | Made for books and magazines, vertical and horizontal, no GPU | Hand-drawn or decorated lettering may fail |
| Translation | [TranslateGemma 4B](https://ollama.com/library/translategemma) on Ollama | Translation-only model that fits a 6 GB GPU; nothing leaves the server | Less accurate than a large model |

It is sized for a household: a few accounts, up to about 500,000 files, one server.

## The disk is in charge

- **The disk** defines which files exist and where. You can change it over SSH or Samba.
- **The database** holds what does not fit on disk: metadata, tags, users and progress.
- **Thumbnails, rendered pages and translations** are caches and can be deleted.

The price is a scan that reconciles the two. A file moved outside the app is recognized by inode and creation time, and keeps its tags and progress. That avoids hashing terabytes; in return, something moved in from another disk counts as new.

Naming files by hash, like an object store, would give deduplication and cheap moves, but would leave the collection unreadable without the app.

```
/library
├── .storage-root            guard file: without it nothing is written or deleted
├── alice/                   created with the account
│   ├── Artbooks/
│   │   └── Author - Title/  a folder with a cover and metadata
│   │       ├── 001.jpg
│   │       └── 002.jpg
│   └── Documents/           private
├── bob/
│   └── Books/
├── .tmp/                    uploads in progress
├── .videos/                 browser-friendly video copies; can be rebuilt
└── .trash/                  deleted items, for 30 days, split by account
```

## Folders and privacy

- **A folder is mandatory.** The server refuses (`422`) files at the root or loose in an account folder.
- **Separate areas.** Two accounts can both have a `Photos` folder, and nobody finds out about a private folder through "this name is taken".
- **Private folders** are visible to the owner and the accounts they invite. Guests view and download; only the owner changes anything. This covers everything inside. A private folder inside a shared one has its own guest list. For everyone else it does not exist: no list, search, cover or count shows it, and its address answers `404`.
- **Admins** create and disable accounts. They do not see other people's private folders on the site.

Files and folders are the same object (`node`), so covers, metadata, tags and progress work the same for an EPUB and for an artbook. The schema is in [src/lib/server/db.ts](../src/lib/server/db.ts):

| Table | Holds |
|---|---|
| `user`, `session` | Accounts and sessions. Only the hash of a session is stored |
| `node` | Folders and files: owner, privacy, type, cover, trash, and accent-free search text |
| `share` | Accounts invited to each private folder |
| `metadata`, `node_tag` | Titles, author, artist, link, dates, series data, tags. `edited` lists the fields changed by hand |
| `progress` | Where each person stopped in each work |
| `upload`, `job` | Uploads in progress and the queue (`process`, `extract`, `convert`, `pack`) |
| `translation` | Translation cache, kept for 90 days |

Every query that returns a `node` goes through a single filter:

```
private_to IS NULL OR private_to = :user
  OR EXISTS (SELECT 1 FROM share WHERE folder_id = private_by AND user_id = :user)
```

`private_to` (the owner) and `private_by` (the nearest private folder) are stored on every item, so search does not have to walk the tree. `inherit()` in [nodes.ts](../src/lib/server/nodes.ts) recomputes them, in the same transaction, whenever a folder changes privacy or an item moves. The scan repeats the computation from the root.

**Covers must not leak.** The cover of a visible folder never comes from a private subfolder: only images with the same `private_by` qualify, and `/thumb` filters the cover image itself, not just the folder.

## Artbooks and series

`node.media` says what a folder is: plain, `gallery` (artbook), `manga` or `novel`.

**Importing an archive.** It is extracted to a temporary area and checked, junk is dropped (`__MACOSX`, `Thumbs.db`), a single wrapping folder is removed, and the result moves to its destination in one step. Title and author are suggested from the file name or `ComicInfo.xml`. Pages keep their names and sort naturally (`2` before `10`).

**Order.** Everything sorts by `sort_key`. An order chosen by hand is written into that same column, with a prefix no name can have, so lists, covers, the reader and previous/next all follow it. Renaming keeps it; moving to another folder drops it.

**Volumes.** In a series, each book, CBZ, PDF or image subfolder is a volume. Its number comes from the metadata or, failing that, from the file name, computed on the fly, so renaming is enough to fix it.

**Inherited details.** Author, artist, publisher and tags are read from the series when a volume lacks them, without being copied. Searching for a series tag therefore finds the series, not every volume.

**Artists** are not registered anywhere: the page gathers works whose author, artist or handle matches the name, ignoring accents and case.

**Metadata** comes first from the file itself (EPUB package, `ComicInfo.xml`, PDF properties). An online lookup runs only on request and never overwrites a hand-edited field. The original files are not modified.

## Compacted photos

Optional (`COMPACT_DAYS`). Every night, JPEGs not opened for that long are queued. `pack()` in [compact.ts](../src/lib/server/compact.ts) converts one with `cjxl`, rebuilds it with `djxl` and compares every byte. Only then does the new file replace the old: it is flushed to disk, recorded and renamed in one transaction, and the original is deleted last. A crash in between leaves both files, and the scan prefers the original.

- The state lives in the file name (`.compact.jxl`), so the scan understands it even with an older copy of the database.
- `original()` is the only way to read a photo. It restores a compacted one in place, and simultaneous requests share the work.
- Browsing does not count as opening: thumbnails are separate files.

## Uploads

Cloudflare limits each request to 100 MB on its Free and Pro plans, not each file. The browser sends 32 MB chunks and the server puts them together.

```
browser                                    server
POST /api/uploads {name, 2.1 GB}  ───────► checks free space, creates .tmp/<id>
PUT  ...?offset=0        (32 MB)  ───────► appends to the file
PUT  ...?offset=33554432 (32 MB)  ──╳      connection dropped
GET  /api/uploads/<id>            ───────► "I have 41000000 bytes"
PUT  ...?offset=41000000 (32 MB)  ───────► continues from there
...last chunk                     ───────► size matches → finishes
```

- The offset is the size of the file in `.tmp`; there is no second counter to drift.
- Choosing the same file again resumes an interrupted upload. Uploads idle for 7 days are deleted.
- Finishing renames the file into place on the same disk, never overwriting, then records it and queues the thumbnail. If the app stops in between, the next scan finds the file.

## Translation

```
"Translate" → cached? ──yes──► show
                 │ no
            NDLOCR-Lite (CPU): text blocks with position and reading order
                 │
            TranslateGemma (GPU): one sentence at a time
                 │
            store and show
```

- **The page is not redrawn.** Each sentence is highlighted on the page and listed beside it with the original. This is far lighter than tools that erase and re-typeset text, such as manga-image-translator.
- **Sentence by sentence.** With longer blocks, the model tended to summarize and merge ideas.
- **Selected regions** are cropped from the original at full resolution. If no text is found, the site says so. An earlier version showed the image straight to the model, which then made up text.
- **Proper names** come from optional lists on folders and books. Only names present in the sentence go into the prompt. Names that are also ordinary words, such as 蓮 (lotus), can still fail.
- **Books and PDFs with text** skip the OCR.
- **OCR choice.** On a 133-character handwritten letter, NDLOCR-Lite got 10 characters wrong and GLM-OCR 23. That is a single sample, not a benchmark.

Translations that take over 60 seconds answer `202` and the browser asks again, which stays clear of Cloudflare's response timeout.

## Video

When the browser cannot play a format (HEVC, MKV, AC-3 audio), the server makes an MP4 copy in H.264, at most 1920 pixels on the longer side. If only the container is wrong, nothing is re-encoded. Videos have their own queue so a movie does not hold back other thumbnails.

## Routes

They serve only the site itself and live in [src/routes](../src/routes). Everything needs a session except `/entrar` (sign in) and `/health`. Writes must also come from the site itself (`Origin`) and carry JSON.

| Route | Purpose |
|---|---|
| `/api/nodes`, `/api/nodes/:id`, `/api/nodes/meta` | Create folders; rename, share, set type; edit metadata, one item or many |
| `/api/nodes/move`, `trash`, `restore`, `purge` | Move, trash, restore, delete for good |
| `/api/nodes/:id/extract`, `progress`, `children` | Open an archive as an artbook, save the position, list more items |
| `/api/uploads`, `/api/uploads/:id` | Chunked uploads |
| `/api/translate/text`, `/api/translate/image` | Translate text, a page or a region |
| `/api/lookup` | Search Open Library and Google Books, on request |
| `/api/users`, `/api/admin` | Accounts, scan and retries |
| `/raw/:id`, `/thumb/:id`, `/tela/:id/:page` | The file (with `Range`), its thumbnail, a page at screen size |

## Security

The site shows files from anywhere on the same domain where you are logged in. That is the main risk.

| Risk | Protection |
|---|---|
| Uploaded HTML or SVG stealing a session | `/raw` only displays images (not SVG), video, audio and PDF; everything else downloads. Always `nosniff`, and `CSP: sandbox` on everything but PDF |
| JavaScript or forms inside an EPUB | CSP with `script-src 'self'` across the site, and an API that only accepts JSON, which forms cannot send |
| ZIP with `../`, links or a bomb | Isolated extraction; unsafe names and links are rejected; limits on size, file count and free space |
| Playlists disguised as video | ffmpeg may only open an explicit list of formats |
| Files reachable without login | The session is checked in one place, before every route |
| Private folders leaking | A single filter on every route, and a test that tries the routes with another account |
| Cloudflare caching private files | `Cache-Control: private` and `Cloudflare-CDN-Cache-Control: no-store` |
| Password guessing | Argon2id and attempt limits per address. `CF-Connecting-IP` is only reliable if the server is not reachable directly |
| Bugs in ffmpeg, sharp, bsdtar or the OCR | Container without root or capabilities, and a time limit on each process |
| Ollama exposed on the network | No published port; only the app reaches it |

## Failure handling

- **Unmounted disk:** without `.storage-root` the scan stops and uploads are refused. Compose also refuses to start if the folder is missing. Otherwise an unmounted disk would look like "everything was deleted".
- **Missing file:** marked as missing, and its metadata is kept for 30 days.
- **Failed job:** three attempts, then it is listed with a retry button. A job that was running during three crashes is marked as failed, since the file itself may be the cause.
- **Ollama down:** only new translations fail.
- **Full disk:** an upload is refused at the start if it would leave less than `MIN_FREE_GB`.
- **Health:** `GET /health` checks the database, the guard file and free space. Docker uses it too.

## Interface

Each folder is a shelf, and each work stands on it with its *obi*, the paper band around Japanese books, showing the title and where you stopped. The background is a neutral grey so it does not tint the artwork, and yellow is reserved for actions, selection and uploads. Shippori Mincho is the voice of the work; M PLUS 1 is the voice of the site.

Theme, blurred previews and list view are kept in cookies, so the page arrives right the first time.

## What would change with growth

| Sign | Change |
|---|---|
| Others need to add files to your folder | A permission column in `share` |
| Sending files to people without an account | Public links with an expiry date and password |
| Jobs slow the site down | The same code in a second container, as a worker |
| Frequent "database is locked" errors | PostgreSQL |
| Local translation is not good enough | A larger model on a larger GPU, or an external API |
