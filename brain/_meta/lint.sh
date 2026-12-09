#!/usr/bin/env bash
# lint.sh - validate a brain's invariants from its manifest. Exit 0 = clean, 1 = errors.
#
# Usage: bash lint.sh [brain-dir]   (defaults to the current directory)
#
# Manifest lines it reads:
#   category <dir> <prefix1,prefix2,...> <body_cap_lines>
#   singleton <name> <max_lines>            # name without .md; 0 = no line cap
#   forbid_emdash = yes|no                  # bans the U+2014 character everywhere
# Checks: filename prefix in the category's allowed set, kebab-case names,
# required frontmatter (type/created/verified/status/summary), type==prefix,
# summary present + <=120 chars + single line, ISO dates, body under the cap,
# a "## Related" section, every note listed in its map, every wikilink resolves,
# archived notes are superseded with a resolving superseded-by, and (optionally)
# no em-dash anywhere.
set -u

BRAIN="${1:-.}"
cd "$BRAIN" 2>/dev/null || { echo "lint: brain dir not found: $BRAIN" >&2; exit 1; }
[ -f manifest ] || { echo "lint: no 'manifest' in $BRAIN" >&2; exit 1; }

errors=0
err() { echo "ERROR $1"; errors=$((errors + 1)); }

frontmatter() { awk '/^---$/{n++; next} n==1{print} n>=2{exit}' "$1"; }
body_lines()  { awk '/^---$/{n++; next} n>=2{c++} END{print c+0}' "$1"; }
fm_val()      { frontmatter "$1" | grep -m1 "^$2:" | sed "s/^$2:[[:space:]]*//"; }
# resolve a note reference (with or without a trailing .md) to a live note path
find_note()   { local n=${1%.md}; find $CAT_DIRS -name "${n}.md" 2>/dev/null; }

# manifest directives (strip any inline "# comment" from key = value lines)
mf_kv() { awk -F'[[:space:]]*=[[:space:]]*' -v k="$1" '$1==k{v=$2; sub(/[[:space:]]*#.*/,"",v); sub(/[[:space:]]+$/,"",v); print v; exit}' manifest; }
categories_dirs=$(awk '$1=="category"{print $2}' manifest)
FORBID_EMDASH=$(mf_kv forbid_emdash)

# category dirs list, space-separated, for the wikilink/map loops
CAT_DIRS="$categories_dirs"

check_note() { # $1=file  $2=allowed-prefixes-regex  $3=body-cap
  local f=$1 allow=$2 cap=$3 base prefix t s st sup dv
  base=$(basename "$f" .md)
  prefix=${base%%-*}

  echo "$prefix" | grep -Eq "^($allow)$" \
    || { err "$f: filename prefix '$prefix' not allowed here (expected: $allow)"; return; }
  echo "$base" | grep -Eq '^[a-z0-9]+(-[a-z0-9]+)+$' \
    || err "$f: filename is not kebab-case"
  head -1 "$f" | grep -q '^---$' || { err "$f: missing frontmatter"; return; }
  [ "$(grep -c '^---$' "$f")" -ge 2 ] || { err "$f: frontmatter fence never closed (need a second '---')"; return; }

  for key in type created verified status summary; do
    frontmatter "$f" | grep -q "^$key:" || err "$f: missing required key '$key'"
  done
  for key in created verified; do
    dv=$(fm_val "$f" "$key")
    echo "$dv" | grep -Eq '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' \
      || err "$f: $key '$dv' is not a YYYY-MM-DD date (unfilled template?)"
  done

  t=$(fm_val "$f" type)
  echo "$t" | grep -Eq "^($allow)$" || err "$f: type '$t' not in this category's set ($allow)"
  [ "$t" = "$prefix" ] || err "$f: type '$t' does not match filename prefix '$prefix'"

  s=$(fm_val "$f" summary)
  [ -n "$s" ] || err "$f: summary is empty"
  [ "${#s}" -le 120 ] || err "$f: summary is ${#s} chars (max 120)"
  [ "$(frontmatter "$f" | grep -c '^summary:')" -le 1 ] || err "$f: multiple summary lines"

  st=$(fm_val "$f" status)
  [ "$st" = "superseded" ] && err "$f: status superseded but still in the live tree (mv to archive/)"

  sup=$(fm_val "$f" supersedes)
  if [ -n "${sup:-}" ]; then
    find_note "$sup" | grep -q . \
      && err "$f: supersedes '$sup' which is still live (mv it to archive/)"
  fi

  [ "$(body_lines "$f")" -le "$cap" ] || err "$f: body is $(body_lines "$f") lines (max $cap)"
  grep -q '^## Related' "$f" || err "$f: missing a '## Related' section"
}

# --- content notes per category ---
# Use process substitution (not a pipe) so check_note runs in THIS shell and its
# err() increments accumulate.
while read -r dir prefixes cap; do
  [ -n "$dir" ] || continue
  allow=$(echo "$prefixes" | tr ',' '|')
  for f in "$dir"/*.md; do [ -e "$f" ] || continue; check_note "$f" "$allow" "$cap"; done
done < <(awk '$1=="category"{print $2" "$3" "$4}' manifest)

# --- singletons ---
[ -f home.md ] || err "home.md missing"
while read -r name cap; do
  [ -n "$name" ] || continue
  file="${name}.md"
  if [ -f "$file" ]; then
    if [ "${cap:-0}" != "0" ]; then
      lines=$(wc -l < "$file")
      [ "$lines" -le "$cap" ] || err "$file: $lines lines (max $cap)"
    fi
  else
    err "$file: declared singleton is missing"
  fi
done < <(awk '$1=="singleton"{print $2" "$3}' manifest)

# --- archived notes: superseded + a resolving superseded-by ---
for f in archive/*.md archive/*/*.md; do
  [ -e "$f" ] || continue
  [ "$(fm_val "$f" status)" = "superseded" ] || err "$f: in archive/ but status is not superseded"
  sb=$(fm_val "$f" superseded-by)
  if [ -z "${sb:-}" ]; then
    err "$f: archived note is missing 'superseded-by:'"
  else
    find_note "$sb" | grep -q . \
      || err "$f: superseded-by '$sb' resolves to no live note"
  fi
done

# --- maps exist and list every note ---
for dir in $CAT_DIRS; do
  [ -f "map-${dir}.md" ] || err "map-${dir}.md missing (run build-tree.sh)"
  for f in "$dir"/*.md; do
    [ -e "$f" ] || continue
    base=$(basename "$f" .md)
    grep -qF "[[$base]]" "map-${dir}.md" 2>/dev/null \
      || err "$f: not listed in map-${dir}.md (run build-tree.sh)"
  done
done

# --- every wikilink resolves to an existing note (archive included as a target) ---
all_bases=$(find . -name '*.md' -not -path './.git/*' 2>/dev/null | while read -r f; do basename "$f" .md; done | LC_ALL=C sort -u)
link_scan_files=$( { echo home.md; echo start-here.md; ls map-*.md 2>/dev/null; awk '$1=="singleton"{print $2".md"}' manifest; for d in $CAT_DIRS; do ls "$d"/*.md 2>/dev/null; done; } | sort -u )
for f in $link_scan_files; do
  [ -e "$f" ] || continue
  for link in $(awk 'BEGIN{fence=0} /^```/{fence=!fence; next} !fence' "$f" | grep -oE '\[\[[^]|]+' | sed 's/^\[\[//' | sort -u); do
    echo "$all_bases" | grep -qxF "$link" || err "$f: wikilink [[$link]] resolves to no note"
  done
done

# --- optional: no em-dash anywhere ---
if [ "${FORBID_EMDASH:-no}" = "yes" ]; then
  scan_dirs=""
  for d in $CAT_DIRS; do scan_dirs="$scan_dirs $d"; done
  singleton_md=$(awk '$1=="singleton"{print $2".md"}' manifest)
  for hit in $(grep -rl $'\xe2\x80\x94' $scan_dirs archive _meta/templates home.md start-here.md $singleton_md 2>/dev/null | sort -u); do
    err "$hit: contains an em-dash character (U+2014), which this brain forbids"
  done
fi

if [ "$errors" -eq 0 ]; then
  echo "brain lint: clean"
else
  echo "brain lint: $errors error(s)"
  exit 1
fi
