#!/usr/bin/env python3
"""Builds server/data/place-names.csv, what server/utils/placeNames.js names a searched area from.

  pip install pyarrow
  python3 scripts/build-place-names.py path/to/division.parquet 2026-12-16.0

The input is one release of Overture Maps' "divisions" theme, type "division" (~600 MB):
  https://overturemaps-us-west-2.s3.amazonaws.com/release/<release>/theme=divisions/type=division/<part>.parquet
(list the bucket with ?list-type=2&prefix=release/<release>/theme=divisions/type=division/).

Keeps US places that come from OpenStreetMap, each as a centre point (3 decimals, ~100 m), a kind
and a name. Neighborhoods, small quarters and hamlets are kept only when OSM links them to Wikidata
or gives a population: the rest are mostly housing developments, street-corner "squares" and sidings.
"""
import re
import sys
from pathlib import Path

import pyarrow.parquet as pq

if len(sys.argv) != 3:
    sys.exit('usage: build-place-names.py path/to/division.parquet <release>')
src, release = sys.argv[1:]

COUNTRIES = ['US', 'PR', 'VI', 'GU', 'AS', 'MP']
BIG_CITY = 300_000
# Administrative areas and landmarks nobody gives as directions.
NOT_A_PLACE = re.compile(r'\b(council|historic district|city district|precinct|ward \d+)\b', re.I)


def kind_of(row):
    """city | town | hood | small, or None to leave it out."""
    known = bool(row['wikidata'] or row['population'])
    sub, cls = row['subtype'], row['class']
    if sub == 'locality':
        if cls in ('city', 'town', 'village') and known:
            return 'city' if (row['population'] or 0) >= BIG_CITY else 'town'
        if cls == 'hamlet' and known:
            return 'town'
        # No class: civil townships and the like, unless people are counted there.
        return 'town' if cls is None and row['population'] else None
    if sub == 'macrohood':
        return 'hood'
    if sub in ('neighborhood', 'microhood') and known:
        if row['population']:
            return 'hood'
        return None if row['names']['primary'].endswith(' Estates') else 'small'
    return None


table = pq.read_table(
    src,
    columns=['bbox', 'country', 'subtype', 'class', 'names', 'population', 'wikidata', 'sources'],
    filters=[('country', 'in', COUNTRIES), ('subtype', 'in', ['locality', 'macrohood', 'neighborhood', 'microhood'])],
)
rows = set()
for r in table.to_pylist():
    name = ' '.join((r['names']['primary'] or '').split())
    if not name or len(name) > 40 or NOT_A_PLACE.search(name):
        continue
    # The place itself (property ''); other sources only add translations, which aren't used here.
    if any(s['dataset'] != 'OpenStreetMap' for s in r['sources'] if s['property'] == ''):
        continue
    kind = kind_of(r)
    if kind:
        b = r['bbox']
        rows.add(f"{(b['ymin'] + b['ymax']) / 2:.3f},{(b['xmin'] + b['xmax']) / 2:.3f},{kind},{name}")

out = Path(__file__).resolve().parent.parent / 'server/data/place-names.csv'
out.write_text('\n'.join([
    '# US neighborhoods, towns and cities: centre point, kind, name (the name is the rest of the line).',
    '# (c) OpenStreetMap contributors, via Overture Maps Foundation. This file is available under the Open Database',
    f'# License (ODbL 1.0, https://opendatacommons.org/licenses/odbl/1-0/). Release {release}, scripts/build-place-names.py.',
    'lat,lng,kind,name',
    *sorted(rows),
    '',
]), encoding='utf-8')
print(f'wrote {len(rows)} places to {out}')
