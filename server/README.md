# 部署手册（阿里云 ECS · Ubuntu 22.04）

> 项目路径约定：`/opt/ledger-server`，进程守护用 PM2，反代用 Nginx。

## 0. 前置

- 实例：`i-z1bp1dqwwmvn0nf437mkuiz`（华东1 杭州，2C2G）
- 公网 IP：`121.40.22.233`
- 安全组入方向：22 / 80 / 443

## 1. 安装环境

```bash
apt update && apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs build-essential python3 nginx
npm install -g pm2
node -v && nginx -v
```

## 2. 上传代码

本地执行（在 `ledger-server` 的上一级目录）：

```bash
scp -r ledger-server root@121.40.22.233:/opt/
```

或先在服务器建目录，本地 `scp` 传压缩包：

```bash
tar -czf ledger-server.tar.gz ledger-server
scp ledger-server.tar.gz root@121.40.22.233:/opt/
# 服务器上
cd /opt && tar -xzf ledger-server.tar.gz && rm ledger-server.tar.gz
```

## 3. 安装依赖并配置

```bash
cd /opt/ledger-server
npm install --omit=dev
cp .env.example .env
```

编辑 `.env`：

```bash
nano .env
```

- `WX_APPID` / `WX_SECRET`：小程序后台「开发管理 → 开发设置」
- `JWT_SECRET`：用 `openssl rand -hex 32` 生成
- 其余保持默认

```bash
chmod 600 .env
```

## 4. 启动

```bash
cd /opt/ledger-server
pm2 start app.js --name ledger-api
pm2 save
pm2 startup        # 按提示执行它输出的那行命令，实现开机自启
pm2 logs ledger-api
```

自检：

```bash
curl http://127.0.0.1:3000/api/health
# 期望：{"ok":true,"time":"..."}
```

外网自检（本地电脑执行）：

```bash
curl http://121.40.22.233:3000/api/health
```

> 如果外网不通，检查安全组是否放行 3000 端口（调试期临时放行，上线后关闭）。

## 5. Nginx 反代（备案通过后启用域名）

`/etc/nginx/sites-available/ledger`：

```nginx
server {
    listen 80;
    server_name xiaoyangjizhang.xyz;

    client_max_body_size 5m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
ln -s /etc/nginx/sites-available/ledger /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
```

## 6. HTTPS

```bash
apt install -y certbot python3-certbot-nginx
certbot --nginx -d xiaoyangjizhang.xyz
# 自动续期（certbot 会装 timer，验证：systemctl list-timers | grep certbot）
```

## 7. 小程序侧配置

「开发管理 → 开发设置 → 服务器域名」→ request 合法域名填：

```
https://xiaoyangjizhang.xyz
```

⚠️ 域名必须已完成 ICP 备案，否则保存会提示校验失败。

## 8. 数据备份

SQLite 是单文件，备份就是拷文件：

```bash
# 每天 3 点备份，保留 14 天
crontab -e
0 3 * * * sqlite3 /opt/ledger-server/data/ledger.db ".backup '/opt/backup/ledger-$(date +\%F).db'" && find /opt/backup -name "ledger-*.db" -mtime +14 -delete
```

先建目录并装 sqlite3 命令行：

```bash
apt install -y sqlite3 && mkdir -p /opt/backup
```

## 9. 常用运维

```bash
pm2 status                # 进程状态
pm2 logs ledger-api       # 实时日志
pm2 restart ledger-api    # 重启
nginx -t                  # 检查配置
```

## 安全清单

- [ ] 改了 SSH 端口或禁用了密码登录（改密钥）
- [ ] 安全组只开 22 / 80 / 443
- [ ] 3000 端口不对公网开放（走 Nginx 反代）
- [ ] `.env` 权限 600，且不在版本库里
- [ ] 装了 fail2ban（`apt install -y fail2ban`）
- [ ] 阿里云「费用中心」设了余额预警
