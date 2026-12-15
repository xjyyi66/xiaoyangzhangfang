#!/bin/bash
# 小羊记账 - 域名切换与 HTTPS 一键配置
# 用法：bash /opt/setup-https.sh

set -e

DOMAIN="xiaoyangjizhang.xyz"
EMAIL="317520615@qq.com"
CONF="/etc/nginx/sites-available/ledger"

echo "=============================================="
echo " 1/5  检查 DNS 解析"
echo "=============================================="
RESOLVED=$(getent hosts "$DOMAIN" | awk '{print $1}' | head -1)
if [ -z "$RESOLVED" ]; then
    echo "❌ 域名 $DOMAIN 还没有解析记录"
    echo "   请先在阿里云域名控制台添加 A 记录：@ → 121.40.22.233"
    exit 1
fi
echo "解析结果：$RESOLVED"
if [ "$RESOLVED" != "121.40.22.233" ]; then
    echo "⚠️  解析到的地址不是本机 121.40.22.233，证书可能签发失败"
    echo "   继续执行将可能报错，建议先修正解析"
fi

echo ""
echo "=============================================="
echo " 2/5  修改 Nginx server_name"
echo "=============================================="
if [ ! -f "$CONF" ]; then
    echo "❌ 找不到配置文件 $CONF"
    exit 1
fi
sed -i "s/server_name _;/server_name $DOMAIN;/" "$CONF"
grep "server_name" "$CONF"
nginx -t
systemctl reload nginx
echo "✅ Nginx 已重载"

echo ""
echo "=============================================="
echo " 3/5  安装 certbot"
echo "=============================================="
if command -v certbot >/dev/null 2>&1; then
    echo "certbot 已安装，跳过"
else
    export DEBIAN_FRONTEND=noninteractive
    apt install -y certbot python3-certbot-nginx
fi

echo ""
echo "=============================================="
echo " 4/5  申请证书（Let's Encrypt）"
echo "=============================================="
certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --redirect

echo ""
echo "=============================================="
echo " 5/5  验证 HTTPS"
echo "=============================================="
sleep 2
echo "--- 本机 https ---"
curl -s "https://$DOMAIN/api/health" || echo "本机访问失败"
echo ""
echo "--- 证书信息 ---"
certbot certificates 2>/dev/null | grep -A3 "$DOMAIN" || true

echo ""
echo "=============================================="
echo " 完成。自动续期由 systemd timer 负责："
systemctl list-timers 2>/dev/null | grep certbot || echo "（未找到 timer，手动检查 /etc/cron.d/certbot）"
echo "=============================================="
