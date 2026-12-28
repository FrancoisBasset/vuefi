#!/bin/bash
# Host tests. No access to hardware.
set -euo pipefail
cd "$(dirname "$0")"
repo="${VUEFI_ROOT:-../..}"
mkdir -p out
for part in qualify pci measure handoff; do
    clang -std=gnu11 -O1 -fshort-wchar -Wall -Wextra -Werror -Wno-unused-variable -no-pie \
        -fsanitize=address,undefined -fno-sanitize-recover=all -iquote "$repo/runtime" \
        "test-$part.c" -o "out/test-$part"
    "out/test-$part"
done
if [ "$#" = 2 ]; then
    out/test-qualify "$1" "$2"
fi
