# Storage

A self-hosted library for photos, videos, files, books, manga and artbooks, with a built-in reader and Japanese translation. Everything stays on your server, and nothing is visible without logging in.

![Home page: each folder is a shelf](docs/images/home.jpg)

> The interface is in Brazilian Portuguese. Code, comments and documentation are in English; this README gives the button names as they appear on screen.

## Features

- **Real folders on disk.** Your collection stays in ordinary folders, readable without the app. The database only holds metadata, tags, progress and accounts.
- **Accounts and private folders.** Each account has its own area. A folder can be open to every account, private, or shared with the accounts you pick.
- **Artbooks, manga and light novels.** A ZIP, CBZ or RAR becomes a folder with a cover and ordered pages. A series page shows volumes in order, what you have read, and what is missing.
- **Reader.** EPUB, MOBI, AZW3, FB2, CBZ, PDF and image folders, one page, two pages or continuous scroll, in either direction. It remembers where you stopped.
- **Japanese translation, on your own hardware.** Translate a page, a selected region, a sentence or a whole chapter to Portuguese or English. The original always stays next to the translation.
- **Metadata.** Author, artist, handle, original link, date, event, tags and covers, editable one by one or in batches. Each artist gets a page.
- **Large uploads behind Cloudflare.** Files are sent in 32 MB chunks and resume after a dropped connection, so the 100 MB request limit does not apply to file size.
- **Video.** Formats the browser cannot play get an MP4 copy, converted on an Intel or AMD GPU when there is one. The original is never changed.
- **Zoom and page order.** Zoom with the wheel, a pinch or a double click, and drag to move around. Pages follow the file names, and you can put them in any other order.
- **Lossless space saving (optional).** JPEG photos nobody opens for a while take about 20% less space, and come back byte for byte when someone opens them.
- **Safety nets.** 30-day trash with undo, nightly database copy, and a guard against writing to an unmounted disk.

![Series page with volumes](docs/images/series.jpg)

## Requirements

- An x86-64 Linux server with [Docker and the Compose plugin](https://docs.docker.com/engine/install/). It is developed and run on Debian.
- Optional: an Intel or AMD GPU for video conversion and translation. Everything also works on the CPU, only slower.

## Installation

Run these commands in the project folder.

**1. Configure.** Copy the example and set `LIBRARY_PATH` (your disk), `ORIGIN` (the site's address) and `PUID`/`PGID` (the output of `id`).

```bash
git clone https://github.com/PgLESv/storage.git && cd storage
cp .env.example .env
nano .env
```

**2. Prepare the folders.** Replace `/mnt/disk/storage` with your `LIBRARY_PATH`, and `1000:1000` if your `id` is different. The `.storage-root` file is a guard: without it, the app assumes the disk is not mounted and neither writes nor deletes anything.

```bash
mkdir -p data
sudo mkdir -p /mnt/disk/storage
sudo touch /mnt/disk/storage/.storage-root
sudo chown 1000:1000 data /mnt/disk/storage /mnt/disk/storage/.storage-root
```

**3. Start it.** The first build takes a while: it downloads a few hundred MB for the Japanese text reader.

```bash
docker compose up -d --build
```

**4. Create your account.** The command prints a temporary password. Change it on the site by clicking your name. Create the other accounts there too, under *Contas e servidor*.

```bash
docker compose exec app node src/cli.ts alice
```

Run the same command to get a new password if you forget yours.

### Behind Cloudflare

Point the tunnel (`cloudflared`) to `http://localhost:3000`. Do not add a cache rule for this address.

Without Cloudflare, leave `ADDRESS_HEADER=` empty, use `LISTEN=0.0.0.0:3000`, and set `ORIGIN` to the address you type, such as `http://192.168.0.10:3000`. Over plain HTTP the password travels unencrypted, so keep that to a network you trust.

### Translation (optional)

Start Ollama as well and download the model (3.3 GB):

```bash
docker compose --profile translate up -d
docker compose exec ollama ollama pull translategemma:4b
```

After translating something, check whether the GPU is in use. The `PROCESSOR` column should say `GPU`:

```bash
docker compose exec ollama ollama ps
```

Intel Arc cards need kernel 6.2 or newer. Debian 13 is fine; Debian 12 needs the backports kernel.

### GPU

Set `RENDER_GID` in `.env` to the number this command prints:

```bash
getent group render
```

If the server has no `/dev/dri`, delete the `devices` and `group_add` lines from `docker-compose.yml`.

## Usage notes

- **Copying files directly.** Use SSH or Samba to copy into a folder of an account, such as `LIBRARY_PATH/alice/Artbooks/`. The app picks files up within 30 minutes, or at once through *Contas e servidor → Procurar arquivos agora*. Files outside a folder are ignored and listed there as a warning.
- **Folder types.** Choose artbook, manga or light novel under *Editar pasta → Tipo*. In a series, each EPUB, PDF, CBZ or image subfolder is a volume.
- **Volume numbers** come from the file name, such as `Vol 3`, `v03`, `第3巻` or `Title 03`. Roman numerals are not recognized; fix those under *Editar dados*.
- **Page order.** Pages sort by file name, with `2` before `10` and a file named `cover` first. *Ordenar páginas* changes that; the files keep their names, and new ones go last. CBZ and PDF keep their own order.
- **Proper names.** A list such as `霧島結衣 = Yui Kirishima` on a folder or book keeps names consistent in its translations.
- **Private is not encrypted.** Anyone with access to the server, the disk or the backup can read the files.

## Compacting old photos

Off by default. With `COMPACT_DAYS=30` in `.env`, JPEG photos nobody has opened for 30 days are kept as lossless JPEG XL. Each one is rebuilt and compared with the original before the original is removed, and skipped if it would save less than 5%. Opening a photo brings the original file back, which took 1 to 2 seconds in our tests; the count then starts over.

On the disk, `photo.jpg` becomes `photo.jpg.compact.jxl`. The site keeps showing `photo.jpg`. To recover the files without the app, install `libjxl-tools` and run this in the folder. It leaves the compacted files in place:

```bash
find . -name '*.compact.jxl' -exec sh -c 'djxl "$1" "${1%.compact.jxl}"' _ {} \;
```

PNG and other formats are never touched: they could not be restored to the exact same file.

## Backup

Every night the app writes a sound copy of the database to `data/backup/storage.db`. Send that copy and your files to **another** disk or machine, for example with [restic](https://restic.net):

```bash
restic -r /mnt/backup/storage backup /mnt/disk/storage data/backup --exclude /mnt/disk/storage/.tmp --exclude /mnt/disk/storage/.videos
```

To restore, put the files back and then the database:

```bash
docker compose stop app
rm -f data/storage.db data/storage.db-wal data/storage.db-shm
cp -p data/backup/storage.db data/storage.db   # -p keeps the owner; without it the app cannot write
docker compose start app
```

## Updating and troubleshooting

```bash
git pull && docker compose up -d --build   # update
docker compose logs -f app                 # what is going on
docker compose ps                          # "unhealthy" = disk not mounted, no space, or a database problem
```

## Development

Needs Node 26. `ffmpeg`, `bsdtar` and Python with `pypdfium2` and NDLOCR-Lite are optional: without them, only video, archives, PDF and image reading fail. The settings are in [src/lib/server/config.ts](src/lib/server/config.ts).

```bash
npm ci
mkdir -p dev/library && touch dev/library/.storage-root
node src/cli.ts alice
npm run dev
```

Before sending a change:

```bash
npm run check && npm run build && npm test
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how it works and why.

## Limitations

- The translation helps you understand a text; it does not redraw the page. It makes mistakes, mostly with handwriting and proper names.
- There are no public links, mobile app or OPDS feed.
- Guests of a shared folder can view and download, but not add or change files.

## Credits

- [foliate-js](https://github.com/johnfactotum/foliate-js) (MIT), the book reader
- [NDLOCR-Lite](https://github.com/ndl-lab/ndlocr-lite) by the National Diet Library of Japan (CC BY 4.0), the Japanese text reader
- [TranslateGemma](https://ollama.com/library/translategemma) by Google (Gemma terms), the translation model
- [M PLUS 1](https://fonts.google.com/specimen/M+PLUS+1) and [Shippori Mincho](https://fonts.google.com/specimen/Shippori+Mincho) (OFL), the typefaces

## License

[MIT](LICENSE)
