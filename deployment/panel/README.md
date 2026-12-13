# Pterodactyl v1.15.1 extension

The three PHP files in this directory add `POST /api/application/servers/{id}/altare-transfer` to Pterodactyl's Application API. The endpoint requires a key with `servers` write permission, verifies that the destination allocations are free on the requested node, then invokes Pterodactyl's own transfer controller. `POST /api/application/servers/{id}/altare-transfer/cancel` uses the same server write permission and asks the source Wings daemon to cancel its outgoing transfer. Wings then reports failure through its normal callback, preserving the source files and releasing destination allocations. An unreachable daemon is reported as a failure; the panel does not pretend that an active transfer has stopped.

The live panel binds these files into the Panel container from `/srv/pterodactyl/extensions`. After changing them, recreate the panel container and run `php artisan route:clear` inside it. `api-application.php` is based on v1.15.1 and should be refreshed when upgrading the Panel image.

Cloud snapshots use Pterodactyl's S3 backup driver. The live Compose configuration sets `APP_BACKUP_DRIVER=s3`, `AWS_DEFAULT_REGION=auto`, `AWS_BACKUPS_BUCKET=altare`, the account's R2 `AWS_ENDPOINT`, and `AWS_USE_PATH_STYLE_ENDPOINT=true`. Credentials are supplied from the root-only Compose environment file and are not stored in this repository.

## Archive detection

`FileObjectTransformer.php` preserves the panel's Unarchive menu for supported archive filenames when MIME sniffing reports generic binary data. Wings continues to validate the actual file format. Install it at `/app/app/Transformers/Api/Client/FileObjectTransformer.php` in the panel container, retaining a backup of the original. Reapply this patch after replacing the panel image.

## Go

Stage `deployment/eggs/egg-go.json` at `/tmp/egg-go.json` inside the panel, then run `scripts/pterodactyl/import-go.php` there. It imports a Go 1.25 runtime into the existing Python nest and preserves existing Go eggs. A plain Alpine installer creates a starter project only when no Go source/module exists; reinstalls preserve uploaded projects. The console's egg sync publishes it in server creation.
