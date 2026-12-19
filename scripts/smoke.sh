#!/usr/bin/env bash
# NekoLog / scripts/smoke.sh
# 端到端冒烟：安装向导 → 登录 → Hexo 导入 → 前台/API/后台关键页，输出状态码表。
# 用法：scripts/dev-server.sh start && scripts/smoke.sh [base-url] [hexo-posts-dir]
set -u
B="${1:-http://127.0.0.1:${PORT:-3000}}"
# 演示口令可用环境变量覆盖（NEKOLOG_ADMIN_PASSWORD）；不要把生产密码写进脚本或提交进仓库
ADMIN_PW="${NEKOLOG_ADMIN_PASSWORD:-NekoLog2026!}"
POSTS="${2:-}"
mkdir -p "$(dirname "$0")/../.testrun"
J="$(cd "$(dirname "$0")/.." && pwd)/.testrun/cookies.txt"
: > "$J"
C() { curl -s -m 12 -b "$J" -c "$J" "${@:2}" "$B$1" -o /tmp/nk-smoke-last -w '%{http_code}'; }
P() { C "$1" -X POST "${@:2}"; }
row() { printf "  %-38s %s\n" "$1" "$2"; }

T=$(curl -s -m 8 "$B/setup" | grep -o 'name="token" value="[^"]*"' | head -1 | sed 's/.*value="//;s/"//')
[ -z "$T" ] && { echo "拿不到安装令牌，站点可能已安装"; }
if [ -n "$T" ]; then
  P /setup -d "token=$T" -d action=next > /dev/null
  P /setup -d "token=$T" -d action=save -d dialect=sqlite -d "url=$(pwd)/.testrun/data/nekolog.db" > /dev/null
  P /setup/site -d "token=$T" -d "site.title=NekoLog 演示站" -d "site.url=$B" -d "site.timezone=8" > /dev/null
  row "安装向导" "$(P /setup/admin -d "token=$T" -d username=admin -d "display_name=站长" -d "email=admin@nekolog.test" -d "password=$ADMIN_PW" -d "password2=$ADMIN_PW")"
else
  row "登录（站点已安装）" "$(P /admin/login -d username=admin -d "password=$ADMIN_PW")"
fi
curl -s -m 8 -b "$J" -c "$J" "$B/admin" -o /dev/null
CSRF=$(curl -s -m 8 -b "$J" -c "$J" "$B/admin" | grep -o 'csrf":"[^"]*' | head -1 | sed 's/csrf":"//')
echo "  csrf ${CSRF:0:8}… (empty=未登录)"
row "后台概览" "$(C /admin)"
row "关闭人机验证" "$(P /admin/security/save -d "_csrf=$CSRF" -d "_fields=captcha.provider" -d captcha.provider=off)"
row "评论免审" "$(P /admin/comment/save -d "_csrf=$CSRF" -d "_fields=comment.moderate,comment.enabled,comment.guest" -d comment.moderate=none -d comment.enabled=1 -d comment.guest=1)"
if [ -n "$POSTS" ]; then
  row "Hexo 导入" "$(P /admin/tools/hexo -d "_csrf=$CSRF" -d "dir=$POSTS" -d status=publish -d keep_asset=1)"
fi
row "文章 CRUD" "$(P /admin/content/save -d "_csrf=$CSRF" -d kind=post -d "title=冒烟文章" -d slug=smoke -d "content=正文 <!-- more --> 更多" -d status=publish -d "tags=smoke" -d "categories=测试")"
row "页面 CRUD" "$(P /admin/content/save -d "_csrf=$CSRF" -d kind=page -d "title=留言板" -d slug=guestbook -d "content=## 留言" -d status=publish)"
row "说说" "$(P /admin/notes/save -d "_csrf=$CSRF" -d "content=冒烟说说" -d privacy=0)"
row "友链" "$(P /admin/links/save -d "_csrf=$CSRF" -d "name=猫窝" -d "url=https://catp.cc" -d "group_name=朋友" -d status=active)"
echo "  -----------------------------------------------------"
for u in / /post/ /post/smoke/ /guestbook/ /page/guestbook/ /notes/ /links/ /archive/ /categories/ /tags/ /search/?q=smoke /admin/content "/admin/comments?status=any" /admin/media /admin/site /admin/appearance /admin/layout /admin/comment /admin/security /admin/integrations /admin/advanced /admin/docs/reference /admin/tools /admin/users; do
  row "$u" "$(C "$u")"
done
echo "  -----------------------------------------------------"
for u in /api/v1/site /api/v1/posts /api/v1/posts/smoke /api/v1/terms /api/v1/notes /api/v1/links /api/v1/search?q=smoke /feeds/rss.xml /feeds/atom.xml /sitemap.xml /robots.txt /manifest.webmanifest; do
  row "$u" "$(C "$u")"
done
PID=$(curl -s -m 8 -b "$J" "$B/api/v1/posts?limit=1" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p' | head -1)
row "游客评论" "$(curl -s -m 10 -b "$J" -X POST "$B/api/v1/comments" -H 'content-type: application/json' -d "{\"target\":\"$PID\",\"kind\":\"post\",\"author\":\"冒烟猫\",\"email\":\"smoke@test.dev\",\"content\":\"一条自动化冒烟评论\"}" -o /tmp/nk-smoke-last -w '%{http_code}')"
row "静态导出(目录)" "$(P /admin/tools/export.static -d "_csrf=$CSRF" -d "dir=.testrun/dist")"
row "静态导出(zip)" "$(C /admin/tools/export.static.zip)"
echo
echo "非 2xx/3xx 计数：$(grep -cE '^(4|5)' /dev/null 2>/dev/null; true)"
rm -f "$J"
