# Node disaster recovery backup

`th-bkk01.altare.global` runs `restic` hourly against the full Wings volumes
directory and its Wings configuration. The repository is encrypted and stored
under `node-disaster-recovery/th-bkk01` in the offsite bucket. The former
`node-disaster-recovery/sg-sgp01` repository is retained for pre-migration
recovery. These backups are independent of customer initiated panel snapshots.
New server UUID directories are included automatically.

The weekly maintenance timer retains 24 hourly, 14 daily, 8 weekly and 12
monthly snapshots, then prunes unreferenced data and reads 5% of stored data.
Credentials, `NODE_BACKUP_HOST`, and the repository password are in root-only
files under `/etc/altare/` on the node. Keep the separate recovery record away
from the node; without the restic password, the repository cannot be restored.

Status:

```sh
sudo systemctl status altare-node-backup.timer altare-node-backup.service
sudo cat /var/lib/altare-node-backup/last-success
sudo journalctl -u altare-node-backup.service -n 100 --no-pager
```

To list or restore after a node failure, install restic on a replacement host,
set the R2 S3 access variables and `RESTIC_REPOSITORY` from the recovery record,
and use `RESTIC_PASSWORD_FILE` pointing to the recovered password. Then:

```sh
restic snapshots
restic restore latest --target /restore
```

Files will appear under `/restore/var/lib/pterodactyl/volumes/`.
These backups read live game files, so a snapshot may reflect files written at
slightly different instants. Stop a server before restoring its data.
