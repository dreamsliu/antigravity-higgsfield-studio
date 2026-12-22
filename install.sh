#!/usr/bin/env bash
set -euo pipefail

REPO="dreamsliu/antigravity-higgsfield-studio"
FALLBACK_URL="https://github.com/${REPO}/releases/download/v1.0.0/higgsfield-studio-v1.0.0.zip"
PLUGINS_DIR="${HOME}/.gemini/config/plugins"
TARGET_DIR="${PLUGINS_DIR}/higgsfield-studio"
TMP_DIR="$(mktemp -d)"

cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT

echo "Installing Higgsfield Studio for Antigravity..."

ZIP_URL=""
if command -v python3 >/dev/null 2>&1; then
  ZIP_URL="$(curl -fsSL --connect-timeout 8 "https://api.github.com/repos/${REPO}/releases/latest" 2>/dev/null \
    | python3 -c "import sys, json; d=json.load(sys.stdin); print(next((a['browser_download_url'] for a in d.get('assets',[]) if a.get('name','').endswith('.zip')), ''))" 2>/dev/null || true)"
fi
if [ -z "${ZIP_URL}" ]; then
  ZIP_URL="${FALLBACK_URL}"
fi

echo "Downloading: ${ZIP_URL}"
curl -fsSL --connect-timeout 15 -L "${ZIP_URL}" -o "${TMP_DIR}/plugin.zip"

mkdir -p "${TMP_DIR}/extract" "${PLUGINS_DIR}"
unzip -q -o "${TMP_DIR}/plugin.zip" -d "${TMP_DIR}/extract" || [ $? -eq 1 ]

SRC_DIR="${TMP_DIR}/extract/higgsfield-studio"
if [ ! -f "${SRC_DIR}/plugin.json" ]; then
  echo "Error: invalid package layout (missing higgsfield-studio/plugin.json)." >&2
  exit 1
fi

# Preserve user data across upgrades
if [ -d "${TARGET_DIR}/.data" ]; then
  mv "${TARGET_DIR}/.data" "${TMP_DIR}/preserved_data"
fi
rm -rf "${TARGET_DIR}"
mv "${SRC_DIR}" "${TARGET_DIR}"
if [ -d "${TMP_DIR}/preserved_data" ]; then
  mv "${TMP_DIR}/preserved_data" "${TARGET_DIR}/.data"
fi

for req in "plugin.json" "mcp_config.json" "dist/index.html" "server/bundle.mjs"; do
  if [ ! -f "${TARGET_DIR}/${req}" ]; then
    echo "Error: missing required file ${req} after install." >&2
    exit 1
  fi
done

AGY_BIN=""
if command -v agy >/dev/null 2>&1; then
  AGY_BIN="$(command -v agy)"
else
  for cand in \
    "${HOME}/.local/bin/agy" \
    "/opt/homebrew/bin/agy" \
    "/usr/local/bin/agy" \
    "/Applications/Antigravity.app/Contents/MacOS/agy"; do
    if [ -x "${cand}" ]; then
      AGY_BIN="${cand}"
      break
    fi
  done
fi
if [ -n "${AGY_BIN}" ]; then
  "${AGY_BIN}" plugin validate "${TARGET_DIR}" --strict || true
fi

echo ""
echo "Installed to: ${TARGET_DIR}"
echo "Next steps:"
echo "  1. Ensure the official Higgsfield plugin is installed & signed in (Plugins Manager)."
echo "  2. Restart/refresh Antigravity and open '+' -> 'Higgsfield Studio'."
echo ""
echo "安装完成！请确保已在插件市场登录官方 Higgsfield 插件，重启 Antigravity 后在对话右侧 '+' -> 'Higgsfield Studio' 打开即可。"
