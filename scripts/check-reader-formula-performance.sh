#!/usr/bin/env bash
# Run just the private formula-heavy EPUB scenario against an existing candidate.
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
repo_root="$(cd -- "$script_dir/.." && pwd -P)"
metadata="$repo_root/fixtures/local/logic-heavy-ch095/.atha-reader-sample.json"
epub=
options=()

usage() {
  printf '%s\n' 'Usage: scripts/check-reader-formula-performance.sh --application PATH --epub PATH [options]' \
    '  --metadata PATH overrides the private logic-heavy-ch095 sidecar.' \
    '  Pass --fixtures, --minimum-formulas, --minimum-pages, --gesture-warmups,' \
    '  --gesture-measurements, --software-compositing or --cpu-painting as needed.'
}

while (($#)); do
  case "$1" in
    --epub|--metadata|--application|--fixtures|--minimum-formulas|--minimum-pages|--gesture-warmups|--gesture-measurements)
      [[ -n ${2-} && $2 != --* ]] || { usage >&2; exit 2; }
      case "$1" in
        --epub) epub=$2 ;;
        --metadata) metadata=$2 ;;
        *) options+=("$1" "$2") ;;
      esac
      shift 2 ;;
    --software-compositing|--cpu-painting) options+=("$1"); shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done

[[ -n $epub ]] || { usage >&2; exit 2; }
exec bash "$script_dir/check-reader-linux.sh" formula \
  --formula-epub "$epub" --formula-metadata "$metadata" "${options[@]}"
