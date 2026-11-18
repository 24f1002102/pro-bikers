# Existing products backup

A read-only snapshot of every row in the ProBikers product table, taken before further catalogue changes.

| | |
|---|---|
| **Export date** | 2026-10-27 (09:26 UTC) |
| **Source** | Supabase table `db_products` (the project configured in the app's `.env` as `VITE_SUPABASE_URL`) |
| **Records** | **186** (source count before export: 186, after export: 186, records in file: 186) |
| **Fields per record** | 19: `id`, `name`, `brand`, `category`, `type`, `price`, `original_price`, `description`, `images`, `specifications`, `stock_quantity`, `stock_status`, `tag`, `size`, `color`, `is_active`, `created_at`, `on_sale`, `variant_stock` |
| **Composition** | 149 accessories, 24 bikes, 12 apparel, 1 component; all 186 rows have `is_active = true`; 114 rows have at least one image URL |
| **File size / SHA-256** | 288,123 bytes / `428677d5c9ad69859ee44cdcf4de4e2389c36c95a0839b86c617611a60696dd9` |

## Files

| File | Contents |
|---|---|
| `products_backup.json` | All 186 records as a JSON array, every column, ordered by `id` |
| `db_products_columns_observed.json` | The columns found in the data, with value types and how many rows have a non-null value |
| `export-products.mjs` | The script that produced the backup (read-only, see below) |
| `README.md` | This file |

No credentials are stored here. The export script reads the Supabase URL and public key from `.env` at run time and never writes or prints them. The output files were scanned and contain none of the `.env` values.

## How the backup was made

1. Confirmed the table exists and read its columns. The database's own schema description needs an admin key, which was not used, so the columns were taken from the exported rows and compared with the documented schema in `supabase_schema.sql`: the same 19 columns, none extra, none missing.
2. Read the source row count (`Prefer: count=exact`) before exporting.
3. Fetched every row with `select=*`, paged and ordered by `id`.
4. Read the count again afterwards to catch any change during the export.
5. Wrote the JSON and verified it: parsed back successfully, 186 records, 186 unique ids, every column present in every record, counts match the source.

Only `GET` requests are made. The script cannot insert, update or delete anything, and no database record, schema or website file was changed.

## Repeating the backup

From the project root, with `.env` in place:

```
node "existing products backup/export-products.mjs"
```

This overwrites `products_backup.json` and `db_products_columns_observed.json` and prints the counts and checksum. Copy the folder first if you want to keep this snapshot.

## Restoring (not performed)

To restore a row after a bad change, look up its record by `id` in `products_backup.json` and re-insert or update it in Supabase with the same values (using `id` as the key keeps existing links working). Restoring the whole table should be done in the Supabase SQL editor or with a reviewed script, never by re-running the export.

## Limitations

- **Visibility:** the export used the site's public (anon) key, so it contains the rows that key can read. The repository's schema grants public access to this table, which is why it can read all of them, but the live access rules were not inspected. A row hidden from the public key would not appear in either the count or the file.
- **Data only:** the backup does not include the table definition or access policies, other tables (orders, enquiries, service requests and so on), or uploaded files in the `product-images` storage bucket. Image fields hold URLs, mostly to third-party sites, and the images themselves are not copied.
- **Point in time:** it reflects the table at the export time above. Later edits are not captured.
- **Sensitive data:** the file is business data (prices, stock). Keep it out of public repositories; it is not excluded by `.gitignore`.
