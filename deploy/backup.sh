#!/bin/bash
# 账本数据库每日备份
# 部署：crontab -e 加入
#   0 3 * * * /bin/bash /opt/ledger-server/backup.sh >> /var/log/ledger-backup.log 2>&1

set -e

DB="/opt/ledger-server/data/ledger.db"
DIR="/opt/ledger-server/backups"
KEEP_DAYS=14

mkdir -p "$DIR"

STAMP=$(date +%Y%m%d-%H%M%S)

# 用 sqlite 的 .backup 命令，运行中也能安全备份（直接 cp 可能拷到写了一半的文件）
sqlite3 "$DB" ".backup '$DIR/ledger-$STAMP.db'"
gzip -f "$DIR/ledger-$STAMP.db"

# 清掉过期备份
find "$DIR" -name 'ledger-*.db.gz' -mtime +$KEEP_DAYS -delete

SIZE=$(du -h "$DIR/ledger-$STAMP.db.gz" | cut -f1)
COUNT=$(ls -1 "$DIR"/ledger-*.db.gz 2>/dev/null | wc -l)
echo "$(date '+%Y-%m-%d %H:%M:%S') 备份完成 $STAMP（${SIZE}），现存 ${COUNT} 份"
