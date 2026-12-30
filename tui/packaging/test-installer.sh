#!/bin/sh
# Exercise the generated installer offline against real release artifacts.
set -eu
out=$(cd "$1" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export out PATH="$tmp:$PATH" EXECUTE_BIN_DIR="$tmp/bin"
cat > "$tmp/uname" <<'SH'
#!/bin/sh
case $1 in -s) echo "${system:-Linux}" ;; -m) echo "$machine" ;; esac
SH
cat > "$tmp/curl" <<'SH'
#!/bin/sh
cp "$out/${4##*/}" "$6"
if [ -n "${corrupt:-}" ]; then echo broken >> "$6"; fi
SH
cat > "$tmp/apk" <<'SH'
#!/bin/sh
if [ "$1" = --version ]; then echo "apk-tools ${apkversion:-3}.0"; exit; fi
for arg do pkg=$arg; done
cmp "$pkg" "$out"/execute-tui-*-x86.apk
SH
printf '#!/bin/sh\necho 0\n' > "$tmp/id"
chmod +x "$tmp"/*
for machine in i386 i486 i586 i686; do
  export machine
  sh "$out/install.sh"
  cmp "$EXECUTE_BIN_DIR/execute" "$out/execute-linux-386"
  rm "$EXECUTE_BIN_DIR/execute"
  sh "$out/install.sh" --apk
  test ! -e "$EXECUTE_BIN_DIR/execute"
done
apkversion=2 sh "$out/install.sh" --apk
cmp "$EXECUTE_BIN_DIR/execute" "$out/execute-linux-386"
for machine in x86_64 aarch64; do
  case $machine in x86_64) arch=amd64 ;; aarch64) arch=arm64 ;; esac
  sh "$out/install.sh"
  cmp "$EXECUTE_BIN_DIR/execute" "$out/execute-linux-$arch"
  system=Darwin sh "$out/install.sh"
  cmp "$EXECUTE_BIN_DIR/execute" "$out/execute-darwin-$arch"
done
if machine=i686 system=Darwin sh "$out/install.sh"; then exit 1; fi
for method in user --apk; do
  if machine=i686 corrupt=1 sh "$out/install.sh" "$method" 2>"$tmp/error"; then exit 1; fi
  grep -q 'Checksum mismatch' "$tmp/error"
done
