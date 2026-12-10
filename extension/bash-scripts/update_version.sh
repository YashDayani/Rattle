#!/bin/bash
# Usage: ./update_version.sh <new_version>
# FORMAT IS <0.0.0>
# Changes only the "version" field of each package.json. (It used to replace the old version anywhere on any line,
# which also rewrote dependency ranges such as ^0.6.14 when bumping 0.6.1.)

if [[ "$1" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  find . -name 'package.json' -not -path '*/node_modules/*' -exec \
    perl -i -pe 's/^(\s*"version":\s*")[^"]*(")/${1}'"$1"'${2}/' {} \;

  echo "Updated versions to $1";
else
  echo "Version format <$1> isn't correct, proper format is <0.0.0>";
fi
