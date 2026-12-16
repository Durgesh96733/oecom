# Digital products — operating notes

## Where files live
Uploaded product files are stored in `STORAGE_DIR/digital/` (default `./storage/digital`), under
random names, outside the web root. Only `/api/downloads/<token>` serves them, after checking the
buyer, the order status and the download limit.

- Back this folder up together with the database: an order without its file cannot be delivered.
- In Docker, mount a persistent volume at `/app/storage` (the image sets `STORAGE_DIR` there).
- Run one instance, or share the folder between instances. Object storage is not built yet.
- Upload limit: 10 MB per file. Allowed: PDF, EPUB, ZIP, MP3, MP4/M4V, PNG, JPEG, decided by the
  file's content (the extension must match).

## Secrets
`DOWNLOAD_SIGNING_SECRET` (32+ random characters) signs download links and is the root of the key
that encrypts license keys.

- Rotating it invalidates download links that are already open (they last 15 minutes anyway).
- **If license keys are on**: after rotation, existing keys still validate, but buyers can no
  longer see them in their library or data export. Rotate only if the secret leaked, and export
  the keys first if you need to show them again.

## Downloads
- A link is valid for 15 minutes and only for the signed-in buyer it was made for.
- A download counts when the transfer starts; an interrupted download uses one (no resume).
- Refunded or cancelled orders lose access at once, and their license keys stop validating.
- To give a buyer more downloads, raise `downloadLimit` on their `DownloadGrant` row.

## License-key check for your software
`POST /api/licenses/validate` with `{"key": "XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"}` returns only
`{"valid": true|false}`. It is rate limited (10 requests per minute per client).
