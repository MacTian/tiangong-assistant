#!/bin/bash
# 只创建一个占位示例文件；不会覆盖已有的 .env.local，也不包含可用凭据。
set -euo pipefail
target="${1:-.env.local.example}"
if [ -e "$target" ]; then
  echo "拒绝覆盖已存在的 $target；如确实需要示例，请显式指定新文件名。" >&2
  exit 1
fi
cp .env.example "$target"
echo "已创建占位环境变量文件：$target。请填入自己的真实配置。"
